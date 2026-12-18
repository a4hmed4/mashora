from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Avg, Count, Sum
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from chat.models import Message
from consultations.models import Consultation, Rating
from core.exceptions import Conflict
from core.models import AuditLog
from core.permissions import IsLawyer

from .models import LawyerEarning, LawyerProfile, LawOffice, WithdrawalRequest
from .serializers import (
    LawyerEarningSerializer,
    LawyerProfileSerializer,
    LawyerFinanceSummarySerializer,
    RatingSummarySerializer,
    WithdrawalRequestSerializer,
)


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
    level = "خبير" if completed >= 50 else "متمرس" if completed >= 20 else "متقدم" if completed >= 5 else "مبتدئ"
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


class LawyerProfileConsultations(ListAPIView):
    permission_classes = [IsLawyer]
    from consultations.serializers import ConsultationSerializer

    serializer_class = ConsultationSerializer

    def get_queryset(self):
        status_filter = self.request.query_params.get("status")
        qs = Consultation.objects.filter(lawyer=self.request.user).select_related(
            "client", "lawyer"
        )
        if status_filter == "COMPLETED":
            return qs.filter(status=Consultation.Status.COMPLETED)
        if status_filter == "ACTIVE":
            return qs.filter(status=Consultation.Status.ACTIVE)
        if status_filter == "IN_PROGRESS":
            return qs.filter(status__in=(Consultation.Status.ACTIVE, Consultation.Status.AWAITING_PAYMENT))
        return qs


class LawyerEarningsView(APIView):
    permission_classes = [IsLawyer]

    def get(self, request):
        earnings = LawyerEarning.objects.filter(lawyer=request.user)
        withdrawals = WithdrawalRequest.objects.filter(lawyer=request.user)
        totals = earnings.exclude(status=LawyerEarning.Status.REVERSED).aggregate(
            gross=Sum("gross_amount"), commission=Sum("commission_amount"), net=Sum("net_amount")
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
            "totalBalance": max((totals["net"] or 0) - withdrawn, 0),
            "pendingBalance": pending,
            "availableBalance": max(approved_earnings - withdrawn, 0),
            "withdrawableBalance": max(approved_earnings - reserved - withdrawn, 0),
            "withdrawnTotal": withdrawn,
            "commissionPercent": settings.PLATFORM_COMMISSION_PERCENT,
            "minimumWithdrawal": settings.MIN_WITHDRAWAL_AMOUNT,
            "maximumWithdrawal": settings.MAX_WITHDRAWAL_AMOUNT,
            "earnings": LawyerEarningSerializer(
                earnings.select_related("payment__consultation")[:50], many=True
            ).data,
            "withdrawals": WithdrawalRequestSerializer(withdrawals[:50], many=True).data,
        }
        return Response(LawyerFinanceSummarySerializer(payload).data)


class LawyerWithdrawalListCreateView(APIView):
    permission_classes = [IsLawyer]

    def get(self, request):
        qs = WithdrawalRequest.objects.filter(lawyer=request.user)
        from core.pagination import DefaultCursorPagination

        paginator = DefaultCursorPagination()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(WithdrawalRequestSerializer(page, many=True).data)

    def post(self, request):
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
