from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from consultations.models import Attachment, Consultation
from core.permissions import account_is_verified, require_verified_account
from core.pagination import DefaultCursorPagination

from .models import ConversationReadState, Message, ProfessionalConversation, ProfessionalMessage
from .serializers import (
    MessagePageSerializer,
    MessageSerializer,
    ProfessionalConversationCreateSerializer,
    ProfessionalConversationSerializer,
    ProfessionalMessageCreateSerializer,
    ProfessionalMessageSerializer,
    SendMessageSerializer,
)
from accounts.models import User
from lawyers.models import LawOffice, LawyerProfile


def authorize(user, c):
    if user.pk not in (c.client_id, c.lawyer_id):
        raise PermissionDenied("لا تملك صلاحية الاطلاع على المحادثة")
    if user.pk == c.lawyer_id and c.lawyer_hidden_at is not None:
        raise PermissionDenied("لم تعد هذه الاستشارة ظاهرة في حسابك")
    if c.status not in ("ACTIVE", "COMPLETED"):
        raise PermissionDenied("المحادثة متاحة بعد تأكيد الدفع فقط")


def acting_chat_user(request, consultation):
    """Resolve an office owner's explicit lawyer delegation for this consultation."""
    actor = request.user
    lawyer_id = request.headers.get("X-Acting-Lawyer-Id")
    if not lawyer_id:
        return actor
    if actor.role != "LAW_OFFICE":
        raise PermissionDenied("تفويض المحامي متاح لصاحب المكتب فقط")
    require_verified_account(actor)
    office = get_object_or_404(LawOffice, owner=actor, is_active=True, is_approved=True)
    if lawyer_id == str(actor.pk) and consultation.lawyer_id == actor.pk:
        return actor
    profile = get_object_or_404(
        LawyerProfile.objects.select_related("user"), user_id=lawyer_id, office=office,
        is_active=True, review_status=LawyerProfile.ReviewStatus.APPROVED,
    )
    require_verified_account(profile.user)
    if consultation.lawyer_id != profile.user_id:
        raise PermissionDenied("المحامي المحدد غير مسند إليه هذه الاستشارة")
    return profile.user


class MessageList(ListAPIView):
    serializer_class = MessageSerializer

    def get_queryset(self):
        c = get_object_or_404(Consultation, pk=self.kwargs["pk"])
        authorize(acting_chat_user(self.request, c), c)
        return (
            Message.objects.filter(consultation=c)
            .select_related("sender")
            .order_by("-created_at", "-id")
        )


class UnreadConversations(APIView):
    def get(self, request):
        consultations = Consultation.objects.filter(
            Q(client=request.user) | Q(lawyer=request.user),
            status__in=("ACTIVE", "COMPLETED"),
        ).filter(messages__isnull=False).distinct()
        if request.user.role == "LAWYER":
            consultations = consultations.filter(lawyer_hidden_at__isnull=True)
        results = []
        total = 0
        for consultation in consultations.only("id", "client_id", "lawyer_id"):
            state = ConversationReadState.objects.filter(
                consultation=consultation, user=request.user
            ).first()
            incoming = Message.objects.filter(consultation=consultation).exclude(sender=request.user)
            if state:
                incoming = incoming.filter(created_at__gt=state.read_at)
            count = incoming.count()
            if count:
                total += count
                results.append({"consultationId": str(consultation.pk), "unreadCount": count})
        return Response({"total": total, "consultations": results})


class MessageCreate(APIView):
    @extend_schema(request=SendMessageSerializer, responses={201: MessageSerializer})
    def post(self, request, pk):
        require_verified_account(request.user)
        s = SendMessageSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        with transaction.atomic():
            c = get_object_or_404(Consultation.objects.select_for_update(), pk=pk)
            sender = acting_chat_user(request, c)
            authorize(sender, c)
            if c.status != "ACTIVE":
                raise PermissionDenied("المحادثة للقراءة فقط")
            attachment = None
            kind = "TEXT"
            if d.get("attachment_id"):
                attachment = get_object_or_404(
                    Attachment.objects.filter(Q(consultation=c) | Q(consultation__isnull=True)),
                    pk=d["attachment_id"],
                    uploader=request.user,
                    verified_at__isnull=False,
                )
                kind = {"VOICE": "VOICE"}.get(attachment.kind, "FILE")
            m = Message.objects.create(
                consultation=c,
                sender=sender,
                kind=kind,
                text=d.get("text", ""),
                attachment=attachment,
            )
            ConversationReadState.objects.update_or_create(
                consultation=c, user=sender, defaults={"read_at": timezone.now()}
            )
            if attachment:
                attachment.consultation = c
                attachment.message = m
                if attachment.kind == Attachment.Kind.VOICE and d.get("voice_duration") is not None:
                    attachment.duration_sec = d["voice_duration"]
                attachment.save(update_fields=["consultation", "message", "duration_sec"])
            if sender.pk != request.user.pk:
                from core.models import AuditLog
                AuditLog.objects.create(
                    actor=request.user, action="law_office.lawyer.message.sent",
                    object_type="Message", object_id=str(m.pk),
                    metadata={"consultationId": str(c.pk), "lawyerId": str(sender.pk)},
                )
        payload = MessageSerializer(m).data
        transaction.on_commit(
            lambda: async_to_sync(get_channel_layer().group_send)(
                f"consultation_{c.id}", {"type": "message.new", "data": payload}
            ),
            robust=True,
        )
        recipient = c.lawyer if sender.pk == c.client_id else c.client
        from notifications.services import notify_user

        notify_user(
            recipient,
            "رسالة جديدة",
            "لديك رسالة جديدة في المحادثة",
            {"consultationId": str(c.pk), "messageId": str(m.pk)},
            f"message:{m.pk}:{recipient.pk}",
        )
        return Response(payload, status=201)


class MessageEndpoint(MessageCreate):
    @extend_schema(
        parameters=[
            OpenApiParameter("cursor", str, required=False),
            OpenApiParameter("page_size", int, required=False),
        ],
        responses={200: MessagePageSerializer},
    )
    def get(self, request, pk):
        c = get_object_or_404(Consultation, pk=pk)
        reader = acting_chat_user(request, c)
        authorize(reader, c)
        ConversationReadState.objects.update_or_create(
            consultation=c, user=reader, defaults={"read_at": timezone.now()}
        )
        Message.objects.filter(consultation=c).exclude(sender_id=reader.pk).filter(
            read_at__isnull=True
        ).update(delivered_at=timezone.now(), read_at=timezone.now())
        paginator = DefaultCursorPagination()
        page = paginator.paginate_queryset(
            Message.objects.filter(consultation=c)
            .select_related("sender")
            .order_by("-created_at", "-id"),
            request,
            view=self,
        )
        return paginator.get_paginated_response(MessageSerializer(page, many=True).data)


def professional_participant(user):
    if user.role != User.Role.LAWYER:
        raise PermissionDenied("التواصل المهني متاح للمحامين المستقلين فقط")
    require_verified_account(user)


def professional_pair(first, second):
    return (first, second) if str(first.pk) < str(second.pk) else (second, first)


class ProfessionalDirectory(APIView):
    def get(self, request):
        professional_participant(request.user)
        query = request.query_params.get("q", "").strip()
        specialty = request.query_params.get("specialty", "").strip()
        governorate = request.query_params.get("governorate", "").strip().casefold()
        city = request.query_params.get("city", "").strip().casefold()
        try:
            latitude = float(request.query_params.get("latitude")) if request.query_params.get("latitude") else None
            longitude = float(request.query_params.get("longitude")) if request.query_params.get("longitude") else None
        except ValueError:
            latitude = longitude = None
        users = User.objects.filter(
            role=User.Role.LAWYER,
            is_active=True,
            lawyer_profile__isnull=False,
            lawyer_profile__is_active=True,
            lawyer_profile__review_status=LawyerProfile.ReviewStatus.APPROVED,
        ).exclude(pk=request.user.pk).select_related("lawyer_profile", "identity_profile").order_by("date_joined")
        users = [user for user in users if account_is_verified(user)]
        if specialty:
            users = [user for user in users if specialty in (getattr(user.lawyer_profile, "specialties", []) or [])]
        if query:
            normalized_query = query.casefold()
            users = [
                user for user in users
                if normalized_query in (user.name or "").casefold()
                or normalized_query in (user.phone or "").casefold()
            ][:50]
        else:
            users = list(users[:50])
        results = []
        for user in users:
            location = ""
            specialties = []
            profile = getattr(user, "lawyer_profile", None)
            specialties = profile.specialties if profile else []
            identity = getattr(user, "identity_profile", None)
            raw_address = str(identity.address or "") if identity else ""
            location = "، ".join(part.strip() for part in raw_address.split("،")[:2] if part.strip())
            location_parts = [part.strip() for part in raw_address.split("،") if part.strip()]
            if governorate and not any(governorate in part.casefold() for part in location_parts[:1]):
                continue
            if city and not any(city in part.casefold() for part in location_parts[:2]):
                continue
            if latitude is not None and longitude is not None and profile.latitude is not None and profile.longitude is not None:
                distance = ((float(profile.latitude) - latitude) ** 2 + (float(profile.longitude) - longitude) ** 2) ** 0.5
                if distance > 0.5:
                    continue
            results.append({
                "id": str(user.pk),
                "name": user.name,
                "role": user.role,
                "location": location,
                "specialties": specialties,
                "verified": True,
            })
        return Response(results)


class ProfessionalConversationList(APIView):
    def get(self, request):
        professional_participant(request.user)
        conversations = ProfessionalConversation.objects.filter(
            Q(participant_a=request.user) | Q(participant_b=request.user)
        ).select_related("participant_a", "participant_b")
        return Response(ProfessionalConversationSerializer(conversations, many=True, context={"request": request}).data)

    def post(self, request):
        professional_participant(request.user)
        serializer = ProfessionalConversationCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        other = get_object_or_404(
            User.objects.filter(
                pk=serializer.validated_data["user_id"],
                role=User.Role.LAWYER,
                is_active=True,
                lawyer_profile__is_active=True,
                lawyer_profile__review_status=LawyerProfile.ReviewStatus.APPROVED,
                lawyer_profile__office__isnull=True,
            ),
        )
        professional_participant(other)
        first, second = professional_pair(request.user, other)
        conversation, _created = ProfessionalConversation.objects.get_or_create(
            participant_a=first, participant_b=second
        )
        return Response(ProfessionalConversationSerializer(conversation, context={"request": request}).data, status=201)


class ProfessionalConversationMessages(APIView):
    def get_conversation(self, request, pk):
        professional_participant(request.user)
        return get_object_or_404(
            ProfessionalConversation.objects.select_related("participant_a", "participant_b"),
            pk=pk,
        )

    def get(self, request, pk):
        conversation = self.get_conversation(request, pk)
        if request.user.pk not in (conversation.participant_a_id, conversation.participant_b_id):
            raise PermissionDenied("لا تملك صلاحية الاطلاع على هذه المحادثة")
        ProfessionalMessage.objects.filter(conversation=conversation).exclude(
            sender=request.user
        ).update(delivered_at=timezone.now(), read_at=timezone.now())
        paginator = DefaultCursorPagination()
        page = paginator.paginate_queryset(
            ProfessionalMessage.objects.filter(conversation=conversation).select_related("sender"),
            request,
            view=self,
        )
        return paginator.get_paginated_response(ProfessionalMessageSerializer(page, many=True).data)

    def post(self, request, pk):
        conversation = self.get_conversation(request, pk)
        if request.user.pk not in (conversation.participant_a_id, conversation.participant_b_id):
            raise PermissionDenied("لا تملك صلاحية إرسال رسالة هنا")
        serializer = ProfessionalMessageCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        message = ProfessionalMessage.objects.create(
            conversation=conversation, sender=request.user, text=serializer.validated_data["text"]
        )
        conversation.save(update_fields=["updated_at"])
        payload = ProfessionalMessageSerializer(message).data
        transaction.on_commit(
            lambda: async_to_sync(get_channel_layer().group_send)(
                f"professional_{conversation.id}", {"type": "professional.message.new", "data": payload}
            ),
            robust=True,
        )
        return Response(payload, status=201)
