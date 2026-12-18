from django.db.models import Sum
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import serializers
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from django.conf import settings
import hashlib
import hmac

from accounts.models import User
from consultations.models import Consultation, Specialty
from consultations.serializers import ConsultationSerializer
from core.models import AuditLog
from core.permissions import IsAdmin, IsStaffRole
from lawyers.models import LawOffice, LawyerEarning, LawyerProfile, WithdrawalRequest
from payments.models import Payment


class AdminStatsSerializer(serializers.Serializer):
    totalConsultations = serializers.IntegerField()
    awaitingPayment = serializers.IntegerField()
    active = serializers.IntegerField()
    totalRevenue = serializers.IntegerField()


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
            }
        )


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


class RefundResponseSerializer(serializers.Serializer):
    id = serializers.CharField()
    status = serializers.ChoiceField(choices=Payment.Status.choices)


class LawOfficeApprovalSerializer(serializers.Serializer):
    is_active = serializers.BooleanField()


def update_lawyer(request, pk, changes):
    profile = get_object_or_404(LawyerProfile, user_id=pk)
    if "is_active" in changes:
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
                {
                    "id": str(p.user_id),
                    "name": p.user.name,
                    "phone": p.user.phone,
                    "specialties": p.specialties,
                    "barNumber": p.bar_number,
                    "isActive": p.is_active,
                    "reviewStatus": p.review_status,
                    "identityFrontAttachmentId": getattr(
                        getattr(p.user, "identity_profile", None), "id_front_id", None
                    ),
                    "identityBackAttachmentId": getattr(
                        getattr(p.user, "identity_profile", None), "id_back_id", None
                    ),
                    "barCardAttachmentId": (
                        p.bar_card_document.attachment_id if p.bar_card_document else None
                    ),
                }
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
            is_active=d["is_active"],
            review_status=(
                LawyerProfile.ReviewStatus.APPROVED
                if d["is_active"]
                else LawyerProfile.ReviewStatus.PENDING
            ),
        )
        AuditLog.objects.create(
            actor=request.user,
            action="lawyer.created",
            object_type="LawyerProfile",
            object_id=str(user.pk),
        )
        return Response(
            {"id": str(user.id), "name": user.name, "isActive": p.is_active}, status=201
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
                        "licenseAttachmentId": office.license_document.attachment_id,
                    }
                    for office in LawOffice.objects.select_related("owner").order_by("legal_name")
                ]
            }
        )


class LawOfficeApproval(APIView):
    permission_classes = [IsStaffRole]

    def patch(self, request, pk):
        serializer = LawOfficeApprovalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        office = get_object_or_404(LawOffice, owner_id=pk)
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
        return qs.filter(status=s) if s else qs


class PaymentSerializer(serializers.ModelSerializer):
    consultation_id = serializers.UUIDField(read_only=True)

    class Meta:
        model = Payment
        fields = [
            "id",
            "consultation_id",
            "amount",
            "currency",
            "method",
            "provider",
            "provider_ref",
            "status",
            "created_at",
        ]


class Transactions(ListAPIView):
    permission_classes = [IsStaffRole]
    serializer_class = PaymentSerializer

    def get_queryset(self):
        return Payment.objects.order_by("-created_at", "-id")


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
            AuditLog.objects.create(
                actor=request.user,
                action="payment.refunded",
                object_type="Payment",
                object_id=str(p.id),
            )
        return Response({"id": str(p.id), "status": p.status})
