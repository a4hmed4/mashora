from django.db import IntegrityError, transaction
from django.db.models import Avg
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from core.exceptions import Conflict
from core.permissions import IsClient, IsLawyer, can_access_consultation
from core.models import AuditLog
from lawyers.models import LawOffice, LawyerProfile

from .models import Consultation, Rating, Specialty
from .serializers import (
    AcceptSerializer,
    ConsultationSerializer,
    CreateConsultationSerializer,
    LawyerFeedSerializer,
    RatingSerializer,
)
from .services import accept_consultation, transition


class CreateView(APIView):
    permission_classes = [IsClient]

    @extend_schema(request=CreateConsultationSerializer, responses={201: ConsultationSerializer})
    def post(self, request):
        s = CreateConsultationSerializer(data=request.data, context={"request": request})
        s.is_valid(raise_exception=True)
        c = s.save(client=request.user)
        from lawyers.models import LawyerProfile
        from notifications.services import notify_user

        profiles = LawyerProfile.objects.filter(
            is_active=True, specialties__contains=[c.specialty]
        ).select_related("user")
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
    @extend_schema(request=None, responses={200: ConsultationSerializer})
    def get(self, request, pk):
        c = get_object_or_404(Consultation, pk=pk)
        if not can_access_consultation(request.user, c):
            raise PermissionDenied("لا تملك صلاحية الاطلاع على هذه الاستشارة")
        return Response(ConsultationSerializer(c).data)


class CancelView(APIView):
    permission_classes = [IsClient]

    @extend_schema(request=None, responses={200: ConsultationSerializer})
    def post(self, request, pk):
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
        qs = Consultation.objects.filter(status="AVAILABLE", specialty__in=p.specialties)
        specialty = self.request.query_params.get("specialty")
        return qs.filter(specialty=specialty) if specialty else qs


class AcceptView(APIView):
    permission_classes = [IsLawyer]

    @extend_schema(request=AcceptSerializer, responses={200: ConsultationSerializer})
    def post(self, request, pk):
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
        qs = Consultation.objects.filter(lawyer=self.request.user)
        s = self.request.query_params.get("status")
        return qs.filter(status=s) if s else qs


class CompleteView(APIView):
    permission_classes = [IsLawyer]

    @extend_schema(request=None, responses={200: ConsultationSerializer})
    def post(self, request, pk):
        c = get_object_or_404(Consultation, pk=pk, lawyer=request.user)
        if c.status != "ACTIVE":
            raise PermissionDenied("لا يمكن إكمال استشارة غير نشطة")
        return Response(ConsultationSerializer(transition(c, "COMPLETED", request.user)).data)


class RatingView(APIView):
    permission_classes = [IsClient]

    @extend_schema(request=RatingSerializer, responses={201: RatingSerializer})
    def post(self, request, pk):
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
