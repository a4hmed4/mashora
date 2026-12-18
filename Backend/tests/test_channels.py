import pytest
from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator
from django.contrib.auth import get_user_model

from config.asgi import application
from consultations.models import Consultation


@pytest.mark.django_db(transaction=True)
def test_chat_socket_requires_auth_frame():
    client = get_user_model().objects.create_user(phone="01055556666")
    consultation = Consultation.objects.create(
        client=client, specialty="CIVIL", title="طلب", description="نص", status="ACTIVE"
    )

    async def exercise():
        communicator = WebsocketCommunicator(application, f"/ws/chat/{consultation.pk}/")
        connected, _ = await communicator.connect()
        assert connected
        await communicator.send_json_to({"type": "typing"})
        close_event = await communicator.receive_output(timeout=1)
        assert close_event["type"] == "websocket.close" and close_event["code"] == 4401
        await communicator.wait()

    async_to_sync(exercise)()
