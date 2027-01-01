import asyncio

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer

from accounts.authentication import LastSeenJWTAuthentication
from accounts.models import User
from core.permissions import account_is_verified
from lawyers.models import LawyerProfile
from .models import Consultation


@database_sync_to_async
def authenticate(token):
    authenticator = LastSeenJWTAuthentication()
    validated = authenticator.get_validated_token(token)
    return authenticator.get_user(validated)


@database_sync_to_async
def can_join(user, consultation_id):
    consultation = Consultation.objects.select_related("client").get(pk=consultation_id)
    if not account_is_verified(user):
        return False
    if user.pk == consultation.client_id:
        return True
    if user.role != User.Role.LAWYER:
        return False
    profile = LawyerProfile.objects.filter(user=user, is_active=True, review_status=LawyerProfile.ReviewStatus.APPROVED).first()
    return bool(profile and consultation.status == Consultation.Status.AVAILABLE and consultation.specialty in profile.specialties)


class NegotiationConsumer(AsyncJsonWebsocketConsumer):
    async def connect(self):
        self.consultation_id = self.scope["url_route"]["kwargs"]["consultation_id"]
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
        user = await authenticate(event["token"])
        if not await can_join(user, self.consultation_id):
            await self.close(code=4403)
            return
        self.user = user
        self.authenticated = True
        self.group_name = f"consultation_negotiation_{self.consultation_id}"
        await self.channel_layer.group_add(self.group_name, self.channel_name)

    async def negotiation_event(self, event):
        await self.send_json({"type": "negotiation:event", "data": event["data"]})

    async def disconnect(self, code):
        if getattr(self, "authenticated", False):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)
