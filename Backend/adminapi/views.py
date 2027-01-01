import sys
import urllib.error
import urllib.request
from datetime import date, datetime, time, timedelta

from django.core.cache import cache
from django.db import connection
from django.db.models import Avg, Count, Q, Sum
from django.db.models.functions import TruncDate, TruncMonth
from django import get_version
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import serializers
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from django.conf import settings
import hashlib
import hmac

from accounts.models import User
from accounts.models import IdentityProfile
from accounts.serializers import UserSerializer
from consultations.models import Consultation, Rating, Specialty
from consultations.serializers import ConsultationSerializer
from core.models import AuditLog
from core.pagination import DefaultCursorPagination
from core.permissions import IsAdmin, IsStaffRole, account_is_verified
from lawyers.models import (
    LawOffice,
    LawyerEarning,
    LawyerProfile,
    LawyerService,
    OfficeEarning,
    OfficeWithdrawalRequest,
    WithdrawalRequest,
)
from payments.models import Payment
from .models import PlatformWithdrawal


class AdminLawyerServices(APIView):
    permission_classes = [IsStaffRole]

    def get(self, request):
        from lawyers.serializers import LawyerServiceSerializer
        services = LawyerService.objects.select_related("lawyer").order_by("moderation_status", "-created_at")
        return Response({"results": LawyerServiceSerializer(services, many=True).data})

    def patch(self, request, pk):
        from lawyers.serializers import LawyerServiceSerializer
        service = get_object_or_404(LawyerService, pk=pk)
        action = request.data.get("action")
        reason = str(request.data.get("reason", "")).strip()
        if action not in ("approve", "reject"):
            raise ValidationError({"action": "الإجراء يجب أن يكون approve أو reject"})
        if action == "reject" and len(reason) < 3:
            raise ValidationError({"reason": "اكتب سبب رفض الخدمة للمحامي"})
        service.moderation_status = LawyerService.ModerationStatus.APPROVED if action == "approve" else LawyerService.ModerationStatus.REJECTED
        service.is_active = action == "approve"
        service.rejection_reason = "" if action == "approve" else reason
        service.moderated_at = timezone.now()
        service.moderated_by = request.user
        service.save(update_fields=("moderation_status", "is_active", "rejection_reason", "moderated_at", "moderated_by", "updated_at"))
        AuditLog.objects.create(actor=request.user, action=f"lawyer.service.{action}", object_type="LawyerService", object_id=str(service.pk), metadata={"reason": reason})
        return Response(LawyerServiceSerializer(service).data)


class AdminSystemHealth(APIView):
    permission_classes = [IsAdmin]

    @staticmethod
    def _service(status, message, **extra):
        return {"status": status, "message": message, **extra}

    def get(self, request):
        checked_at = timezone.now()
        services = {
            "api": self._service("UP", "واجهة الإدارة تستجيب للطلبات"),
            "backend": self._service("UP", "خدمة Django تعمل", version=get_version(), pythonVersion=sys.version.split()[0]),
        }
        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
            services["database"] = self._service("UP", "اتصال PostgreSQL ناجح")
        except Exception:
            services["database"] = self._service("DOWN", "تعذر الاتصال بقاعدة البيانات")
        redis_key = f"mashora:admin-health:{request.user.pk}"
        try:
            cache.set(redis_key, "ok", timeout=10)
            redis_ok = cache.get(redis_key) == "ok"
            cache.delete(redis_key)
            services["redis"] = self._service("UP" if redis_ok else "DOWN", "اتصال Redis ناجح" if redis_ok else "Redis لا يحفظ القيم المؤقتة")
        except Exception:
            services["redis"] = self._service("DOWN", "تعذر الاتصال بـ Redis")
        try:
            from celery import current_app

            workers = current_app.control.ping(timeout=0.7, limit=1)
            services["celeryWorker"] = self._service("UP" if workers else "DOWN", "عامل المهام يستجيب" if workers else "لا يوجد عامل Celery متصل")
        except Exception:
            services["celeryWorker"] = self._service("DOWN", "تعذر الوصول إلى عامل المهام")
        try:
            beat_seen = cache.get("mashora:ops:celery-beat-last-run")
            beat_alive = bool(beat_seen and (checked_at.timestamp() - float(beat_seen)) < 180)
        except Exception:
            beat_alive = False
        services["celeryBeat"] = self._service("UP" if beat_alive else "DOWN", "الجدولة الدورية تعمل" if beat_alive else "لم تصل مهمة دورية خلال آخر 3 دقائق")
        try:
            import boto3
            from botocore.config import Config
            storage = boto3.client(
                "s3",
                endpoint_url=settings.AWS_S3_ENDPOINT_URL,
                aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
                aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
                region_name=settings.AWS_S3_REGION_NAME,
                config=Config(connect_timeout=2, read_timeout=2, retries={"max_attempts": 0}, s3={"addressing_style": "path"}),
            )
            storage.head_bucket(Bucket=settings.AWS_STORAGE_BUCKET_NAME)
            services["storage"] = self._service("UP", "مخزن الملفات والـ bucket متاحان")
        except Exception:
            # Keep provider error details and credentials out of the admin response.
            services["storage"] = self._service("DOWN", "تعذر الوصول إلى مخزن الملفات أو الـ bucket")
        if settings.PAYMENT_PROVIDER == "mock":
            payment_ready = bool(settings.DEBUG)
            services["payments"] = self._service("UP" if payment_ready else "DOWN", "بوابة الدفع التجريبية تعمل" if payment_ready else "بوابة الدفع التجريبية معطلة خارج بيئة التطوير", provider=settings.PAYMENT_PROVIDER)
        else:
            paymob_configured = all((settings.PAYMOB_API_KEY, settings.PAYMOB_HMAC_SECRET, settings.PAYMOB_CARD_INTEGRATION_ID, settings.PAYMOB_CARD_IFRAME_ID, settings.PAYMOB_WALLET_INTEGRATION_ID, settings.PAYMOB_FAWRY_INTEGRATION_ID))
            if not paymob_configured:
                services["payments"] = self._service("NOT_CONFIGURED", "إعدادات Paymob غير مكتملة", provider=settings.PAYMENT_PROVIDER)
            else:
                try:
                    probe = urllib.request.Request(settings.PAYMOB_API_BASE_URL.rstrip("/"), method="HEAD")
                    try:
                        with urllib.request.urlopen(probe, timeout=2):
                            pass
                    except urllib.error.HTTPError:
                        # An HTTP response, including 4xx for an unsupported HEAD path, proves connectivity.
                        pass
                    services["payments"] = self._service("UP", "إعدادات Paymob مكتملة والخادم متصل", provider=settings.PAYMENT_PROVIDER)
                except Exception:
                    services["payments"] = self._service("DOWN", "تعذر الاتصال بخادم Paymob", provider=settings.PAYMENT_PROVIDER)
        critical = (services["database"]["status"], services["redis"]["status"])
        if "DOWN" in critical:
            overall = "DOWN"
        elif any(item["status"] not in ("UP",) for item in services.values()):
            overall = "DEGRADED"
        else:
            overall = "UP"
        return Response({"status": overall, "checkedAt": checked_at, "services": services})


class AdminStatsSerializer(serializers.Serializer):
    totalConsultations = serializers.IntegerField()
    awaitingPayment = serializers.IntegerField()
    active = serializers.IntegerField()
    totalRevenue = serializers.IntegerField()
    totalUsers = serializers.IntegerField()
    totalLawyers = serializers.IntegerField()
    totalOffices = serializers.IntegerField()
    pendingIdentities = serializers.IntegerField()
    totalClients = serializers.IntegerField()


class Stats(APIView):
    permission_classes = [IsStaffRole]

    @extend_schema(responses={200: AdminStatsSerializer})
    def get(self, request):
        return Response(
            {
                "totalConsultations": Consultation.objects.count(),
                "awaitingPayment": Consultation.objects.filter(status="AWAITING_PAYMENT").count(),
                "active": Consultation.objects.filter(status="ACTIVE").count(),
                "totalRevenue": Payment.objects.filter(status="PAID").aggregate(n=Sum("amount"))[
                    "n"
                ]
                or 0,
                "totalUsers": User.objects.count(),
                "totalLawyers": LawyerProfile.objects.count(),
                "totalOffices": LawOffice.objects.count(),
                "pendingIdentities": IdentityProfile.objects.filter(verified_at__isnull=True).count(),
                "totalClients": User.objects.filter(role=User.Role.CLIENT).count(),
            }
        )


class AdminFinance(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        report_mode = request.query_params.get("report") == "1"
        lawyer_earnings = LawyerEarning.objects.select_related("lawyer", "payment__consultation")
        office_earnings = OfficeEarning.objects.select_related("office", "payment__consultation")
        lawyer_withdrawals = WithdrawalRequest.objects.select_related("lawyer")
        office_withdrawals = OfficeWithdrawalRequest.objects.select_related("office__owner")
        if not report_mode:
            lawyer_earnings = lawyer_earnings.filter(status=LawyerEarning.Status.PENDING)
            office_earnings = office_earnings.filter(status=OfficeEarning.Status.PENDING)
            lawyer_withdrawals = lawyer_withdrawals.filter(status__in=("PENDING", "APPROVED"))
            office_withdrawals = office_withdrawals.filter(status__in=("PENDING", "APPROVED"))
            lawyer_earnings = lawyer_earnings[:50]
            office_earnings = office_earnings[:50]
            lawyer_withdrawals = lawyer_withdrawals[:50]
            office_withdrawals = office_withdrawals[:50]
        lawyer_withdrawn = WithdrawalRequest.objects.filter(status=WithdrawalRequest.Status.PAID).aggregate(total=Sum("amount"))["total"] or 0
        office_withdrawn = OfficeWithdrawalRequest.objects.filter(status=OfficeWithdrawalRequest.Status.PAID).aggregate(total=Sum("amount"))["total"] or 0
        platform_commission = LawyerEarning.objects.exclude(status=LawyerEarning.Status.REVERSED).aggregate(total=Sum("commission_amount"))["total"] or 0
        platform_withdrawals = PlatformWithdrawal.objects.select_related("created_by", "paid_by")
        platform_withdrawn = platform_withdrawals.filter(status=PlatformWithdrawal.Status.PAID).aggregate(total=Sum("amount"))["total"] or 0
        platform_reserved = platform_withdrawals.filter(status=PlatformWithdrawal.Status.PENDING).aggregate(total=Sum("amount"))["total"] or 0
        platform_withdrawal_rows = platform_withdrawals if report_mode else platform_withdrawals[:50]
        return Response({
            "summary": {
                "totalPaidVolume": Payment.objects.filter(status=Payment.Status.PAID).aggregate(total=Sum("amount"))["total"] or 0,
                "platformCommission": platform_commission,
                "platformWithdrawable": max(platform_commission - platform_withdrawn - platform_reserved, 0),
                "platformReserved": platform_reserved,
                "platformWithdrawn": platform_withdrawn,
                "lawyerNetEarnings": LawyerEarning.objects.exclude(status=LawyerEarning.Status.REVERSED).aggregate(total=Sum("net_amount"))["total"] or 0,
                "officeEarnings": OfficeEarning.objects.exclude(status=OfficeEarning.Status.REVERSED).aggregate(total=Sum("office_amount"))["total"] or 0,
                "pendingLawyerEarnings": LawyerEarning.objects.filter(status="PENDING").aggregate(total=Sum("net_amount"))["total"] or 0,
                "pendingOfficeEarnings": OfficeEarning.objects.filter(status="PENDING").aggregate(total=Sum("office_amount"))["total"] or 0,
                "pendingWithdrawals": WithdrawalRequest.objects.filter(status="PENDING").aggregate(total=Sum("amount"))["total"] or 0,
                "approvedWithdrawals": WithdrawalRequest.objects.filter(status="APPROVED").aggregate(total=Sum("amount"))["total"] or 0,
                "pendingOfficeWithdrawals": OfficeWithdrawalRequest.objects.filter(status="PENDING").aggregate(total=Sum("amount"))["total"] or 0,
                "approvedOfficeWithdrawals": OfficeWithdrawalRequest.objects.filter(status="APPROVED").aggregate(total=Sum("amount"))["total"] or 0,
                "withdrawnLawyerTotal": lawyer_withdrawn,
                "withdrawnOfficeTotal": office_withdrawn,
                "withdrawnTotal": lawyer_withdrawn + office_withdrawn,
                "platformCommissionPercent": settings.PLATFORM_COMMISSION_PERCENT,
                "officeCommissionPercent": settings.OFFICE_EARNING_PERCENT,
                "lawyerCommissionPercent": max(100 - settings.PLATFORM_COMMISSION_PERCENT - settings.OFFICE_EARNING_PERCENT, 0),
            },
            "earnings": [
                {"id": e.pk, "kind": "LAWYER_EARNING", "recipient": e.lawyer.name, "amount": e.net_amount, "grossAmount": e.gross_amount, "platformAmount": e.commission_amount, "officeAmount": e.office_amount, "lawyerAmount": e.net_amount, "specialty": e.payment.consultation.specialty, "status": e.status, "consultationNumber": e.payment.consultation.public_number, "createdAt": e.created_at}
                for e in lawyer_earnings
            ] + [
                {"id": e.pk, "kind": "OFFICE_EARNING", "recipient": e.office.legal_name, "amount": e.office_amount, "grossAmount": e.gross_amount, "platformAmount": e.platform_commission, "officeAmount": e.office_amount, "lawyerAmount": max(e.gross_amount - e.platform_commission - e.office_amount, 0), "specialty": e.payment.consultation.specialty, "status": e.status, "consultationNumber": e.payment.consultation.public_number, "createdAt": e.created_at}
                for e in office_earnings
            ],
            "withdrawals": [
                {"id": w.pk, "kind": "LAWYER_WITHDRAWAL", "recipient": w.lawyer.name, "amount": w.amount, "method": w.method, "destination": w.destination, "status": w.status, "createdAt": w.created_at}
                for w in lawyer_withdrawals
            ] + [
                {"id": w.pk, "kind": "OFFICE_WITHDRAWAL", "recipient": w.office.legal_name, "amount": w.amount, "method": w.method, "destination": w.destination, "status": w.status, "createdAt": w.created_at}
                for w in office_withdrawals
            ],
            "platformWithdrawals": [
                {"id": w.pk, "amount": w.amount, "method": w.method, "destination": w.destination, "status": w.status, "createdBy": w.created_by.name, "createdAt": w.created_at, "paidAt": w.paid_at}
                for w in platform_withdrawal_rows
            ],
        })

    def post(self, request):
        serializer = PlatformWithdrawalCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            list(User.objects.select_for_update().filter(role=User.Role.ADMIN).order_by("pk").values_list("pk", flat=True))
            list(LawyerEarning.objects.exclude(status=LawyerEarning.Status.REVERSED).select_for_update().values_list("pk", flat=True))
            total = LawyerEarning.objects.exclude(status=LawyerEarning.Status.REVERSED).aggregate(value=Sum("commission_amount"))["value"] or 0
            reserved = PlatformWithdrawal.objects.filter(status__in=(PlatformWithdrawal.Status.PENDING, PlatformWithdrawal.Status.PAID)).aggregate(value=Sum("amount"))["value"] or 0
            amount = serializer.validated_data["amount"]
            if amount > max(total - reserved, 0):
                raise Conflict("المبلغ المطلوب أكبر من أرباح المنصة المتاحة للسحب")
            withdrawal = serializer.save(created_by=request.user)
            AuditLog.objects.create(actor=request.user, action="platform.withdrawal.requested", object_type="PlatformWithdrawal", object_id=str(withdrawal.pk), metadata={"amount": amount, "method": withdrawal.method})
        return Response(PlatformWithdrawalSerializer(withdrawal).data, status=201)


class PlatformWithdrawalAction(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, pk, action):
        if action not in ("paid", "reject"):
            raise serializers.ValidationError("إجراء السحب غير معروف")
        with transaction.atomic():
            list(User.objects.select_for_update().filter(role=User.Role.ADMIN).order_by("pk").values_list("pk", flat=True))
            item = get_object_or_404(PlatformWithdrawal.objects.select_for_update(), pk=pk)
            if item.status != PlatformWithdrawal.Status.PENDING:
                raise Conflict("تمت معالجة طلب السحب مسبقاً")
            item.status = PlatformWithdrawal.Status.PAID if action == "paid" else PlatformWithdrawal.Status.REJECTED
            if action == "paid":
                item.paid_at = timezone.now()
                item.paid_by = request.user
            item.save(update_fields=("status", "paid_at", "paid_by"))
            AuditLog.objects.create(actor=request.user, action=f"platform.withdrawal.{action}", object_type="PlatformWithdrawal", object_id=str(item.pk), metadata={"amount": item.amount, "method": item.method})
        return Response(PlatformWithdrawalSerializer(item).data)


class PlatformWithdrawalCreateSerializer(serializers.Serializer):
    amount = serializers.IntegerField(min_value=1)
    method = serializers.ChoiceField(choices=PlatformWithdrawal.Method.choices)
    destination = serializers.CharField(min_length=6, max_length=250, trim_whitespace=True)

    def validate_amount(self, value):
        if not settings.MIN_WITHDRAWAL_AMOUNT <= value <= settings.MAX_WITHDRAWAL_AMOUNT:
            raise serializers.ValidationError(f"قيمة السحب يجب أن تكون بين {settings.MIN_WITHDRAWAL_AMOUNT} و{settings.MAX_WITHDRAWAL_AMOUNT} جنيه.")
        return value


class PlatformWithdrawalSerializer(serializers.ModelSerializer):
    createdBy = serializers.CharField(source="created_by.name", read_only=True)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)
    paidAt = serializers.DateTimeField(source="paid_at", read_only=True)

    class Meta:
        model = PlatformWithdrawal
        fields = ("id", "amount", "method", "destination", "status", "createdBy", "createdAt", "paidAt")


class AdminReport(APIView):
    permission_classes = [IsAdmin]

    def get(self, request):
        payments = Payment.objects.all()
        paid = payments.filter(status=Payment.Status.PAID).aggregate(amount=Sum("amount"))["amount"] or 0
        payment_summary = {
            status: {
                "count": payments.filter(status=status).count(),
                "amount": payments.filter(status=status).aggregate(total=Sum("amount"))["total"] or 0,
            }
            for status, _label in Payment.Status.choices
        }
        consultation_summary = {
            status: Consultation.objects.filter(status=status).count()
            for status, _label in Consultation.Status.choices
        }
        lawyer_earnings = LawyerEarning.objects.exclude(status=LawyerEarning.Status.REVERSED)
        office_earnings = OfficeEarning.objects.exclude(status=OfficeEarning.Status.REVERSED)
        lawyer_withdrawals = WithdrawalRequest.objects.all()
        office_withdrawals = OfficeWithdrawalRequest.objects.all()
        withdrawal_amounts = {}
        for status, _label in WithdrawalRequest.Status.choices:
            lawyer_sum = lawyer_withdrawals.filter(status=status).aggregate(total=Sum("amount"))["total"] or 0
            office_sum = office_withdrawals.filter(status=status).aggregate(total=Sum("amount"))["total"] or 0
            withdrawal_amounts[status] = {
                "lawyerCount": lawyer_withdrawals.filter(status=status).count(),
                "lawyerAmount": lawyer_sum,
                "officeCount": office_withdrawals.filter(status=status).count(),
                "officeAmount": office_sum,
                "totalAmount": lawyer_sum + office_sum,
            }
        platform_commission = lawyer_earnings.aggregate(total=Sum("commission_amount"))["total"] or 0
        platform_withdrawn = PlatformWithdrawal.objects.filter(status=PlatformWithdrawal.Status.PAID).aggregate(total=Sum("amount"))["total"] or 0
        platform_reserved = PlatformWithdrawal.objects.filter(status=PlatformWithdrawal.Status.PENDING).aggregate(total=Sum("amount"))["total"] or 0
        return Response({
            "generatedAt": timezone.now(),
            "users": {
                "total": User.objects.count(),
                "clients": User.objects.filter(role=User.Role.CLIENT).count(),
                "lawyers": User.objects.filter(role=User.Role.LAWYER).count(),
                "offices": User.objects.filter(role=User.Role.LAW_OFFICE).count(),
                "managers": User.objects.filter(role=User.Role.MANAGER).count(),
                "admins": User.objects.filter(role=User.Role.ADMIN).count(),
                "active": User.objects.filter(is_active=True).count(),
                "pendingIdentities": IdentityProfile.objects.filter(verified_at__isnull=True).count(),
            },
            "consultations": {"total": Consultation.objects.count(), "byStatus": consultation_summary},
            "payments": {"totalCount": payments.count(), "paidVolume": paid, "byStatus": payment_summary},
            "earnings": {
                "grossAmount": paid,
                "platformCommission": lawyer_earnings.aggregate(total=Sum("commission_amount"))["total"] or 0,
                "lawyerNet": lawyer_earnings.aggregate(total=Sum("net_amount"))["total"] or 0,
                "officeNet": office_earnings.aggregate(total=Sum("office_amount"))["total"] or 0,
                "lawyerPending": lawyer_earnings.filter(status=LawyerEarning.Status.PENDING).aggregate(total=Sum("net_amount"))["total"] or 0,
                "officePending": office_earnings.filter(status=OfficeEarning.Status.PENDING).aggregate(total=Sum("office_amount"))["total"] or 0,
                "lawyerAvailable": lawyer_earnings.filter(status=LawyerEarning.Status.AVAILABLE).aggregate(total=Sum("net_amount"))["total"] or 0,
                "officeAvailable": office_earnings.filter(status=OfficeEarning.Status.AVAILABLE).aggregate(total=Sum("office_amount"))["total"] or 0,
            },
            "withdrawals": withdrawal_amounts,
            "platform": {"commissionEarned": platform_commission, "withdrawn": platform_withdrawn, "pendingWithdrawal": platform_reserved, "available": max(platform_commission - platform_withdrawn - platform_reserved, 0)},
        })


class AdminAnalytics(APIView):
    permission_classes = [IsStaffRole]
    periods = {"1m", "6m", "1y", "all"}

    @staticmethod
    def _bucket_keys(start_day, end_day, granularity):
        if granularity == "day":
            days = (end_day - start_day).days
            return [(start_day + timedelta(days=offset)).isoformat() for offset in range(days + 1)]
        month = date(start_day.year, start_day.month, 1)
        end_month = date(end_day.year, end_day.month, 1)
        keys = []
        while month <= end_month:
            keys.append(month.strftime("%Y-%m"))
            month = date(month.year + (month.month == 12), 1 if month.month == 12 else month.month + 1, 1)
        return keys

    @staticmethod
    def _series(queryset, date_field, start_at, end_at, granularity, value_field=None):
        trunc = TruncDate(date_field) if granularity == "day" else TruncMonth(date_field)
        aggregate = Sum(value_field) if value_field else Count("pk")
        rows = queryset.filter(**{f"{date_field}__gte": start_at, f"{date_field}__lt": end_at}).annotate(bucket=trunc).values("bucket").annotate(value=aggregate)
        return {
            row["bucket"].isoformat() if granularity == "day" else row["bucket"].strftime("%Y-%m"): int(row["value"] or 0)
            for row in rows
        }

    def get(self, request):
        today = timezone.localdate()
        now = timezone.now()
        period = request.query_params.get("period", "6m")
        custom_start, custom_end = request.query_params.get("from"), request.query_params.get("to")
        end_day = today
        if custom_start or custom_end:
            start_day, end_day = parse_date(custom_start or ""), parse_date(custom_end or "")
            if not start_day or not end_day:
                raise serializers.ValidationError({"from": "أدخل تاريخ البداية والنهاية بصيغة YYYY-MM-DD"})
            if start_day > end_day or end_day > today:
                raise serializers.ValidationError({"to": "تحقق من أن الفترة صحيحة ولا تتجاوز اليوم"})
            period = "custom"
            granularity = "day" if (end_day - start_day).days < 62 else "month"
        elif period not in self.periods:
            raise serializers.ValidationError({"period": "اختر فترة صحيحة للرسم البياني"})
        elif period == "1m":
            start_day, granularity = today - timedelta(days=29), "day"
        elif period == "6m":
            start_day, granularity = self._shift_month(today, -5), "month"
        elif period == "1y":
            start_day, granularity = self._shift_month(today, -11), "month"
        else:
            first_user = User.objects.order_by("date_joined").values_list("date_joined", flat=True).first()
            start_day = timezone.localtime(first_user).date() if first_user else self._shift_month(today, -11)
            granularity = "month"
        start_at = timezone.make_aware(datetime.combine(start_day, time.min), timezone.get_current_timezone())
        end_at = timezone.make_aware(datetime.combine(end_day + timedelta(days=1), time.min), timezone.get_current_timezone())
        keys = self._bucket_keys(start_day, end_day, granularity)

        def values(queryset, date_field, amount_field=None):
            return self._series(queryset, date_field, start_at, end_at, granularity, amount_field)

        lawyer_earnings = LawyerEarning.objects.exclude(status=LawyerEarning.Status.REVERSED)
        office_earnings = OfficeEarning.objects.exclude(status=OfficeEarning.Status.REVERSED)
        paid_withdrawals_lawyer = WithdrawalRequest.objects.filter(status=WithdrawalRequest.Status.PAID)
        paid_withdrawals_office = OfficeWithdrawalRequest.objects.filter(status=OfficeWithdrawalRequest.Status.PAID)
        pending_withdrawals_lawyer = WithdrawalRequest.objects.filter(status__in=(WithdrawalRequest.Status.PENDING, WithdrawalRequest.Status.APPROVED))
        pending_withdrawals_office = OfficeWithdrawalRequest.objects.filter(status__in=(OfficeWithdrawalRequest.Status.PENDING, OfficeWithdrawalRequest.Status.APPROVED))
        series_map = {
            "clients": values(User.objects.filter(role=User.Role.CLIENT), "date_joined"),
            "lawyers": values(User.objects.filter(role=User.Role.LAWYER), "date_joined"),
            "offices": values(User.objects.filter(role=User.Role.LAW_OFFICE), "date_joined"),
            "consultations": values(Consultation.objects.all(), "created_at"),
            "completedConsultations": values(Consultation.objects.filter(status=Consultation.Status.COMPLETED), "completed_at"),
            "activeConsultations": values(Consultation.objects.filter(status=Consultation.Status.ACTIVE), "created_at"),
            "awaitingPaymentConsultations": values(Consultation.objects.filter(status=Consultation.Status.AWAITING_PAYMENT), "created_at"),
            "cancelledConsultations": values(Consultation.objects.filter(status=Consultation.Status.CANCELLED), "created_at"),
            "expiredConsultations": values(Consultation.objects.filter(status=Consultation.Status.EXPIRED), "created_at"),
            "paidAmount": values(Payment.objects.filter(status=Payment.Status.PAID), "created_at", "amount"),
            "refundedAmount": values(Payment.objects.filter(status=Payment.Status.REFUNDED), "created_at", "amount"),
            "failedPaymentAmount": values(Payment.objects.filter(status=Payment.Status.FAILED), "created_at", "amount"),
            "platformCommission": values(lawyer_earnings, "created_at", "commission_amount"),
            "lawyerEarnings": values(lawyer_earnings, "created_at", "net_amount"),
            "officeEarnings": values(office_earnings, "created_at", "office_amount"),
            "pendingEarnings": values(lawyer_earnings.filter(status=LawyerEarning.Status.PENDING), "created_at", "net_amount"),
            "pendingOfficeEarnings": values(office_earnings.filter(status=OfficeEarning.Status.PENDING), "created_at", "office_amount"),
            "withdrawalsPaid": values(paid_withdrawals_lawyer, "paid_at", "amount").copy(),
            "pendingWithdrawals": values(pending_withdrawals_lawyer, "created_at", "amount").copy(),
        }
        for key, mapping in values(paid_withdrawals_office, "paid_at", "amount").items():
            series_map["withdrawalsPaid"][key] = series_map["withdrawalsPaid"].get(key, 0) + mapping
        for key, mapping in values(pending_withdrawals_office, "created_at", "amount").items():
            series_map["pendingWithdrawals"][key] = series_map["pendingWithdrawals"].get(key, 0) + mapping
        specialty_counts = Consultation.objects.filter(created_at__gte=start_at, created_at__lt=end_at).values("specialty").annotate(count=Count("pk")).order_by("specialty")
        period_days = (end_day - start_day).days + 1
        previous_start_day = start_day - timedelta(days=period_days)
        previous_end_day = start_day
        previous_start_at = timezone.make_aware(datetime.combine(previous_start_day, time.min), timezone.get_current_timezone())
        previous_end_at = start_at

        def snapshot(from_at, to_at):
            cases = Consultation.objects.filter(created_at__gte=from_at, created_at__lt=to_at)
            payments = Payment.objects.filter(created_at__gte=from_at, created_at__lt=to_at)
            paid_rows = payments.filter(status=Payment.Status.PAID)
            refunded_rows = payments.filter(status=Payment.Status.REFUNDED)
            gross = paid_rows.aggregate(total=Sum("amount"))["total"] or 0
            refunded = refunded_rows.aggregate(total=Sum("amount"))["total"] or 0
            profit = lawyer_earnings.filter(created_at__gte=from_at, created_at__lt=to_at).aggregate(total=Sum("commission_amount"))["total"] or 0
            case_total = cases.count()
            completed = cases.filter(status=Consultation.Status.COMPLETED).count()
            attempts = payments.count()
            paid_count = paid_rows.count() + refunded_rows.count()
            ratings = Rating.objects.filter(created_at__gte=from_at, created_at__lt=to_at)
            return {
                "revenue": int(gross), "netProfit": int(profit),
                "platformCommissionRate": round(float(profit) / float(gross) * 100, 2) if gross else 0,
                "completionRate": round(completed / case_total * 100, 2) if case_total else 0,
                "paymentSuccessRate": round(paid_count / attempts * 100, 2) if attempts else 0,
                "refundRate": round(refunded_rows.count() / paid_count * 100, 2) if paid_count else 0,
                "averagePaymentValue": round(float(gross) / paid_count, 2) if paid_count else 0,
                "newUsers": User.objects.filter(date_joined__gte=from_at, date_joined__lt=to_at).count(),
                "consultations": case_total,
                "averageRating": round(float(ratings.aggregate(avg=Avg("stars"))["avg"] or 0), 2),
                "refundAmount": int(refunded),
            }

        current_snapshot = snapshot(start_at, end_at)
        previous_snapshot = snapshot(previous_start_at, previous_end_at)
        comparison = {}
        for metric, current_value in current_snapshot.items():
            previous_value = previous_snapshot[metric]
            change = round((current_value - previous_value) / abs(previous_value) * 100, 2) if previous_value else (100 if current_value else 0)
            comparison[metric] = {"current": current_value, "previous": previous_value, "changePercent": change, "direction": "UP" if change > 0 else "DOWN" if change < 0 else "FLAT"}
        return Response({
            "period": period,
            "granularity": granularity,
            "generatedAt": now,
            "consultationsBySpecialty": [{"specialty": item["specialty"], "count": item["count"]} for item in specialty_counts],
            "performance": current_snapshot,
            "comparison": comparison,
            "comparisonPeriod": {"from": previous_start_day.isoformat(), "to": (start_day - timedelta(days=1)).isoformat()},
            "points": [{"period": key, **{name: series.get(key, 0) for name, series in series_map.items()}} for key in keys],
        })

    @staticmethod
    def _shift_month(value, offset):
        month_index = value.year * 12 + value.month - 1 + offset
        year, month_index = divmod(month_index, 12)
        month = month_index + 1
        return date(year, month, min(value.day, 28))


class AdminAuditSerializer(serializers.ModelSerializer):
    actorName = serializers.CharField(source="actor.name", read_only=True, default="النظام")
    actorRole = serializers.CharField(source="actor.role", read_only=True, default="SYSTEM")
    objectType = serializers.CharField(source="object_type", read_only=True)
    objectId = serializers.CharField(source="object_id", read_only=True)
    createdAt = serializers.DateTimeField(source="created_at", read_only=True)

    class Meta:
        model = AuditLog
        fields = ("id", "actorName", "actorRole", "action", "objectType", "objectId", "createdAt")


class AdminAuditLog(ListAPIView):
    permission_classes = [IsStaffRole]
    serializer_class = AdminAuditSerializer
    pagination_class = DefaultCursorPagination

    def get_queryset(self):
        queryset = AuditLog.objects.select_related("actor").order_by("-created_at", "-id")
        action = self.request.query_params.get("action", "").strip()[:80]
        if action:
            queryset = queryset.filter(action__icontains=action)
        return queryset


class AdminFinanceAction(APIView):
    permission_classes = [IsAdmin]

    def post(self, request, kind, pk, action):
        models = {
            "lawyer-earning": (LawyerEarning, "lawyer.earning"),
            "office-earning": (OfficeEarning, "office.earning"),
            "lawyer-withdrawal": (WithdrawalRequest, "lawyer.withdrawal"),
            "office-withdrawal": (OfficeWithdrawalRequest, "office.withdrawal"),
        }
        if kind not in models or action not in ("approve", "reject", "paid"):
            raise serializers.ValidationError("إجراء مالي غير معروف")
        model, audit_prefix = models[kind]
        with transaction.atomic():
            item = get_object_or_404(model.objects.select_for_update(), pk=pk)
            if kind.endswith("earning"):
                if action != "approve" or item.status != "PENDING":
                    raise serializers.ValidationError("لا يمكن اعتماد هذا الرصيد في حالته الحالية")
                item.status = "AVAILABLE"
                item.approved_at = timezone.now()
                item.approved_by = request.user
                item.save(update_fields=("status", "approved_at", "approved_by"))
            else:
                transitions = {"approve": ("PENDING", "APPROVED"), "reject": ("PENDING", "REJECTED"), "paid": ("APPROVED", "PAID")}
                old, new = transitions[action]
                if item.status != old:
                    raise serializers.ValidationError("حالة طلب السحب لا تسمح بهذا الإجراء")
                item.status = new
                item.reviewed_at = timezone.now()
                item.reviewed_by = request.user
                fields = ["status", "reviewed_at", "reviewed_by"]
                if new == "PAID":
                    item.paid_at = timezone.now()
                    fields.append("paid_at")
                item.save(update_fields=fields)
            AuditLog.objects.create(actor=request.user, action=f"{audit_prefix}.{action}", object_type=model.__name__, object_id=str(item.pk), metadata={"amount": getattr(item, "amount", getattr(item, "net_amount", getattr(item, "office_amount", 0)))})
        return Response({"id": item.pk, "status": item.status})


class AdminVerifications(APIView):
    permission_classes = [IsStaffRole]

    def get(self, request):
        profiles = IdentityProfile.objects.filter(
            Q(verified_at__isnull=True)
            | Q(user__role=User.Role.LAWYER, user__lawyer_profile__is_active=False)
            | Q(user__role=User.Role.LAW_OFFICE, user__law_office__is_active=False)
        ).select_related(
            "user", "id_front", "id_back", "selfie_front", "selfie_left", "selfie_right"
        ).order_by("consented_at")[:100]
        results = []
        for identity in profiles:
            lawyer = getattr(identity.user, "lawyer_profile", None)
            office = getattr(identity.user, "law_office", None)
            bar_attachment_id = lawyer.bar_card_document.attachment_id if lawyer and lawyer.bar_card_document_id else None
            office_attachment_id = office.license_document.attachment_id if office and office.license_document_id else None
            results.append({
                "userId": str(identity.user_id), "name": identity.user.name, "phone": identity.user.phone,
                "email": identity.user.email, "nationalId": identity.national_id, "address": identity.address,
                "role": identity.user.role, "phoneVerified": bool(identity.user.phone_verified_at),
                "emailVerified": bool(identity.user.email_verified_at),
                "identityFrontAttachmentId": identity.id_front_id, "identityBackAttachmentId": identity.id_back_id,
                "selfieFrontAttachmentId": identity.selfie_front_id, "selfieLeftAttachmentId": identity.selfie_left_id,
                "selfieRightAttachmentId": identity.selfie_right_id, "barCardAttachmentId": bar_attachment_id,
                "officeLicenseAttachmentId": office_attachment_id,
                "barNumber": lawyer.bar_number if lawyer else None,
                "specialties": lawyer.specialties if lawyer else [],
                "credentialTitle": lawyer.credential_title if lawyer else None,
                "bio": lawyer.bio if lawyer else None,
                "practiceAddress": lawyer.practice_address if lawyer else None,
                "officeName": office.legal_name if office else None,
                "officeRegistrationNumber": office.registration_number if office else None,
                "officePhone": office.phone if office else None,
                "officeAddress": office.address if office else None,
                "submittedAt": identity.consented_at,
                "verificationIssues": identity.verification_issues,
            })
        role = request.query_params.get("role")
        if role in (User.Role.LAWYER, User.Role.LAW_OFFICE, User.Role.CLIENT):
            results = [row for row in results if row["role"] == role]
        order = request.query_params.get("ordering")
        results.sort(key=lambda row: row["submittedAt"], reverse=order == "newest")
        return Response({"results": results})

    def post(self, request, user_id):
        with transaction.atomic():
            identity = get_object_or_404(
                IdentityProfile.objects.select_for_update(of=("self",)).select_related(
                    "user", "id_front", "id_back", "selfie_front", "selfie_left", "selfie_right"
                ),
                user_id=user_id,
            )
            attachments = (identity.id_front, identity.id_back, identity.selfie_front, identity.selfie_left, identity.selfie_right)
            if any(identity.verification_issues.values()):
                raise serializers.ValidationError("يوجد مستند مطلوب إعادة رفعه قبل اعتماد الهوية")
            required_review_fields = [
                "identityFrontAttachmentId", "identityBackAttachmentId", "selfieFrontAttachmentId",
                "selfieLeftAttachmentId", "selfieRightAttachmentId",
            ]
            required_attachments = list(attachments)
            lawyer = getattr(identity.user, "lawyer_profile", None)
            office = getattr(identity.user, "law_office", None)
            if lawyer:
                required_review_fields.append("barCardAttachmentId")
                bar_attachment = lawyer.bar_card_document.attachment if lawyer.bar_card_document_id else None
                required_attachments.append(bar_attachment)
            if office:
                required_review_fields.append("officeLicenseAttachmentId")
                license_attachment = office.license_document.attachment if office.license_document_id else None
                required_attachments.append(license_attachment)
            issues = identity.verification_issues or {}
            unreviewed = [field for field in required_review_fields if field not in issues or issues[field] != ""]
            if unreviewed:
                raise serializers.ValidationError({"documents": "اعتمد كل مستند مطلوب على حدة قبل اعتماد الحساب."})
            if (not identity.user.phone_verified_at or not identity.user.email_verified_at
                    or any(not attachment or not attachment.verified_at for attachment in required_attachments)):
                raise serializers.ValidationError("لا يمكن اعتماد الحساب قبل توثيق الهاتف والبريد واكتمال كل مستندات الدور.")
            identity.verified_at = timezone.now()
            identity.verified_by = request.user
            identity.save(update_fields=("verified_at", "verified_by", "updated_at"))
            AuditLog.objects.create(actor=request.user, action="identity.verified", object_type="IdentityProfile", object_id=str(user_id))
            if lawyer:
                LawyerProfile.objects.filter(user=identity.user).update(
                    is_active=True, review_status=LawyerProfile.ReviewStatus.APPROVED
                )
                AuditLog.objects.create(
                    actor=request.user, action="lawyer.verified_and_activated",
                    object_type="LawyerProfile", object_id=str(user_id),
                )
            if office:
                LawOffice.objects.filter(owner=identity.user).update(
                    is_active=True, is_approved=True
                )
                AuditLog.objects.create(
                    actor=request.user, action="law_office.verified_and_activated",
                    object_type="LawOffice", object_id=str(user_id),
                )
        return Response({"userId": str(user_id), "verified": True})


class AdminRequestVerificationResubmission(APIView):
    permission_classes = [IsStaffRole]

    def post(self, request, user_id):
        field = request.data.get("field")
        action = request.data.get("action", "resubmit")
        reason = str(request.data.get("reason", "")).strip()
        allowed = {"identityFrontAttachmentId", "identityBackAttachmentId", "selfieFrontAttachmentId", "selfieLeftAttachmentId", "selfieRightAttachmentId", "barCardAttachmentId", "officeLicenseAttachmentId"}
        reasons = {"الصورة غير واضحة", "المستند غير كامل", "البيانات لا تطابق الحساب", "صورة خاطئة أو لمستند آخر", "الملف تالف أو لا يفتح"}
        if field not in allowed or action not in {"approve", "resubmit"} or (action == "resubmit" and reason not in reasons):
            raise serializers.ValidationError("حدد المستند والإجراء وسبب الإعادة من الخيارات المتاحة")
        identity = get_object_or_404(IdentityProfile, user_id=user_id)
        all_fields = ("identityFrontAttachmentId", "identityBackAttachmentId", "selfieFrontAttachmentId", "selfieLeftAttachmentId", "selfieRightAttachmentId", "barCardAttachmentId", "officeLicenseAttachmentId")
        issues = dict(identity.verification_issues or {})
        if action == "resubmit":
            issues = {key: "" for key in all_fields if key != field}
        issues[field] = "" if action == "approve" else reason
        identity.verification_issues = issues
        if action == "resubmit":
            identity.verified_at = None
            identity.verified_by = None
        identity.save(update_fields=("verification_issues", "verified_at", "verified_by", "updated_at"))
        AuditLog.objects.create(actor=request.user, action=f"identity.document.{action}", object_type="IdentityProfile", object_id=str(user_id), metadata={"field": field, "reason": reason if action == "resubmit" else ""})
        return Response({"userId": str(user_id), "field": field, "action": action, "reason": reason})


class LawyerCreateSerializer(serializers.Serializer):
    phone = serializers.RegexField(r"^01\d{9}$")
    email = serializers.EmailField(required=False)
    name = serializers.CharField()
    bar_number = serializers.CharField()
    specialties = serializers.ListField(
        child=serializers.ChoiceField(choices=Specialty.choices), allow_empty=False
    )
    credential_title = serializers.CharField(required=False, allow_blank=True)
    bio = serializers.CharField(required=False, allow_blank=True)
    is_active = serializers.BooleanField(default=False)


class LawyerPatchSerializer(serializers.Serializer):
    lawyer_id = serializers.UUIDField()
    is_active = serializers.BooleanField(required=False)
    specialties = serializers.ListField(
        child=serializers.ChoiceField(choices=Specialty.choices),
        allow_empty=False,
        required=False,
    )

    def validate(self, data):
        if not any(field in data for field in ("is_active", "specialties")):
            raise serializers.ValidationError("أرسل التخصصات أو حالة التفعيل")
        return data


class LawyerRecordSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField()
    phone = serializers.CharField(allow_null=True)
    specialties = serializers.ListField(child=serializers.ChoiceField(choices=Specialty.choices))
    barNumber = serializers.CharField()
    isActive = serializers.BooleanField()
    reviewStatus = serializers.CharField()
    identityFrontAttachmentId = serializers.IntegerField(allow_null=True)
    identityBackAttachmentId = serializers.IntegerField(allow_null=True)
    identitySelfieFrontAttachmentId = serializers.IntegerField(allow_null=True)
    identitySelfieLeftAttachmentId = serializers.IntegerField(allow_null=True)
    identitySelfieRightAttachmentId = serializers.IntegerField(allow_null=True)
    identityVerified = serializers.BooleanField()
    barCardAttachmentId = serializers.IntegerField(allow_null=True)


class LawyerPageSerializer(serializers.Serializer):
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = LawyerRecordSerializer(many=True)


class LawyerWriteResponseSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    name = serializers.CharField(required=False)
    isActive = serializers.BooleanField()
    specialties = serializers.ListField(
        child=serializers.ChoiceField(choices=Specialty.choices), required=False
    )


class AdminUserSerializer(serializers.ModelSerializer):
    account_status = serializers.SerializerMethodField()
    is_verified = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "name", "phone", "email", "role", "is_active", "date_joined", "account_status", "is_verified")

    def get_account_status(self, user):
        return UserSerializer().get_account_status(user)

    def get_is_verified(self, user):
        return account_is_verified(user)


class AdminUsersPagination(DefaultCursorPagination):
    ordering = ("-date_joined", "-id")


class AdminUsers(ListAPIView):
    permission_classes = [IsStaffRole]
    serializer_class = AdminUserSerializer
    pagination_class = AdminUsersPagination

    def get_queryset(self):
        from django.db.models import Q

        qs = User.objects.all().order_by("-date_joined", "-id")
        role = self.request.query_params.get("role")
        if role in User.Role.values:
            qs = qs.filter(role=role)
        search = self.request.query_params.get("search", "").strip()[:100]
        if search:
            qs = qs.filter(Q(phone__icontains=search) | Q(email__icontains=search))
        verification = self.request.query_params.get("verified", "").lower()
        if verification in ("true", "false"):
            base = Q(
                phone_verified_at__isnull=False,
                email_verified_at__isnull=False,
                identity_profile__verified_at__isnull=False,
                identity_profile__id_front__isnull=False,
                identity_profile__id_back__isnull=False,
                identity_profile__selfie_front__isnull=False,
                identity_profile__selfie_left__isnull=False,
                identity_profile__selfie_right__isnull=False,
            )
            verified_q = (
                Q(role__in=(User.Role.ADMIN, User.Role.MANAGER))
                | (Q(role=User.Role.CLIENT) & base)
                | (Q(role=User.Role.LAWYER) & base & Q(
                    lawyer_profile__is_active=True,
                    lawyer_profile__review_status=LawyerProfile.ReviewStatus.APPROVED,
                    lawyer_profile__bar_card_document__attachment__verified_at__isnull=False,
                ))
                | (Q(role=User.Role.LAW_OFFICE) & base & Q(
                    law_office__is_active=True,
                    law_office__is_approved=True,
                    law_office__license_document__attachment__verified_at__isnull=False,
                ))
            )
            qs = qs.filter(verified_q if verification == "true" else ~verified_q)
        return qs


class AdminUserDetail(APIView):
    permission_classes = [IsStaffRole]

    def get(self, request, user_id):
        user = get_object_or_404(User, pk=user_id)
        try:
            identity = user.identity_profile
        except IdentityProfile.DoesNotExist:
            identity = None
        try:
            lawyer = user.lawyer_profile
        except LawyerProfile.DoesNotExist:
            lawyer = None
        try:
            office = user.law_office
        except LawOffice.DoesNotExist:
            office = None
        return Response({
            "id": str(user.pk), "role": user.role, "name": user.name, "phone": user.phone, "email": user.email,
            "isActive": user.is_active, "accountStatus": UserSerializer().get_account_status(user),
            "phoneVerified": bool(user.phone_verified_at), "emailVerified": bool(user.email_verified_at),
            "dateJoined": user.date_joined,
            "identityProfile": None if identity is None else {
                "nationalId": identity.national_id, "address": identity.address,
                "verified": bool(identity.verified_at), "verifiedAt": identity.verified_at,
                "idFrontAttachmentId": identity.id_front_id, "idBackAttachmentId": identity.id_back_id,
                "selfieFrontAttachmentId": identity.selfie_front_id, "selfieLeftAttachmentId": identity.selfie_left_id,
                "selfieRightAttachmentId": identity.selfie_right_id,
            },
            "lawyerProfile": None if lawyer is None else {
                "barNumber": lawyer.bar_number, "credentialTitle": lawyer.credential_title, "bio": lawyer.bio,
                "specialties": lawyer.specialties, "ratingAvg": lawyer.rating_avg, "casesCount": lawyer.cases_count,
                "yearsExperience": lawyer.years_experience, "isActive": lawyer.is_active,
                "reviewStatus": lawyer.review_status,
                "profileImageAttachmentId": lawyer.profile_image_id,
                "barCardAttachmentId": lawyer.bar_card_document.attachment_id if lawyer.bar_card_document_id else None,
            },
            "officeProfile": None if office is None else {
                "legalName": office.legal_name, "registrationNumber": office.registration_number,
                "address": office.address, "phone": office.phone, "isApproved": office.is_approved,
                "isActive": office.is_active,
                "licenseAttachmentId": office.license_document.attachment_id if office.license_document_id else None,
            },
        })

    def delete(self, request, user_id):
        if request.user.role != User.Role.ADMIN:
            raise PermissionDenied("حذف المستخدمين متاح لمدير النظام فقط")
        user = get_object_or_404(User, pk=user_id)
        if user.pk == request.user.pk or user.role in (User.Role.ADMIN, User.Role.MANAGER):
            raise PermissionDenied("لا يمكن حذف حساب إداري من هذا المسار")
        user.is_active = False
        user.deleted_at = timezone.now()
        user.deactivated_at = timezone.now()
        user.deactivation_reason = "DELETED_BY_ADMIN"
        user.active_session_id = None
        user.save(update_fields=("is_active", "deleted_at", "deactivated_at", "deactivation_reason", "active_session_id"))
        AuditLog.objects.create(actor=request.user, action="user.deleted_by_admin", object_type="User", object_id=str(user.pk))
        return Response({"id": str(user.pk), "deleted": True})


class RefundResponseSerializer(serializers.Serializer):
    id = serializers.CharField()
    status = serializers.ChoiceField(choices=Payment.Status.choices)


class LawOfficeApprovalSerializer(serializers.Serializer):
    is_active = serializers.BooleanField()


class LawOfficeCreateSerializer(serializers.Serializer):
    phone = serializers.RegexField(r"^01\d{9}$")
    email = serializers.EmailField(required=False, allow_blank=True)
    name = serializers.CharField(max_length=160)
    legal_name = serializers.CharField(max_length=200)
    registration_number = serializers.CharField(max_length=80)
    office_phone = serializers.RegexField(r"^01\d{9}$")
    office_address = serializers.CharField(max_length=1000)

    def validate_name(self, value):
        if len(value.strip()) < 2:
            raise serializers.ValidationError("أدخل اسم صاحب المكتب")
        return value.strip()


def update_lawyer(request, pk, changes):
    profile = get_object_or_404(LawyerProfile, user_id=pk)
    if "is_active" in changes:
        if changes["is_active"]:
            try:
                identity = profile.user.identity_profile
                complete_identity = bool(identity.verified_at and identity.id_back_id and identity.selfie_front_id and identity.selfie_left_id and identity.selfie_right_id)
            except Exception:
                complete_identity = False
            if not (complete_identity and profile.user.phone_verified_at and profile.user.email_verified_at and profile.bar_card_document_id and profile.bar_card_document.attachment.verified_at):
                raise ValidationError({"isActive": "لا يمكن تفعيل المحامي قبل اعتماد جميع مستندات الهوية والكارنيه وتوثيق الهاتف والبريد الإلكتروني."})
        profile.is_active = changes["is_active"]
        profile.review_status = (
            LawyerProfile.ReviewStatus.APPROVED
            if changes["is_active"]
            else LawyerProfile.ReviewStatus.REJECTED
        )
    if "specialties" in changes:
        profile.specialties = changes["specialties"]
    update_fields = list(changes)
    if "is_active" in changes:
        update_fields.append("review_status")
    profile.save(update_fields=update_fields)
    AuditLog.objects.create(
        actor=request.user,
        action="lawyer.updated",
        object_type="LawyerProfile",
        object_id=str(pk),
        metadata=changes,
    )
    return Response(
        {
            "id": str(profile.user_id),
            "isActive": profile.is_active,
            "specialties": profile.specialties,
        }
    )


class Lawyers(APIView):
    permission_classes = [IsStaffRole]

    @extend_schema(
        parameters=[
            OpenApiParameter("cursor", str, required=False),
            OpenApiParameter("page_size", int, required=False),
        ],
        responses={200: LawyerPageSerializer},
    )
    def get(self, request):
        from core.pagination import DefaultCursorPagination

        qs = LawyerProfile.objects.select_related("user").order_by("-user__date_joined", "-user_id")
        pager = DefaultCursorPagination()
        pager.ordering = ("-user__date_joined", "-user_id")
        page = pager.paginate_queryset(qs, request, view=self)
        return pager.get_paginated_response(
            [
                (lambda identity: {
                    "id": str(p.user_id),
                    "name": p.user.name,
                    "phone": p.user.phone,
                    "specialties": p.specialties,
                    "barNumber": p.bar_number,
                    "isActive": p.is_active,
                    "reviewStatus": p.review_status,
                    "identityFrontAttachmentId": identity.id_front_id if identity else None,
                    "identityBackAttachmentId": identity.id_back_id if identity else None,
                    "identitySelfieFrontAttachmentId": identity.selfie_front_id if identity else None,
                    "identitySelfieLeftAttachmentId": identity.selfie_left_id if identity else None,
                    "identitySelfieRightAttachmentId": identity.selfie_right_id if identity else None,
                    "identityVerified": bool(identity and identity.verified_at),
                    "barCardAttachmentId": (
                        p.bar_card_document.attachment_id if p.bar_card_document else None
                    ),
                })(getattr(p.user, "identity_profile", None))
                for p in page
            ]
        )

    @extend_schema(request=LawyerCreateSerializer, responses={201: LawyerWriteResponseSerializer})
    def post(self, request):
        s = LawyerCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        user = User.objects.create_user(
            phone=d["phone"], email=d.get("email"), name=d["name"], role="LAWYER"
        )
        p = LawyerProfile.objects.create(
            user=user,
            bar_number=d["bar_number"],
            bar_number_hash=hmac.new(
                settings.SECRET_KEY.encode(),
                d["bar_number"].strip().casefold().encode(),
                hashlib.sha256,
            ).hexdigest(),
            specialties=d["specialties"],
            credential_title=d.get("credential_title", ""),
            bio=d.get("bio", ""),
            is_active=False,
            review_status=LawyerProfile.ReviewStatus.PENDING,
        )
        AuditLog.objects.create(
            actor=request.user,
            action="lawyer.created",
            object_type="LawyerProfile",
            object_id=str(user.pk),
        )
        return Response(
            {"id": str(user.id), "name": user.name, "isActive": False}, status=201
        )

    @extend_schema(
        operation_id="admin_lawyers_partial_update",
        request=LawyerPatchSerializer,
        responses={200: LawyerWriteResponseSerializer},
    )
    def patch(self, request):
        serializer = LawyerPatchSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        changes = {
            key: value for key, value in serializer.validated_data.items() if key != "lawyer_id"
        }
        return update_lawyer(request, serializer.validated_data["lawyer_id"], changes)


class LawyerActivate(APIView):
    permission_classes = [IsStaffRole]

    @extend_schema(
        operation_id="admin_lawyer_partial_update",
        request=LawyerPatchSerializer,
        responses={200: LawyerWriteResponseSerializer},
    )
    def patch(self, request, pk):
        serializer = LawyerPatchSerializer(data={**request.data, "lawyer_id": str(pk)})
        serializer.is_valid(raise_exception=True)
        changes = {
            key: value for key, value in serializer.validated_data.items() if key != "lawyer_id"
        }
        return update_lawyer(request, serializer.validated_data["lawyer_id"], changes)


class AdminLawOfficeReport(APIView):
    permission_classes = [IsStaffRole]

    def get(self, request, office_id):
        office = get_object_or_404(LawOffice.objects.select_related("owner"), owner_id=office_id)
        profiles = LawyerProfile.objects.filter(office=office).select_related("user").order_by("user__name")
        lawyer_ids = list(profiles.values_list("user_id", flat=True))
        cases = Consultation.objects.filter(lawyer_id__in=lawyer_ids).select_related("client", "lawyer").order_by("-created_at")
        clients = User.objects.filter(id__in=cases.values("client_id")).order_by("name").distinct()
        return Response({
            "office": {"id": str(office.owner_id), "name": office.legal_name, "phone": office.phone, "address": office.address, "registrationNumber": office.registration_number, "active": office.is_active, "approved": office.is_approved, "rating": office.rating_avg},
            "lawyers": [{"id": str(p.user_id), "name": p.user.name, "phone": p.user.phone, "barNumber": p.bar_number, "specialties": p.specialties, "active": p.is_active, "rating": p.rating_avg, "completed": Consultation.objects.filter(lawyer=p.user, status=Consultation.Status.COMPLETED).count(), "activeCases": Consultation.objects.filter(lawyer=p.user, status=Consultation.Status.ACTIVE).count()} for p in profiles],
            "clients": [{"id": str(c.pk), "name": c.name, "phone": c.phone, "consultationCount": cases.filter(client=c).count()} for c in clients],
            "consultations": [{"id": str(c.pk), "publicNumber": c.public_number, "title": c.title, "status": c.status, "specialty": c.specialty, "client": c.client.name, "lawyer": c.lawyer.name if c.lawyer else "", "createdAt": c.created_at} for c in cases],
        })


class LawOffices(APIView):
    permission_classes = [IsStaffRole]

    def get(self, request):
        return Response(
            {
                "results": [
                    {
                        "id": str(office.owner_id),
                        "legalName": office.legal_name,
                        "phone": office.phone,
                        "isApproved": office.is_approved,
                        "isActive": office.is_active,
                        "licenseAttachmentId": office.license_document.attachment_id if office.license_document_id else None,
                    }
                    for office in LawOffice.objects.select_related("owner").order_by("legal_name")
                ]
            }
        )

    def post(self, request):
        from django.db import IntegrityError

        serializer = LawOfficeCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        registration_hash = hmac.new(settings.SECRET_KEY.encode(), data["registration_number"].strip().casefold().encode(), hashlib.sha256).hexdigest()
        if LawOffice.objects.filter(registration_number_hash=registration_hash).exists():
            raise serializers.ValidationError({"registrationNumber": "رقم تسجيل المكتب مستخدم بالفعل"})
        try:
            with transaction.atomic():
                owner = User.objects.create_user(phone=data["phone"], email=data.get("email") or None, name=data["name"], role=User.Role.LAW_OFFICE)
                office = LawOffice.objects.create(
                    owner=owner,
                    legal_name=data["legal_name"].strip(),
                    registration_number=data["registration_number"].strip(),
                    registration_number_hash=registration_hash,
                    address=data["office_address"].strip(),
                    phone=data["office_phone"],
                    license_document=None,
                    is_approved=False,
                    is_active=False,
                )
                AuditLog.objects.create(actor=request.user, action="law_office.created", object_type="LawOffice", object_id=str(owner.pk), metadata={"source": "admin_ui"})
        except IntegrityError as exc:
            raise serializers.ValidationError("رقم الهاتف أو البريد الإلكتروني مسجل من قبل") from exc
        return Response({"id": str(office.owner_id), "legalName": office.legal_name, "isActive": False}, status=201)


class LawOfficeApproval(APIView):
    permission_classes = [IsStaffRole]

    def patch(self, request, pk):
        serializer = LawOfficeApprovalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        office = get_object_or_404(LawOffice, owner_id=pk)
        if serializer.validated_data["is_active"]:
            try:
                identity = office.owner.identity_profile
                identity_ready = bool(identity.verified_at and identity.id_back_id and identity.selfie_front_id and identity.selfie_left_id and identity.selfie_right_id)
            except Exception:
                identity_ready = False
            license_verified = bool(office.license_document_id and office.license_document.attachment.verified_at)
            if not (identity_ready and office.owner.phone_verified_at and office.owner.email_verified_at and license_verified):
                raise serializers.ValidationError("لا يمكن اعتماد المكتب قبل اعتماد مستندات الهوية والترخيص وتوثيق الهاتف والبريد الإلكتروني")
        office.is_active = serializer.validated_data["is_active"]
        office.is_approved = office.is_active
        office.save(update_fields=["is_active", "is_approved"])
        if not office.is_active:
            LawyerProfile.objects.filter(office=office).update(
                is_active=False, review_status=LawyerProfile.ReviewStatus.PENDING
            )
        AuditLog.objects.create(
            actor=request.user,
            action="law_office.reviewed",
            object_type="LawOffice",
            object_id=str(pk),
            metadata={"isActive": office.is_active},
        )
        return Response(
            {"id": str(pk), "isApproved": office.is_approved, "isActive": office.is_active}
        )


@extend_schema_view(
    get=extend_schema(
        parameters=[
            OpenApiParameter(
                "status", str, required=False, enum=[*Consultation.Status.values, "stuck", "unpaid"]
            )
        ]
    )
)
class AdminConsultations(ListAPIView):
    permission_classes = [IsStaffRole]
    serializer_class = ConsultationSerializer

    def get_queryset(self):
        qs = Consultation.objects.all()
        s = self.request.query_params.get("status")
        if s == "stuck":
            return qs.filter(
                status="ACTIVE",
                created_at__lt=__import__("django.utils.timezone", fromlist=["now"]).now()
                - __import__("datetime").timedelta(days=7),
            )
        if s == "unpaid":
            return qs.filter(status="AWAITING_PAYMENT")
        specialty = self.request.query_params.get("specialty")
        if specialty:
            qs = qs.filter(specialty=specialty)
        search = self.request.query_params.get("search")
        if search:
            search_filter = Q(title__icontains=search)
            if search.isdigit():
                search_filter |= Q(public_number=int(search))
            qs = qs.filter(search_filter)
        return qs.filter(status=s) if s else qs


class AdminConsultationAction(APIView):
    permission_classes = [IsStaffRole]

    def patch(self, request, pk):
        consultation = get_object_or_404(Consultation, pk=pk)
        action = request.data.get("action")
        reason = str(request.data.get("reason", "")).strip()[:500]
        if action not in {"delete", "request_edit"} or len(reason) < 3:
            raise serializers.ValidationError("حدد الإجراء وسببًا واضحًا.")
        if action == "delete":
            consultation.status = Consultation.Status.CANCELLED
            consultation.cancellation_reason = reason
            consultation.revision_requested = False
            consultation.revision_reason = ""
            consultation.save(update_fields=("status", "cancellation_reason", "revision_requested", "revision_reason"))
            event = "consultation.admin_deleted"
        else:
            consultation.revision_requested = True
            consultation.revision_reason = reason
            consultation.save(update_fields=("revision_requested", "revision_reason"))
            event = "consultation.admin_revision_requested"
        AuditLog.objects.create(actor=request.user, action=event, object_type="Consultation", object_id=str(consultation.pk), metadata={"reason": reason})
        try:
            from notifications.services import notify_user
            notify_user(consultation.client, "تحديث على الاستشارة", reason, {"consultationId": str(consultation.pk)}, f"{event}:{consultation.pk}")
            if consultation.lawyer_id:
                notify_user(consultation.lawyer, "تحديث على الاستشارة", reason, {"consultationId": str(consultation.pk)}, f"{event}:{consultation.pk}:lawyer")
        except Exception:
            pass
        return Response(ConsultationSerializer(consultation).data)


class PaymentSerializer(serializers.ModelSerializer):
    consultation_id = serializers.UUIDField(read_only=True)
    consultation_number = serializers.IntegerField(source="consultation.public_number", read_only=True)
    consultation_title = serializers.CharField(source="consultation.title", read_only=True)
    client_name = serializers.CharField(source="consultation.client.name", read_only=True)
    lawyer_name = serializers.CharField(source="consultation.lawyer.name", read_only=True, allow_null=True)
    consultation_status = serializers.CharField(source="consultation.status", read_only=True)

    class Meta:
        model = Payment
        fields = [
            "id",
            "consultation_id",
            "consultation_number",
            "consultation_title",
            "client_name",
            "lawyer_name",
            "consultation_status",
            "amount",
            "currency",
            "method",
            "provider",
            "provider_ref",
            "status",
            "client_payment_details",
            "client_confirmed_amount",
            "proof_attachment_id",
            "proof_submitted_at",
            "created_at",
        ]


class Transactions(ListAPIView):
    permission_classes = [IsStaffRole]
    serializer_class = PaymentSerializer

    def get_queryset(self):
        return Payment.objects.select_related("consultation", "consultation__client", "consultation__lawyer").order_by("-created_at", "-id")

    def list(self, request, *args, **kwargs):
        if request.query_params.get("report") == "1":
            if request.user.role != User.Role.ADMIN:
                from rest_framework.exceptions import PermissionDenied

                raise PermissionDenied("تقارير المعاملات الكاملة متاحة لمدير النظام فقط")
            queryset = self.filter_queryset(self.get_queryset())
            return Response(self.get_serializer(queryset, many=True).data)
        return super().list(request, *args, **kwargs)


class PaymentDetail(APIView):
    permission_classes = [IsStaffRole]

    def get(self, request, pk):
        payment = get_object_or_404(
            Payment.objects.select_related("consultation", "consultation__client", "consultation__lawyer"),
            pk=pk,
        )
        return Response(PaymentSerializer(payment).data)


class Refund(APIView):
    permission_classes = [IsAdmin]

    @extend_schema(request=None, responses={200: RefundResponseSerializer})
    def post(self, request, pk):
        from django.db import transaction

        from payments.providers import PaymentProviderError, provider
        from payments.views import PaymentProviderUnavailable

        with transaction.atomic():
            p = get_object_or_404(Payment.objects.select_for_update(), pk=pk)
            if p.status != "PAID":
                raise serializers.ValidationError("لا يمكن استرداد معاملة غير مدفوعة")
            try:
                provider().refund(p)
            except PaymentProviderError as exc:
                raise PaymentProviderUnavailable() from exc
            p.status = "REFUNDED"
            p.save(update_fields=["status"])
            earning = LawyerEarning.objects.select_for_update().filter(payment=p).first()
            if earning and earning.status != LawyerEarning.Status.REVERSED:
                earning.status = LawyerEarning.Status.REVERSED
                earning.save(update_fields=["status"])
                AuditLog.objects.create(
                    actor=request.user,
                    action="lawyer.earning.reversed",
                    object_type="LawyerEarning",
                    object_id=str(earning.pk),
                    metadata={"paymentId": str(p.pk), "netAmount": earning.net_amount},
                )
            office_earning = OfficeEarning.objects.select_for_update().filter(payment=p).first()
            if office_earning and office_earning.status != OfficeEarning.Status.REVERSED:
                office_earning.status = OfficeEarning.Status.REVERSED
                office_earning.save(update_fields=["status"])
                AuditLog.objects.create(
                    actor=request.user,
                    action="law_office.earning.reversed",
                    object_type="OfficeEarning",
                    object_id=str(office_earning.pk),
                    metadata={"paymentId": str(p.pk), "amount": office_earning.office_amount},
                )
            AuditLog.objects.create(
                actor=request.user,
                action="payment.refunded",
                object_type="Payment",
                object_id=str(p.id),
            )
        return Response({"id": str(p.id), "status": p.status})
