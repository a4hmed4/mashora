from .base import *  # noqa: F403

DEBUG = True
# Development server is bound to 0.0.0.0 so phones on the LAN can reach it.
# Accept the current LAN address automatically; no IP change is needed when
# the router assigns a different address. Production keeps explicit hosts.
ALLOWED_HOSTS = ["*"]
CORS_ALLOW_ALL_ORIGINS = True
