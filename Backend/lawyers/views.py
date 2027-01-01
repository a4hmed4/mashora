from datetime import timedelta
from datetime import date

from django.conf import settings
from django.db import transaction
from django.db.models import Avg, Count, F, Q, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from chat.models import Message
from consultations.models import Consultation, Rating
from consultations.serializers import AcceptSerializer, ConsultationSerializer, LawyerFeedSerializer
from consultations.services import accept_consultation, accept_office_owner_consultation, transition
from core.exceptions import Conflict
from core.models import AuditLog
from core.pagination import DefaultCursorPagination
from core.permissions import IsLawyer, IsLawOffice, IsVerifiedAccount, IsVerifiedLawyer, IsVerifiedLawOffice, require_verified_account

from .models import (
    LawyerEarning,
    LawyerProfile,
    LawyerService,
    LawOffice,
    OfficeEarning,
    OfficeWithdrawalRequest,
    WithdrawalRequest,
    LawyerServiceView,
    PayoutProfile,
    LawyerCalendarEvent,
)
from .serializers import (
    LawyerEarningSerializer,
    LawyerProfileSerializer,
    LawyerServiceSerializer,
    OfficeEarningSerializer,
    OfficeFinanceSummarySerializer,
    OfficeWithdrawalRequestSerializer,
    LawyerFinanceSummarySerializer,
    RatingSummarySerializer,
    WithdrawalRequestSerializer,
    PayoutProfileSerializer,
    LawyerCalendarEventSerializer,
)


class LawyerCalendarView(APIView):
    permission_classes = [IsVerifiedLawyer]

    def get(self, request):
        queryset = LawyerCalendarEvent.objects.filter(lawyer=request.user)
        return Response(LawyerCalendarEventSerializer(queryset, many=True).data)

    def post(self, request):
        serializer = LawyerCalendarEventSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        event = serializer.save(lawyer=request.user)
        return Response(LawyerCalendarEventSerializer(event).data, status=201)


class LawyerCalendarEventDetail(APIView):
    permission_classes = [IsVerifiedLawyer]

    def get_object(self, request, pk):
        return get_object_or_404(LawyerCalendarEvent, pk=pk, lawyer=request.user)

    def patch(self, request, pk):
        event = self.get_object(request, pk)
        serializer = LawyerCalendarEventSerializer(event, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        return Response(LawyerCalendarEventSerializer(serializer.save()).data)

    def delete(self, request, pk):
        event = self.get_object(request, pk)
        event.delete()
        return Response(status=204)


class PayoutDetailsView(APIView):
    from rest_framework.permissions import IsAuthenticated
    permission_classes = [IsAuthenticated]

    def _allowed(self, request):
        return request.user.role in ("LAWYER", "LAW_OFFICE")

    def get(self, request):
        if not self._allowed(request):
            return Response({"error": {"message": "بيانات التحويل متاحة للمحامي والمكتب فقط."}}, status=403)
        profile = PayoutProfile.objects.filter(user=request.user).first()
        return Response(PayoutProfileSerializer(profile).data if profile else None)

    def put(self, request):
        if not self._allowed(request):
            return Response({"error": {"message": "بيانات التحويل متاحة للمحامي والمكتب فقط."}}, status=403)
        serializer = PayoutProfileSerializer(PayoutProfile.objects.filter(user=request.user).first(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        values = dict(serializer.validated_data)
        values.pop("cvv", None)
        values.update({"confirmed_by_user": True, "confirmed_at": timezone.now()})
        profile, _ = PayoutProfile.objects.update_or_create(user=request.user, defaults=values)
        AuditLog.objects.create(actor=request.user, action="payout_profile.updated", object_type="PayoutProfile", object_id=str(profile.pk))
        return Response(PayoutProfileSerializer(profile).data)


def _response_speed_minutes(lawyer):
    last_client_message = {}
    total_seconds = 0
    responses = 0
    rows = (
        Message.objects.filter(consultation__lawyer=lawyer)
        .order_by("consultation_id", "created_at", "id")
        .values_list("consultation_id", "sender_id", "consultation__client_id", "created_at")
    )
    for consultation_id, sender_id, client_id, created_at in rows.iterator():
        if sender_id == client_id:
            last_client_message[consultation_id] = created_at
        elif sender_id == lawyer.pk and consultation_id in last_client_message:
            total_seconds += (created_at - last_client_message.pop(consultation_id)).total_seconds()
            responses += 1
    return round(total_seconds / responses / 60, 1) if responses else None


def _profile_payload(profile):
    user = profile.user
    consultations = Consultation.objects.filter(lawyer=user)
    completed = consultations.filter(status=Consultation.Status.COMPLETED).count()
    active = consultations.filter(status=Consultation.Status.ACTIVE).count()
    in_progress = consultations.filter(
        status__in=(Consultation.Status.ACTIVE, Consultation.Status.AWAITING_PAYMENT)
    ).count()
    assigned = consultations.exclude(status__in=(Consultation.Status.AVAILABLE, Consultation.Status.CANCELLED)).count()
    rating_count = Rating.objects.filter(lawyer_id=user.pk).count()
    success_rate = round(completed * 100 / assigned, 1) if assigned else 0
    years = profile.years_experience
    level = "خبير" if completed >= 50 and years >= 5 else "متمرس" if completed >= 20 and years >= 2 else "متقدم" if completed >= 5 and years >= 1 else "مبتدئ"
    from datetime import date
    current_month = timezone.localdate().replace(day=1)
    month_counts = []
    for offset in range(5, -1, -1):
        month_index = current_month.month - 1 - offset
        year = current_month.year + month_index // 12
        month = month_index % 12 + 1
        start = date(year, month, 1)
        end = date(year + 1, 1, 1) if month == 12 else date(year, month + 1, 1)
        month_counts.append({"month": f"{year}-{month:02d}", "completed": consultations.filter(status=Consultation.Status.COMPLETED, completed_at__date__gte=start, completed_at__date__lt=end).count()})
    try:
        identity = user.identity_profile
        identity_verified = bool(identity.verified_at)
    except Exception:
        identity_verified = False
    office_average = (
        LawyerProfile.objects.filter(office_id=profile.office_id, rating_avg__gt=0).aggregate(
            value=Avg("rating_avg")
        )["value"]
        if profile.office_id
        else None
    )
    recent_ratings = RatingSummarySerializer(
        Rating.objects.filter(lawyer_id=user.pk).select_related("consultation", "office").order_by("-created_at")[:10],
        many=True,
    ).data
    profile_data = LawyerProfileSerializer(profile).data
    profile_data.update(
        {
            "ratingCount": rating_count,
            "completedConsultations": completed,
            "activeConsultations": active,
            "inProgressConsultations": in_progress,
            "successRate": success_rate,
            "level": level,
            "yearsExperience": round(years, 1),
            "monthlyCompletions": month_counts,
            "averageResponseMinutes": _response_speed_minutes(user),
            "identityVerified": identity_verified,
            "phoneVerified": bool(user.phone_verified_at),
            "emailVerified": bool(user.email_verified_at),
            "barCardVerified": profile.review_status == LawyerProfile.ReviewStatus.APPROVED,
            "officeRatingAvg": office_average,
            "recentRatings": recent_ratings,
        }
    )
    return profile_data


class LawyerProfileView(APIView):
    permission_classes = [IsLawyer]

    def get(self, request):
        profile = get_object_or_404(
            LawyerProfile.objects.select_related("user", "office"), user=request.user
        )
        profile.last_seen_at = timezone.now()
        profile.save(update_fields=("last_seen_at",))
        return Response(_profile_payload(profile))

    def patch(self, request):
        profile = get_object_or_404(LawyerProfile, user=request.user)
        serializer = LawyerProfileSerializer(profile, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        AuditLog.objects.create(
            actor=request.user,
            action="lawyer.profile.updated",
            object_type="LawyerProfile",
            object_id=str(request.user.pk),
            metadata={"changedFields": sorted(serializer.validated_data.keys())},
        )
        return Response(_profile_payload(profile))


class OfficeLawyerFeed(ListAPIView):
    """Office owner may operate the feed for a verified, active member lawyer."""
    permission_classes = [IsLawOffice]
    serializer_class = LawyerFeedSerializer

    def get_queryset(self):
        require_verified_account(self.request.user)
        office = get_object_or_404(LawOffice, owner=self.request.user, is_active=True, is_approved=True)
        if str(self.kwargs["lawyer_id"]) == str(self.request.user.pk):
            queryset = Consultation.objects.filter(status=Consultation.Status.AVAILABLE)
            specialty = self.request.query_params.get("specialty")
            return queryset.filter(specialty=specialty) if specialty else queryset
        profile = get_object_or_404(
            LawyerProfile.objects.select_related("user"), user_id=self.kwargs["lawyer_id"],
            office=office, is_active=True, review_status=LawyerProfile.ReviewStatus.APPROVED,
        )
        require_verified_account(profile.user)
        queryset = Consultation.objects.filter(status=Consultation.Status.AVAILABLE).filter(
            Q(requested_lawyer=profile.user)
            | Q(requested_lawyer__isnull=True, specialty__in=profile.specialties)
        )
        specialty = self.request.query_params.get("specialty")
        return queryset.filter(specialty=specialty) if specialty else queryset


class OfficeLawyerConsultations(ListAPIView):
    permission_classes = [IsLawOffice]
    serializer_class = ConsultationSerializer

    def get_queryset(self):
        require_verified_account(self.request.user)
        office = get_object_or_404(LawOffice, owner=self.request.user, is_active=True, is_approved=True)
        if str(self.kwargs["lawyer_id"]) == str(self.request.user.pk):
            queryset = Consultation.objects.filter(lawyer=self.request.user, lawyer_hidden_at__isnull=True)
            status_value = self.request.query_params.get("status")
            return queryset.filter(status=status_value) if status_value else queryset
        profile = get_object_or_404(
            LawyerProfile, user_id=self.kwargs["lawyer_id"], office=office,
            is_active=True, review_status=LawyerProfile.ReviewStatus.APPROVED,
        )
        require_verified_account(profile.user)
        queryset = Consultation.objects.filter(lawyer=profile.user, lawyer_hidden_at__isnull=True)
        status_value = self.request.query_params.get("status")
        return queryset.filter(status=status_value) if status_value else queryset


class OfficeLawyerAccept(APIView):
    permission_classes = [IsLawOffice]

    def post(self, request, lawyer_id, pk):
        require_verified_account(request.user)
        office = get_object_or_404(LawOffice, owner=request.user, is_active=True, is_approved=True)
        owner_mode = str(lawyer_id) == str(request.user.pk)
        profile = None if owner_mode else get_object_or_404(
            LawyerProfile.objects.select_related("user"), user_id=lawyer_id, office=office,
            is_active=True, review_status=LawyerProfile.ReviewStatus.APPROVED,
        )
        if profile:
            require_verified_account(profile.user)
        serializer = AcceptSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        consultation = accept_office_owner_consultation(pk, request.user, serializer.validated_data["price"]) if owner_mode else accept_consultation(pk, profile.user, serializer.validated_data["price"])
        AuditLog.objects.create(
            actor=request.user, action="law_office.lawyer.consultation.accepted",
            object_type="Consultation", object_id=str(consultation.pk),
            metadata={"lawyerId": str(request.user.pk if owner_mode else profile.user_id), "ownerMode": owner_mode},
        )
        return Response(ConsultationSerializer(consultation).data)


class OfficeLawyerComplete(APIView):
    permission_classes = [IsLawOffice]

    def post(self, request, lawyer_id, pk):
        require_verified_account(request.user)
        office = get_object_or_404(LawOffice, owner=request.user, is_active=True, is_approved=True)
        owner_mode = str(lawyer_id) == str(request.user.pk)
        profile = None if owner_mode else get_object_or_404(
            LawyerProfile, user_id=lawyer_id, office=office, is_active=True,
            review_status=LawyerProfile.ReviewStatus.APPROVED,
        )
        if profile:
            require_verified_account(profile.user)
        consultation = get_object_or_404(Consultation, pk=pk, lawyer=request.user if owner_mode else profile.user, lawyer_hidden_at__isnull=True)
        if consultation.status != Consultation.Status.ACTIVE:
            raise Conflict("لا يمكن إكمال استشارة غير نشطة")
        consultation = transition(consultation, Consultation.Status.COMPLETED, request.user)
        AuditLog.objects.create(
            actor=request.user, action="law_office.lawyer.consultation.completed",
            object_type="Consultation", object_id=str(consultation.pk),
            metadata={"lawyerId": str(request.user.pk if owner_mode else profile.user_id), "ownerMode": owner_mode},
        )
        return Response(ConsultationSerializer(consultation).data)

class LawyerProfileConsultations(ListAPIView):
    permission_classes = [IsVerifiedLawyer]
    from consultations.serializers import ConsultationSerializer

    serializer_class = ConsultationSerializer

    def get_queryset(self):
        status_filter = self.request.query_params.get("status")
        qs = Consultation.objects.filter(lawyer=self.request.user).select_related(
            "client", "lawyer"
        ).filter(lawyer_hidden_at__isnull=True)
        if status_filter == "COMPLETED":
            return qs.filter(status=Consultation.Status.COMPLETED)
        if status_filter == "ACTIVE":
            return qs.filter(status=Consultation.Status.ACTIVE)
        if status_filter == "IN_PROGRESS":
            return qs.filter(status__in=(Consultation.Status.ACTIVE, Consultation.Status.AWAITING_PAYMENT))
        return qs


class LawyerServiceManagement(APIView):
    permission_classes = [IsVerifiedLawyer]

    def get(self, request):
        services = LawyerService.objects.filter(lawyer=request.user)
        return Response(LawyerServiceSerializer(services, many=True).data)

    def post(self, request):
        require_verified_account(request.user)
        serializer = LawyerServiceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        service = serializer.save(lawyer=request.user)
        AuditLog.objects.create(
            actor=request.user,
            action="lawyer.service.created",
            object_type="LawyerService",
            object_id=str(service.pk),
        )
        return Response(LawyerServiceSerializer(service).data, status=201)


class LawyerServiceManagementDetail(APIView):
    permission_classes = [IsVerifiedLawyer]

    def patch(self, request, pk):
        require_verified_account(request.user)
        service = get_object_or_404(LawyerService, pk=pk, lawyer=request.user)
        serializer = LawyerServiceSerializer(service, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        require_verified_account(request.user)
        service = get_object_or_404(LawyerService, pk=pk, lawyer=request.user)
        service.is_active = False
        service.save(update_fields=("is_active", "updated_at"))
        AuditLog.objects.create(
            actor=request.user,
            action="lawyer.service.archived",
            object_type="LawyerService",
            object_id=str(service.pk),
        )
        return Response(status=204)


class OfficeServiceManagement(APIView):
    permission_classes = [IsVerifiedLawOffice]

    def get(self, request):
        return Response(LawyerServiceSerializer(LawyerService.objects.filter(lawyer=request.user), many=True).data)

    def post(self, request):
        require_verified_account(request.user)
        office = get_object_or_404(LawOffice, owner=request.user)
        if not office.is_active or not office.is_approved:
            raise PermissionDenied("يجب اعتماد المكتب قبل نشر الخدمات")
        serializer = LawyerServiceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        service = serializer.save(lawyer=request.user)
        AuditLog.objects.create(actor=request.user, action="law_office.service.created", object_type="LawyerService", object_id=str(service.pk))
        return Response(LawyerServiceSerializer(service).data, status=201)


class OfficeServiceManagementDetail(APIView):
    permission_classes = [IsVerifiedLawOffice]

    def patch(self, request, pk):
        require_verified_account(request.user)
        service = get_object_or_404(LawyerService, pk=pk, lawyer=request.user)
        serializer = LawyerServiceSerializer(service, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save(moderation_status=LawyerService.ModerationStatus.PENDING, rejection_reason="", moderated_at=None, moderated_by=None)
        return Response(serializer.data)

    def delete(self, request, pk):
        require_verified_account(request.user)
        service = get_object_or_404(LawyerService, pk=pk, lawyer=request.user)
        service.is_active = False
        service.save(update_fields=("is_active", "updated_at"))
        return Response(status=204)


def public_service_queryset():
    return LawyerService.objects.filter(
            is_active=True,
            moderation_status=LawyerService.ModerationStatus.APPROVED,
        ).filter(
            Q(lawyer__role="LAWYER", lawyer__is_active=True, lawyer__lawyer_profile__is_active=True, lawyer__lawyer_profile__review_status=LawyerProfile.ReviewStatus.APPROVED)
            | Q(lawyer__role="LAW_OFFICE", lawyer__law_office__is_active=True, lawyer__law_office__is_approved=True)
        )


class PublicLawyerServices(ListAPIView):
    permission_classes = [IsVerifiedAccount]
    serializer_class = LawyerServiceSerializer

    def get_queryset(self):
        queryset = public_service_queryset()
        specialty = self.request.query_params.get("specialty")
        provider = self.request.query_params.get("provider")
        if specialty:
            queryset = queryset.filter(Q(specialties__contains=[specialty]) | Q(specialty=specialty))
        if provider == "OFFICE":
            queryset = queryset.filter(lawyer__role="LAW_OFFICE")
        elif provider == "LAWYER":
            queryset = queryset.filter(lawyer__role="LAWYER")
        return queryset


class PublicLawyerServiceDetail(APIView):
    permission_classes = [IsVerifiedAccount]
    def get(self, request, pk):
        service = public_service_queryset().filter(pk=pk).first()
        if service is None and request.user.is_authenticated:
            service = LawyerService.objects.filter(pk=pk).filter(
                Q(lawyer=request.user) | Q(lawyer__lawyer_profile__office__owner=request.user)
            ).first()
        if service is None:
            raise NotFound("الخدمة غير متاحة أو لم تعد منشورة.")
        if request.user.is_authenticated:
            _, created = LawyerServiceView.objects.get_or_create(service=service, user=request.user)
            if created:
                LawyerService.objects.filter(pk=service.pk).update(view_count=F("view_count") + 1)
                service.refresh_from_db(fields=("view_count",))
        return Response(LawyerServiceSerializer(service).data)


def _filter_finance_period(earnings, withdrawals, request):
    year = request.query_params.get("year")
    month = request.query_params.get("month")
    date_from = request.query_params.get("from")
    date_to = request.query_params.get("to")
    if year and year.isdigit():
        earnings = earnings.filter(created_at__year=int(year))
        withdrawals = withdrawals.filter(created_at__year=int(year))
    if month and month.isdigit() and 1 <= int(month) <= 12:
        earnings = earnings.filter(created_at__month=int(month))
        withdrawals = withdrawals.filter(created_at__month=int(month))
    if date_from:
        earnings = earnings.filter(created_at__date__gte=date_from)
        withdrawals = withdrawals.filter(created_at__date__gte=date_from)
    if date_to:
        earnings = earnings.filter(created_at__date__lte=date_to)
        withdrawals = withdrawals.filter(created_at__date__lte=date_to)
    return earnings, withdrawals


class LawyerEarningsView(APIView):
    permission_classes = [IsLawyer]

    def get(self, request):
        report_mode = request.query_params.get("report") == "1"
        earnings = LawyerEarning.objects.filter(lawyer=request.user)
        withdrawals = WithdrawalRequest.objects.filter(lawyer=request.user)
        earnings, withdrawals = _filter_finance_period(earnings, withdrawals, request)
        totals = earnings.exclude(status=LawyerEarning.Status.REVERSED).aggregate(
            gross=Sum("gross_amount"),
            commission=Sum("commission_amount"),
            office=Sum("office_amount"),
            net=Sum("net_amount"),
        )
        pending = earnings.filter(status=LawyerEarning.Status.PENDING).aggregate(
            value=Sum("net_amount")
        )["value"] or 0
        approved_earnings = earnings.filter(status=LawyerEarning.Status.AVAILABLE).aggregate(
            value=Sum("net_amount")
        )["value"] or 0
        withdrawn = withdrawals.filter(status=WithdrawalRequest.Status.PAID).aggregate(
            value=Sum("amount")
        )["value"] or 0
        reserved = withdrawals.filter(
            status__in=(WithdrawalRequest.Status.PENDING, WithdrawalRequest.Status.APPROVED)
        ).aggregate(value=Sum("amount"))["value"] or 0
        payload = {
            "grossEarnings": totals["gross"] or 0,
            "platformCommission": totals["commission"] or 0,
            "officeShareTotal": totals["office"] or 0,
            "totalBalance": max((totals["net"] or 0) - withdrawn, 0),
            "pendingBalance": pending,
            "availableBalance": max(approved_earnings - withdrawn, 0),
            "withdrawableBalance": max(approved_earnings - reserved - withdrawn, 0),
            "withdrawnTotal": withdrawn,
            "commissionPercent": settings.PLATFORM_COMMISSION_PERCENT,
            "officePercent": settings.OFFICE_EARNING_PERCENT,
            "minimumWithdrawal": settings.MIN_WITHDRAWAL_AMOUNT,
            "maximumWithdrawal": settings.MAX_WITHDRAWAL_AMOUNT,
            "earnings": LawyerEarningSerializer(
                earnings.select_related("payment__consultation") if report_mode else earnings.select_related("payment__consultation")[:50], many=True
            ).data,
            "withdrawals": WithdrawalRequestSerializer(withdrawals if report_mode else withdrawals[:50], many=True).data,
        }
        return Response(LawyerFinanceSummarySerializer(payload).data)


class LawyerWithdrawalListCreateView(APIView):
    permission_classes = [IsLawyer]

    def get(self, request):
        qs = WithdrawalRequest.objects.filter(lawyer=request.user)
        paginator = DefaultCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(WithdrawalRequestSerializer(page, many=True).data)

    def post(self, request):
        require_verified_account(request.user)
        serializer = WithdrawalRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        amount = serializer.validated_data["amount"]
        with transaction.atomic():
            LawyerProfile.objects.select_for_update().get(user=request.user)
            earnings = LawyerEarning.objects.filter(lawyer=request.user)
            available = earnings.filter(status=LawyerEarning.Status.AVAILABLE).aggregate(
                value=Sum("net_amount")
            )["value"] or 0
            reserved = WithdrawalRequest.objects.filter(
                lawyer=request.user,
                status__in=(WithdrawalRequest.Status.PENDING, WithdrawalRequest.Status.APPROVED),
            ).aggregate(value=Sum("amount"))["value"] or 0
            withdrawn = WithdrawalRequest.objects.filter(
                lawyer=request.user, status=WithdrawalRequest.Status.PAID
            ).aggregate(value=Sum("amount"))["value"] or 0
            if amount > available - reserved - withdrawn:
                raise Conflict("المبلغ المطلوب أكبر من رصيدك المتاح للسحب")
            withdrawal = serializer.save(lawyer=request.user)
            AuditLog.objects.create(
                actor=request.user,
                action="lawyer.withdrawal.requested",
                object_type="WithdrawalRequest",
                object_id=str(withdrawal.pk),
                metadata={"amount": amount, "method": withdrawal.method},
            )
        return Response(WithdrawalRequestSerializer(withdrawal).data, status=201)


class OfficeEarningsView(APIView):
    permission_classes = [IsLawOffice]

    def get(self, request):
        report_mode = request.query_params.get("report") == "1"
        office = get_object_or_404(LawOffice, owner=request.user)
        earnings = OfficeEarning.objects.filter(office=office)
        withdrawals = OfficeWithdrawalRequest.objects.filter(office=office)
        earnings, withdrawals = _filter_finance_period(earnings, withdrawals, request)
        totals = earnings.exclude(status=OfficeEarning.Status.REVERSED).aggregate(
            gross=Sum("gross_amount"), commission=Sum("platform_commission"), amount=Sum("office_amount")
        )
        pending = earnings.filter(status=OfficeEarning.Status.PENDING).aggregate(
            value=Sum("office_amount")
        )["value"] or 0
        approved = earnings.filter(status=OfficeEarning.Status.AVAILABLE).aggregate(
            value=Sum("office_amount")
        )["value"] or 0
        withdrawn = withdrawals.filter(status=OfficeWithdrawalRequest.Status.PAID).aggregate(
            value=Sum("amount")
        )["value"] or 0
        reserved = withdrawals.filter(
            status__in=(OfficeWithdrawalRequest.Status.PENDING, OfficeWithdrawalRequest.Status.APPROVED)
        ).aggregate(value=Sum("amount"))["value"] or 0
        payload = {
            "grossEarnings": totals["gross"] or 0,
            "platformCommission": totals["commission"] or 0,
            "officeEarnings": totals["amount"] or 0,
            "totalBalance": max((totals["amount"] or 0) - withdrawn, 0),
            "pendingBalance": pending,
            "availableBalance": max(approved - withdrawn, 0),
            "withdrawableBalance": max(approved - reserved - withdrawn, 0),
            "withdrawnTotal": withdrawn,
            "commissionPercent": settings.PLATFORM_COMMISSION_PERCENT,
            "officePercent": settings.OFFICE_EARNING_PERCENT,
            "minimumWithdrawal": settings.MIN_WITHDRAWAL_AMOUNT,
            "maximumWithdrawal": settings.MAX_WITHDRAWAL_AMOUNT,
            "earnings": OfficeEarningSerializer(
                earnings.select_related("payment__consultation", "payment__consultation__lawyer") if report_mode else earnings.select_related("payment__consultation", "payment__consultation__lawyer")[:50], many=True
            ).data,
            "withdrawals": OfficeWithdrawalRequestSerializer(withdrawals if report_mode else withdrawals[:50], many=True).data,
        }
        return Response(OfficeFinanceSummarySerializer(payload).data)


class LawOfficeDashboard(APIView):
    permission_classes = [IsLawOffice]

    def get(self, request):
        office = get_object_or_404(LawOffice, owner=request.user)
        period = request.query_params.get("period", "6m")
        start_raw = request.query_params.get("from")
        end_raw = request.query_params.get("to")
        lawyers = LawyerProfile.objects.filter(office=office).select_related("user")
        lawyer_ids = list(lawyers.values_list("user_id", flat=True))
        consultations = Consultation.objects.filter(lawyer_id__in=lawyer_ids)
        services = LawyerService.objects.filter(lawyer_id__in=lawyer_ids).select_related("lawyer", "lawyer__lawyer_profile", "lawyer__lawyer_profile__office")
        completed = consultations.filter(status=Consultation.Status.COMPLETED).count()
        active = consultations.filter(status=Consultation.Status.ACTIVE).count()
        pending = consultations.filter(status=Consultation.Status.AWAITING_PAYMENT).count()
        month = timezone.localdate().replace(day=1)
        if period == "1m": months = 1
        elif period == "1y": months = 12
        else: months = 6
        monthly = []
        for offset in range(months - 1, -1, -1):
            index = month.month - 1 - offset
            year = month.year + index // 12
            month_num = index % 12 + 1
            start = date(year, month_num, 1)
            end = date(year + 1, 1, 1) if month_num == 12 else date(year, month_num + 1, 1)
            query = consultations.filter(status=Consultation.Status.COMPLETED, completed_at__date__gte=start, completed_at__date__lt=end)
            if period == "custom" and start_raw and end_raw:
                query = consultations.filter(status=Consultation.Status.COMPLETED, completed_at__date__gte=start_raw, completed_at__date__lte=end_raw)
            monthly.append({"month": f"{year}-{month_num:02d}", "completed": query.count()})
        earnings = OfficeEarning.objects.filter(office=office)
        withdrawals = OfficeWithdrawalRequest.objects.filter(office=office)
        paid = earnings.exclude(status=OfficeEarning.Status.REVERSED).aggregate(total=Sum("gross_amount"))["total"] or 0
        pending_balance = earnings.filter(status=OfficeEarning.Status.PENDING).aggregate(total=Sum("office_amount"))["total"] or 0
        available = earnings.filter(status=OfficeEarning.Status.AVAILABLE).aggregate(total=Sum("office_amount"))["total"] or 0
        sent = withdrawals.filter(status=OfficeWithdrawalRequest.Status.PAID).aggregate(total=Sum("amount"))["total"] or 0
        reserved = withdrawals.filter(status__in=(OfficeWithdrawalRequest.Status.PENDING, OfficeWithdrawalRequest.Status.APPROVED)).aggregate(total=Sum("amount"))["total"] or 0
        office_lawyers = []
        for profile in lawyers:
            lawyer_consults = Consultation.objects.filter(lawyer_id=profile.user_id)
            office_lawyers.append({
                "id": str(profile.user_id), "name": profile.user.name, "phone": profile.user.phone,
                "barNumber": profile.bar_number, "reviewStatus": profile.review_status,
                "isActive": profile.is_active, "ratingAvg": profile.rating_avg,
                "completedConsultations": lawyer_consults.filter(status=Consultation.Status.COMPLETED).count(),
                "activeConsultations": lawyer_consults.filter(status=Consultation.Status.ACTIVE).count(),
                "servicesCount": LawyerService.objects.filter(lawyer=profile.user, is_active=True).count(),
            })
        return Response({
            "officeName": office.legal_name, "isApproved": office.is_approved, "isActive": office.is_active,
            "lawyerCount": len(office_lawyers), "activeLawyers": sum(1 for item in office_lawyers if item["isActive"]),
            "pendingLawyers": sum(1 for item in office_lawyers if not item["isActive"]),
            "serviceCount": services.count(), "consultationCount": consultations.count(),
            "activeConsultations": active, "awaitingPayment": pending, "completedConsultations": completed,
            "officeRatingAvg": office.rating_avg, "grossPaid": paid, "pendingBalance": pending_balance,
            "availableBalance": max(available - sent, 0), "withdrawableBalance": max(available - sent - reserved, 0),
            "withdrawnTotal": sent, "monthlyCompletions": monthly, "lawyers": office_lawyers,
            "services": LawyerServiceSerializer(services[:8], many=True).data,
        })


class OfficeWithdrawalListCreateView(APIView):
    permission_classes = [IsLawOffice]

    def get(self, request):
        office = get_object_or_404(LawOffice, owner=request.user)
        qs = OfficeWithdrawalRequest.objects.filter(office=office)
        paginator = DefaultCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(OfficeWithdrawalRequestSerializer(page, many=True).data)

    def post(self, request):
        require_verified_account(request.user)
        serializer = OfficeWithdrawalRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        amount = serializer.validated_data["amount"]
        with transaction.atomic():
            office = get_object_or_404(
                LawOffice.objects.select_for_update(), owner=request.user, is_active=True, is_approved=True
            )
            earnings = OfficeEarning.objects.filter(office=office, status=OfficeEarning.Status.AVAILABLE)
            available = earnings.aggregate(value=Sum("office_amount"))["value"] or 0
            withdrawals = OfficeWithdrawalRequest.objects.filter(office=office)
            reserved = withdrawals.filter(
                status__in=(OfficeWithdrawalRequest.Status.PENDING, OfficeWithdrawalRequest.Status.APPROVED)
            ).aggregate(value=Sum("amount"))["value"] or 0
            withdrawn = withdrawals.filter(status=OfficeWithdrawalRequest.Status.PAID).aggregate(
                value=Sum("amount")
            )["value"] or 0
            if amount > available - reserved - withdrawn:
                raise Conflict("المبلغ المطلوب أكبر من رصيد المكتب المتاح للسحب")
            withdrawal = serializer.save(office=office)
            AuditLog.objects.create(
                actor=request.user,
                action="law_office.withdrawal.requested",
                object_type="OfficeWithdrawalRequest",
                object_id=str(withdrawal.pk),
                metadata={"amount": amount, "method": withdrawal.method},
            )
        return Response(OfficeWithdrawalRequestSerializer(withdrawal).data, status=201)
