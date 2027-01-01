import os

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.dev")
from django.core.asgi import get_asgi_application  # noqa: E402

django_asgi_app = get_asgi_application()
from channels.auth import AuthMiddlewareStack  # noqa: E402
from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from django.urls import path  # noqa: E402

from chat.consumers import ChatConsumer, ProfessionalChatConsumer  # noqa: E402
from consultations.negotiation_consumer import NegotiationConsumer  # noqa: E402

application = ProtocolTypeRouter(
    {
        "http": django_asgi_app,
        "websocket": AuthMiddlewareStack(
            URLRouter([
                path("ws/chat/<uuid:consultation_id>/", ChatConsumer.as_asgi()),
                path("ws/professional-chat/<uuid:conversation_id>/", ProfessionalChatConsumer.as_asgi()),
                path("ws/consultation-negotiation/<uuid:consultation_id>/", NegotiationConsumer.as_asgi()),
            ])
        ),
    }
)
