from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from consultations.models import Attachment, Consultation
from core.pagination import DefaultCursorPagination

from .models import Message
from .serializers import MessagePageSerializer, MessageSerializer, SendMessageSerializer


def authorize(user, c):
    if user.pk not in (c.client_id, c.lawyer_id):
        raise PermissionDenied("لا تملك صلاحية الاطلاع على المحادثة")
    if c.status not in ("ACTIVE", "COMPLETED"):
        raise PermissionDenied("المحادثة متاحة بعد تأكيد الدفع فقط")


class MessageList(ListAPIView):
    serializer_class = MessageSerializer

    def get_queryset(self):
        c = get_object_or_404(Consultation, pk=self.kwargs["pk"])
        authorize(self.request.user, c)
        return (
            Message.objects.filter(consultation=c)
            .select_related("sender")
            .order_by("-created_at", "-id")
        )


class MessageCreate(APIView):
    @extend_schema(request=SendMessageSerializer, responses={201: MessageSerializer})
    def post(self, request, pk):
        s = SendMessageSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        with transaction.atomic():
            c = get_object_or_404(Consultation.objects.select_for_update(), pk=pk)
            authorize(request.user, c)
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
                kind = {"VOICE": "VOICE", "PDF": "FILE", "IMAGE": "FILE"}[attachment.kind]
            m = Message.objects.create(
                consultation=c,
                sender=request.user,
                kind=kind,
                text=d.get("text", ""),
                attachment=attachment,
            )
            if attachment:
                attachment.consultation = c
                attachment.message = m
                attachment.save(update_fields=["consultation", "message"])
        payload = MessageSerializer(m).data
        transaction.on_commit(
            lambda: async_to_sync(get_channel_layer().group_send)(
                f"consultation_{c.id}", {"type": "message.new", "data": payload}
            ),
            robust=True,
        )
        recipient = c.lawyer if request.user.pk == c.client_id else c.client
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
        authorize(request.user, c)
        paginator = DefaultCursorPagination()
        page = paginator.paginate_queryset(
            Message.objects.filter(consultation=c)
            .select_related("sender")
            .order_by("-created_at", "-id"),
            request,
            view=self,
        )
        return paginator.get_paginated_response(MessageSerializer(page, many=True).data)
