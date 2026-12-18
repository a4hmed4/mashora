import asyncio

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from rest_framework_simplejwt.authentication import JWTAuthentication

from consultations.models import Consultation


@database_sync_to_async
def authenticate_access_token(token):
    authenticator = JWTAuthentication()
    validated = authenticator.get_validated_token(token)
    return authenticator.get_user(validated)


class ChatConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.consultation_id = self.scope["url_route"]["kwargs"]["consultation_id"]
        try:
            c = await Consultation.objects.aget(pk=self.consultation_id)
        except Consultation.DoesNotExist:
            await self.close(code=4404)
            return
        self.participant_ids = [str(c.client_id), str(c.lawyer_id or "")]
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
        if str(user.pk) not in self.participant_ids and user.role not in ("ADMIN", "MANAGER"):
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

    async def consultation_status(self, event):
        self.consultation_state = event["data"].get("status", self.consultation_state)
        await self.send_json({"type": "consultation:status", "data": event["data"]})

    async def typing_event(self, event):
        await self.send_json({"type": "typing", "data": event["data"]})

    async def disconnect(self, code):
        if getattr(self, "authenticated", False):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)
