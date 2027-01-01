import asyncio

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.utils import timezone
from accounts.authentication import LastSeenJWTAuthentication

from consultations.models import Consultation
from chat.models import Message, ProfessionalConversation
from core.permissions import account_is_verified
from lawyers.models import LawyerProfile


@database_sync_to_async
def authenticate_access_token(token):
    authenticator = LastSeenJWTAuthentication()
    validated = authenticator.get_validated_token(token)
    return authenticator.get_user(validated)


@database_sync_to_async
def user_can_act(user):
    return account_is_verified(user)


@database_sync_to_async
def office_lawyer_for_consultation(office_owner, lawyer_id, consultation_id):
    if office_owner.role != "LAW_OFFICE" or not account_is_verified(office_owner):
        return None
    profile = LawyerProfile.objects.select_related("user").filter(
        user_id=lawyer_id, office__owner=office_owner, office__is_active=True,
        office__is_approved=True, is_active=True, review_status=LawyerProfile.ReviewStatus.APPROVED,
    ).first()
    if not profile or not Consultation.objects.filter(pk=consultation_id, lawyer_id=profile.user_id).exists():
        return None
    return profile.user if account_is_verified(profile.user) else None


@database_sync_to_async
def mark_message_receipt(message_id, consultation_id, user_id, read):
    message = Message.objects.filter(
        pk=message_id, consultation_id=consultation_id
    ).exclude(sender_id=user_id).first()
    if not message:
        return None
    now = timezone.now()
    message.delivered_at = message.delivered_at or now
    if read:
        message.read_at = now
    message.save(update_fields=("delivered_at", "read_at"))
    return {"messageId": message.pk, "delivered": True, "read": bool(message.read_at)}


class ChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.consultation_id = self.scope["url_route"]["kwargs"]["consultation_id"]
        try:
            c = await Consultation.objects.aget(pk=self.consultation_id)
        except Consultation.DoesNotExist:
            await self.close(code=4404)
            return
        self.participant_ids = [str(c.client_id), str(c.lawyer_id or "")]
        self.lawyer_id = str(c.lawyer_id or "")
        self.lawyer_hidden = c.lawyer_hidden_at is not None
        self.consultation_state = c.status
        self.authenticated = False
        await self.accept()
        try:
            await asyncio.wait_for(self.authenticate_first_frame(), timeout=5)
        except Exception:
            await self.close(code=4401)

    async def authenticate_first_frame(self):
        event = await super().receive_json()
        if event.get("type") != "auth" or not event.get("token"):
            await self.close(code=4401)
            return
        try:
            user = await authenticate_access_token(event["token"])
        except Exception:
            await self.close(code=4401)
            return
        acting_lawyer_id = event.get("actingLawyerId")
        if acting_lawyer_id:
            user = await office_lawyer_for_consultation(user, acting_lawyer_id, self.consultation_id)
            if not user:
                await self.close(code=4403)
                return
        if str(user.pk) not in self.participant_ids and user.role not in ("ADMIN", "MANAGER"):
            await self.close(code=4403)
            return
        if str(user.pk) == self.lawyer_id and self.lawyer_hidden:
            await self.close(code=4403)
            return
        if not await user_can_act(user):
            await self.close(code=4403)
            return
        if self.consultation_state not in ("ACTIVE", "COMPLETED"):
            await self.close(code=4403)
            return
        self.user = user
        self.can_send = str(user.pk) in self.participant_ids
        self.authenticated = True
        self.group_name = f"consultation_{self.consultation_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if not getattr(self, "authenticated", False):
            return
        if content.get("type") in ("message:delivered", "message:read") and self.can_send:
            receipt = await mark_message_receipt(
                content.get("messageId"),
                self.consultation_id,
                self.user.pk,
                content.get("type") == "message:read",
            )
            if receipt:
                await self.channel_layer.group_send(
                    self.group_name, {"type": "message.receipt", "data": receipt}
                )
            return
        if (
            content.get("type") == "typing"
            and self.can_send
            and self.consultation_state == "ACTIVE"
        ):
            await self.channel_layer.group_send(
                self.group_name, {"type": "typing.event", "data": {"userId": str(self.user.pk)}}
            )

    async def message_new(self, event):
        await self.send_json({"type": "message:new", "data": event["data"]})

    async def message_receipt(self, event):
        await self.send_json({"type": "message:receipt", "data": event["data"]})

    async def consultation_status(self, event):
        self.consultation_state = event["data"].get("status", self.consultation_state)
        await self.send_json({"type": "consultation:status", "data": event["data"]})

    async def consultation_hidden(self, event):
        if str(self.user.pk) == event.get("lawyer_id"):
            await self.close(code=4403)

    async def typing_event(self, event):
        await self.send_json({"type": "typing", "data": event["data"]})

    async def disconnect(self, code):
        if getattr(self, "authenticated", False):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)


class ProfessionalChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.conversation_id = self.scope["url_route"]["kwargs"]["conversation_id"]
        conversation = await ProfessionalConversation.objects.select_related(
            "participant_a", "participant_b"
        ).aget(pk=self.conversation_id)
        self.participant_ids = {str(conversation.participant_a_id), str(conversation.participant_b_id)}
        self.authenticated = False
        await self.accept()
        try:
            await asyncio.wait_for(self.authenticate_professional_frame(), timeout=5)
        except Exception:
            await self.close(code=4401)

    async def authenticate_professional_frame(self):
        event = await super().receive_json()
        if event.get("type") != "auth" or not event.get("token"):
            await self.close(code=4401)
            return
        user = await authenticate_access_token(event["token"])
        if user.role not in ("LAWYER", "LAW_OFFICE") or str(user.pk) not in self.participant_ids:
            await self.close(code=4403)
            return
        if not await user_can_act(user):
            await self.close(code=4403)
            return
        self.user = user
        self.authenticated = True
        self.group_name = f"professional_{self.conversation_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if not self.authenticated:
            return
        if content.get("type") == "typing":
            await self.channel_layer.group_send(
                self.group_name,
                {"type": "professional.typing", "data": {"userId": str(self.user.pk)}},
            )

    async def professional_message_new(self, event):
        await self.send_json({"type": "message:new", "data": event["data"]})

    async def professional_typing(self, event):
        await self.send_json({"type": "typing", "data": event["data"]})

    async def disconnect(self, code):
        if getattr(self, "authenticated", False):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)
