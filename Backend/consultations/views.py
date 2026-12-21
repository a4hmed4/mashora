import logging

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import Avg, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from core.exceptions import Conflict
from core.models import AuditLog
from core.permissions import IsClient, IsLawyer, can_access_consultation, require_verified_account
from lawyers.models import LawOffice, LawyerEarning, LawyerProfile, OfficeEarning
from payments.models import Payment

from .models import Consultation, Rating, Specialty
from .serializers import (
    AcceptSerializer,
    ConsultationSerializer,
    CreateConsultationSerializer,
    LawyerFeedSerializer,
    RatingSerializer,
)
from .services import accept_consultation, transition

logger = logging.getLogger("mashora")


class CreateView(APIView):
    permission_classes = [IsClient]

    @extend_schema(request=CreateConsultationSerializer, responses={201: ConsultationSerializer})
    def post(self, request):
        require_verified_account(request.user)
        s = CreateConsultationSerializer(data=request.data, context={"request": request})
        s.is_valid(raise_exception=True)
        c = s.save(client=request.user)
        from lawyers.models import LawyerProfile
        from notifications.services import notify_user

        profiles = LawyerProfile.objects.filter(
            is_active=True, specialties__contains=[c.specialty]
        ).select_related("user")
        if c.requested_lawyer_id:
            profiles = profiles.filter(user_id=c.requested_lawyer_id)
        for profile in profiles:
            notify_user(
                profile.user,
                "استشارة جديدة متاحة",
                c.title,
                {"consultationId": str(c.pk), "publicNumber": c.public_number},
                f"consultation.available:{c.pk}:{profile.user_id}",
            )
        return Response(ConsultationSerializer(c).data, status=201)


@extend_schema_view(
    get=extend_schema(
        parameters=[
            OpenApiParameter("status", str, required=False, enum=Consultation.Status.values)
        ]
    )
)
class MineView(ListAPIView):
    permission_classes = [IsClient]
    serializer_class = ConsultationSerializer

    def get_queryset(self):
        return (
            Consultation.objects.filter(client=self.request.user).filter(
                status=self.request.query_params.get("status")
            )
            if self.request.query_params.get("status")
            else Consultation.objects.filter(client=self.request.user)
        )


class DetailView(APIView):
    """Read and permanently delete a consultation for an authorized participant."""

    @extend_schema(request=None, responses={200: ConsultationSerializer})
    def get(self, request, pk):
        consultation = get_object_or_404(Consultation, pk=pk)
        actor = request.user
        if request.headers.get("X-Acting-Lawyer-Id"):
            from chat.views import acting_chat_user
            actor = acting_chat_user(request, consultation)
        if not can_access_consultation(actor, consultation):
            raise PermissionDenied("لا تملك صلاحية الاطلاع على هذه الاستشارة")
        return Response(ConsultationSerializer(consultation).data)

    def delete(self, request, pk):
        require_verified_account(request.user)
        with transaction.atomic():
            consultation = get_object_or_404(
                Consultation.objects.select_for_update(), pk=pk
            )
            if request.user.role == User.Role.LAWYER and consultation.lawyer_id == request.user.pk:
                if consultation.lawyer_hidden_at is None:
                    consultation.lawyer_hidden_at = timezone.now()
                    consultation.save(update_fields=("lawyer_hidden_at",))
                    AuditLog.objects.create(
                        actor=request.user,
                        action="consultation.hidden_by_lawyer",
                        object_type="Consultation",
                        object_id=str(consultation.pk),
                        metadata={"publicNumber": consultation.public_number},
                    )
                    consultation_id = str(consultation.pk)
                    lawyer_id = str(request.user.pk)

                    def disconnect_hidden_lawyer():
                        try:
                            from asgiref.sync import async_to_sync
                            from channels.layers import get_channel_layer

                            async_to_sync(get_channel_layer().group_send)(
                                f"consultation_{consultation_id}",
                                {"type": "consultation.hidden", "lawyer_id": lawyer_id},
                            )
                        except Exception:
                            logger.warning("Could not close hidden lawyer consultation sockets")

                    transaction.on_commit(disconnect_hidden_lawyer)
                return Response(status=204)
            if request.user.role != User.Role.CLIENT or request.user.pk != consultation.client_id:
                raise PermissionDenied("يمكن حذف الاستشارة من العميل أو المحامي المشارك فقط")

            consultation_id = str(consultation.pk)
            public_number = consultation.public_number
            previous_status = consultation.status
            lawyer_id = consultation.lawyer_id
            attachment_keys = list(
                consultation.attachments.values_list("storage_key", flat=True)
            )
            payment_count = Payment.objects.filter(consultation=consultation).count()
            # Remove dependent ledger rows first because payments are protected by the schema.
            LawyerEarning.objects.filter(payment__consultation=consultation).delete()
            OfficeEarning.objects.filter(payment__consultation=consultation).delete()
            Payment.objects.filter(consultation=consultation).delete()
            AuditLog.objects.create(
                actor=request.user,
                action="consultation.permanently_deleted",
                object_type="Consultation",
                object_id=consultation_id,
                metadata={
                    "publicNumber": public_number,
                    "previousStatus": previous_status,
                    "paymentCount": payment_count,
                    "attachmentCount": len(attachment_keys),
                },
            )
            consultation.delete()

            if lawyer_id:
                profile = LawyerProfile.objects.select_for_update().filter(user_id=lawyer_id).first()
                if profile:
                    profile.rating_avg = (
                        Rating.objects.filter(lawyer_id=lawyer_id).aggregate(value=Avg("stars"))["value"]
                        or 0
                    )
                    profile.rating_count = Rating.objects.filter(lawyer_id=lawyer_id).count()
                    profile.cases_count = Consultation.objects.filter(
                        lawyer_id=lawyer_id, status=Consultation.Status.COMPLETED
                    ).count()
                    profile.save(update_fields=("rating_avg", "rating_count", "cases_count"))
                    if profile.office_id:
                        office = LawOffice.objects.select_for_update().get(pk=profile.office_id)
                        office.rating_avg = (
                            LawyerProfile.objects.filter(
                                office_id=profile.office_id, rating_count__gt=0
                            ).aggregate(value=Avg("rating_avg"))["value"]
                            or 0
                        )
                        office.save(update_fields=("rating_avg",))

            if attachment_keys:
                def remove_uploaded_files():
                    try:
                        from uploads.views import s3

                        s3().delete_objects(
                            Bucket=settings.AWS_STORAGE_BUCKET_NAME,
                            Delete={"Objects": [{"Key": key} for key in attachment_keys], "Quiet": True},
                        )
                    except Exception:
                        logger.warning("Could not remove storage objects for deleted consultation")

                transaction.on_commit(remove_uploaded_files)

        return Response(status=204)


class CancelView(APIView):
    permission_classes = [IsClient]

    @extend_schema(request=None, responses={200: ConsultationSerializer})
    def post(self, request, pk):
        require_verified_account(request.user)
        c = get_object_or_404(Consultation, pk=pk, client=request.user)
        return Response(ConsultationSerializer(transition(c, "CANCELLED", request.user)).data)


@extend_schema_view(
    get=extend_schema(
        parameters=[OpenApiParameter("specialty", str, required=False, enum=Specialty.values)]
    )
)
class LawyerFeed(ListAPIView):
    permission_classes = [IsLawyer]
    serializer_class = LawyerFeedSerializer

    def get_queryset(self):
        p = get_object_or_404(LawyerProfile, user=self.request.user, is_active=True)
        qs = Consultation.objects.filter(status="AVAILABLE").filter(
            Q(requested_lawyer=self.request.user)
            | Q(requested_lawyer__isnull=True, specialty__in=p.specialties)
        )
        specialty = self.request.query_params.get("specialty")
        return qs.filter(specialty=specialty) if specialty else qs


class AcceptView(APIView):
    permission_classes = [IsLawyer]

    @extend_schema(request=AcceptSerializer, responses={200: ConsultationSerializer})
    def post(self, request, pk):
        require_verified_account(request.user)
        profile = LawyerProfile.objects.filter(user=request.user, is_active=True).first()
        if not profile:
            raise PermissionDenied("حساب المحامي غير مفعل")
        s = AcceptSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        # The service rechecks specialty after taking the consultation row lock.
        c = accept_consultation(pk, request.user, s.validated_data["price"])
        return Response(ConsultationSerializer(c).data)


@extend_schema_view(
    get=extend_schema(
        parameters=[
            OpenApiParameter("status", str, required=False, enum=Consultation.Status.values)
        ]
    )
)
class LawyerMine(ListAPIView):
    permission_classes = [IsLawyer]
    serializer_class = ConsultationSerializer

    def get_queryset(self):
        qs = Consultation.objects.filter(
            lawyer=self.request.user, lawyer_hidden_at__isnull=True
        )
        s = self.request.query_params.get("status")
        return qs.filter(status=s) if s else qs


class CompleteView(APIView):
    permission_classes = [IsLawyer]

    @extend_schema(request=None, responses={200: ConsultationSerializer})
    def post(self, request, pk):
        require_verified_account(request.user)
        c = get_object_or_404(
            Consultation, pk=pk, lawyer=request.user, lawyer_hidden_at__isnull=True
        )
        if c.status != "ACTIVE":
            raise PermissionDenied("لا يمكن إكمال استشارة غير نشطة")
        return Response(ConsultationSerializer(transition(c, "COMPLETED", request.user)).data)


class RatingView(APIView):
    permission_classes = [IsClient]

    @extend_schema(request=RatingSerializer, responses={201: RatingSerializer})
    def post(self, request, pk):
        require_verified_account(request.user)
        c = get_object_or_404(Consultation, pk=pk, client=request.user)
        if c.status != "COMPLETED":
            raise PermissionDenied("يمكن تقييم الاستشارة بعد إكمالها فقط")
        if not c.lawyer_id:
            raise PermissionDenied("لا يمكن تقييم استشارة بدون محامٍ معين")
        s = RatingSerializer(data=request.data, context={"consultation": c})
        s.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                if Rating.objects.filter(consultation=c).exists():
                    raise Conflict("تم تقييم هذه الاستشارة من قبل")
                profile = (
                    LawyerProfile.objects.select_for_update()
                    .filter(user_id=c.lawyer_id)
                    .first()
                )
                rating = Rating.objects.create(
                    consultation=c,
                    lawyer_id=c.lawyer_id,
                    office=profile.office if profile else None,
                    **s.validated_data,
                )
                if profile:
                    profile.rating_avg = (
                        Rating.objects.filter(lawyer_id=c.lawyer_id).aggregate(value=Avg("stars"))["value"]
                        or 0
                    )
                    profile.rating_count = Rating.objects.filter(lawyer_id=c.lawyer_id).count()
                    profile.save(update_fields=["rating_avg", "rating_count"])
                    if profile.office_id:
                        office = LawOffice.objects.select_for_update().get(pk=profile.office_id)
                        office.rating_avg = (
                            LawyerProfile.objects.filter(office_id=profile.office_id, rating_count__gt=0)
                            .aggregate(value=Avg("rating_avg"))["value"]
                            or 0
                        )
                        office.save(update_fields=["rating_avg"])
                AuditLog.objects.create(
                    actor=request.user,
                    action="rating.created",
                    object_type="Rating",
                    object_id=str(rating.pk),
                    metadata={
                        "consultationId": str(c.pk),
                        "lawyerStars": rating.stars,
                        "officeStars": rating.office_stars,
                    },
                )
        except IntegrityError as exc:
            raise Conflict("تم تقييم هذه الاستشارة من قبل") from exc
        return Response(RatingSerializer(rating).data, status=201)
