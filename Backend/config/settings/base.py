import json
import os
import re
from datetime import timedelta
from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parent.parent.parent
env = environ.Env(DEBUG=(bool, False))
environ.Env.read_env(BASE_DIR / ".env", overwrite=False)
SECRET_KEY = env("SECRET_KEY", default="")
DEBUG = env.bool("DEBUG", default=False)
if os.environ.get("DJANGO_SETTINGS_MODULE", "").endswith(".prod"):
    DEBUG = False
elif os.environ.get("DJANGO_SETTINGS_MODULE", "").endswith(".dev"):
    DEBUG = True
if not SECRET_KEY or (not DEBUG and len(SECRET_KEY) < 40):
    raise RuntimeError("SECRET_KEY must be configured; production keys need 40+ characters")
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=["localhost", "127.0.0.1"])
if not DEBUG and (not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS):
    raise RuntimeError("ALLOWED_HOSTS must be explicitly configured in production")
INSTALLED_APPS = [
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",
    "rest_framework",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "channels",
    "django_filters",
    "drf_spectacular",
    "core",
    "accounts",
    "lawyers",
    "consultations",
    "chat",
    "uploads",
    "payments",
    "adminapi",
    "notifications",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.locale.LocaleMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
ROOT_URLCONF = "config.urls"
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]
ASGI_APPLICATION = "config.asgi.application"
WSGI_APPLICATION = "config.wsgi.application"
DATABASE_URL = env(
    "DATABASE_URL", default="postgresql://mashora:mashora@localhost:5432/mashora" if DEBUG else ""
)
if not DEBUG and not DATABASE_URL:
    raise RuntimeError("DATABASE_URL is required in production")
DATABASES = {"default": env.db("DATABASE_URL", default=DATABASE_URL)}
AUTH_USER_MODEL = "accounts.User"
AUTH_PASSWORD_VALIDATORS = []
LANGUAGE_CODE = "ar"
LANGUAGES = [("ar", "العربية")]
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True
STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["accounts.authentication.LastSeenJWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "EXCEPTION_HANDLER": "core.exceptions.exception_handler",
    "DEFAULT_RENDERER_CLASSES": ["core.renderers.CamelCaseJSONRenderer"],
    "DEFAULT_PARSER_CLASSES": [
        "core.parsers.CamelCaseJSONParser",
        "rest_framework.parsers.FormParser",
        "rest_framework.parsers.MultiPartParser",
    ],
    "DEFAULT_PAGINATION_CLASS": "core.pagination.DefaultCursorPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": "120/hour",
        "user": "1200/hour",
        "webhook": "600/hour",
    },
}
SPECTACULAR_SETTINGS = {
    "TITLE": "mashoraapi",
    "DESCRIPTION": "واجهة منصة المشورة القانونية",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "POSTPROCESSING_HOOKS": [
        "drf_spectacular.hooks.postprocess_schema_enums",
        "core.schema.camelize_schema",
    ],
    "ENUM_NAME_OVERRIDES": {
        "SpecialtyEnum": "consultations.models.Specialty",
        "StatusD21Enum": "consultations.models.Consultation.Status",
        "MethodEnum": "payments.models.Payment.Method",
        "PaymentStatusEnum": "payments.models.Payment.Status",
    },
}
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=30),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "UPDATE_LAST_LOGIN": False,
}
CORS_ALLOWED_ORIGINS = env.list("CORS_ORIGINS", default=[])
from corsheaders.defaults import default_headers
CORS_ALLOW_HEADERS = (*default_headers, "x-acting-lawyer-id")
REDIS_URL = env("REDIS_URL", default="redis://localhost:6379/0" if DEBUG else "")
if not DEBUG and not REDIS_URL:
    raise RuntimeError("REDIS_URL is required in production")
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {"hosts": [REDIS_URL]},
    }
}
CACHES = {
    "default": {"BACKEND": "django.core.cache.backends.redis.RedisCache", "LOCATION": REDIS_URL}
}
CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL
CELERY_BEAT_SCHEDULE = {
    "consultation-deadlines": {"task": "consultations.tasks.process_deadlines", "schedule": 60.0},
    "deactivate-inactive-accounts": {"task": "accounts.tasks.deactivate_inactive_accounts", "schedule": 86400.0},
}
PAYMENT_DEADLINE_HOURS = env.int("PAYMENT_DEADLINE_HOURS", default=24)
MIN_CONSULTATION_PRICE = env.int("MIN_CONSULTATION_PRICE", default=100)
MAX_CONSULTATION_PRICE = env.int("MAX_CONSULTATION_PRICE", default=5000)
PLATFORM_COMMISSION_PERCENT = env.int("PLATFORM_COMMISSION_PERCENT", default=20)
OFFICE_EARNING_PERCENT = env.int("OFFICE_EARNING_PERCENT", default=30)
MIN_WITHDRAWAL_AMOUNT = env.int("MIN_WITHDRAWAL_AMOUNT", default=100)
MAX_WITHDRAWAL_AMOUNT = env.int("MAX_WITHDRAWAL_AMOUNT", default=50000)
if not 0 <= PLATFORM_COMMISSION_PERCENT <= 100 or not 0 <= OFFICE_EARNING_PERCENT <= 100:
    raise RuntimeError("Commission and office earning percentages must be between 0 and 100")
if PLATFORM_COMMISSION_PERCENT + OFFICE_EARNING_PERCENT > 100:
    raise RuntimeError("Platform and office earning percentages cannot exceed 100 in total")
if MIN_WITHDRAWAL_AMOUNT < 1 or MAX_WITHDRAWAL_AMOUNT < MIN_WITHDRAWAL_AMOUNT:
    raise RuntimeError("Withdrawal limits are invalid")
OTP_PEPPER = env("OTP_PEPPER", default="")
FIELD_ENCRYPTION_KEY = env("FIELD_ENCRYPTION_KEY", default="")
FIELD_ENCRYPTION_KEY_ID = env("FIELD_ENCRYPTION_KEY_ID", default="v1")
if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", FIELD_ENCRYPTION_KEY_ID):
    raise RuntimeError("FIELD_ENCRYPTION_KEY_ID must be a short alphanumeric version label")
try:
    FIELD_ENCRYPTION_KEYS = json.loads(env("FIELD_ENCRYPTION_KEYS", default="{}"))
except json.JSONDecodeError as exc:
    raise RuntimeError("FIELD_ENCRYPTION_KEYS must be a JSON object") from exc
if not isinstance(FIELD_ENCRYPTION_KEYS, dict):
    raise RuntimeError("FIELD_ENCRYPTION_KEYS must be a JSON object")
FIELD_ENCRYPTION_KEYS.setdefault(FIELD_ENCRYPTION_KEY_ID, FIELD_ENCRYPTION_KEY)
if not DEBUG and (
    len(OTP_PEPPER) < 32
    or any(
        not isinstance(value, str) or len(value.encode()) != 32
        for value in FIELD_ENCRYPTION_KEYS.values()
    )
):
    raise RuntimeError(
        "OTP_PEPPER and a 32-character FIELD_ENCRYPTION_KEY are required in production"
    )
if not DEBUG and env("PAYMENT_PROVIDER", default="paymob") != "paymob":
    raise RuntimeError("Mock payment provider is only allowed in development")
STORAGES = {
    "default": {"BACKEND": "storages.backends.s3boto3.S3Boto3Storage"},
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}
AWS_ACCESS_KEY_ID = env("S3_ACCESS_KEY", default="mashora-local" if DEBUG else "")
AWS_SECRET_ACCESS_KEY = env(
    "S3_SECRET_KEY", default="mashora-local-secret-0123456789" if DEBUG else ""
)
AWS_STORAGE_BUCKET_NAME = env("S3_BUCKET", default="mashora-private")
AWS_S3_ENDPOINT_URL = env("S3_ENDPOINT_URL", default="http://localhost:9000" if DEBUG else "")
AWS_S3_PUBLIC_ENDPOINT_URL = env("S3_PUBLIC_ENDPOINT_URL", default=AWS_S3_ENDPOINT_URL)
AWS_S3_REGION_NAME = env("S3_REGION", default="us-east-1")
AWS_DEFAULT_ACL = None
AWS_QUERYSTRING_AUTH = True
AWS_S3_FILE_OVERWRITE = False
AWS_S3_ADDRESSING_STYLE = "path"
AWS_S3_SIGNATURE_VERSION = "s3v4"
PAYMOB_HMAC_SECRET = env("PAYMOB_HMAC_SECRET", default="")
PAYMOB_API_KEY = env("PAYMOB_API_KEY", default="")
PAYMOB_PUBLIC_KEY = env("PAYMOB_PUBLIC_KEY", default="")
PAYMOB_CARD_INTEGRATION_ID = env("PAYMOB_CARD_INTEGRATION_ID", default="")
PAYMOB_WALLET_INTEGRATION_ID = env("PAYMOB_WALLET_INTEGRATION_ID", default="")
PAYMOB_FAWRY_INTEGRATION_ID = env("PAYMOB_FAWRY_INTEGRATION_ID", default="")
PAYMOB_CARD_IFRAME_ID = env("PAYMOB_CARD_IFRAME_ID", default="")
PAYMOB_API_BASE_URL = env("PAYMOB_API_BASE_URL", default="https://accept.paymob.com/api")
PAYMENT_PROVIDER = env("PAYMENT_PROVIDER", default="mock" if DEBUG else "paymob")
EXPO_ACCESS_TOKEN = env("EXPO_ACCESS_TOKEN", default="")
OTP_PROVIDER = env("OTP_PROVIDER", default="console" if DEBUG else "multi")
SMS_PROVIDER_URL = env("SMS_PROVIDER_URL", default="")
SMS_PROVIDER_TOKEN = env("SMS_PROVIDER_TOKEN", default="")
EMAIL_HOST = env("EMAIL_HOST", default="")
EMAIL_PORT = env.int("EMAIL_PORT", default=587)
EMAIL_HOST_USER = env("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=True)
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="no-reply@mashora.example")
GOOGLE_OAUTH_CLIENT_ID = env("GOOGLE_OAUTH_CLIENT_ID", default="")
SENTRY_DSN = env("SENTRY_DSN", default="")
if not DEBUG and (OTP_PROVIDER == "console" or OTP_PROVIDER not in {"email", "sms", "multi"}):
    raise RuntimeError("Production requires OTP_PROVIDER=email, sms, or multi")
if (
    not DEBUG
    and OTP_PROVIDER in {"sms", "multi"}
    and (not SMS_PROVIDER_URL or not SMS_PROVIDER_TOKEN)
):
    raise RuntimeError("SMS provider URL and token are required for phone OTP")
if not DEBUG and OTP_PROVIDER in {"email", "multi"} and not EMAIL_HOST:
    raise RuntimeError("EMAIL_HOST is required for email OTP")
if not DEBUG and (not AWS_ACCESS_KEY_ID or not AWS_SECRET_ACCESS_KEY or not AWS_S3_ENDPOINT_URL):
    raise RuntimeError("S3 credentials and endpoint are required in production")
if not DEBUG and not AWS_S3_PUBLIC_ENDPOINT_URL.startswith("https://"):
    raise RuntimeError("S3_PUBLIC_ENDPOINT_URL must use HTTPS in production")
if not DEBUG and PAYMENT_PROVIDER == "paymob":
    if not all(
        (
            PAYMOB_API_KEY,
            PAYMOB_HMAC_SECRET,
            PAYMOB_CARD_INTEGRATION_ID,
            PAYMOB_CARD_IFRAME_ID,
            PAYMOB_WALLET_INTEGRATION_ID,
            PAYMOB_FAWRY_INTEGRATION_ID,
        )
    ):
        raise RuntimeError(
            "All Paymob API, HMAC, and integration settings are required in production"
        )
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "filters": {"scrub_sensitive": {"()": "core.logging.ScrubSensitiveLogFilter"}},
    "formatters": {"json": {"()": "core.logging.JSONFormatter"}},
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "filters": ["scrub_sensitive"],
            "formatter": "json",
        }
    },
    "root": {"handlers": ["console"], "level": "INFO"},
}
if SENTRY_DSN:
    import sentry_sdk
    from sentry_sdk.integrations.celery import CeleryIntegration
    from sentry_sdk.integrations.django import DjangoIntegration

    sentry_sdk.init(
        dsn=SENTRY_DSN,
        integrations=[DjangoIntegration(), CeleryIntegration()],
        send_default_pii=False,
    )
