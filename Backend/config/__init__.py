import os

try:
    from .celery import app as celery_app
except ModuleNotFoundError as exc:
    if exc.name != "celery" or not os.environ.get("DJANGO_SETTINGS_MODULE", "").endswith(".dev"):
        raise
    # The API can run locally without the background worker. Celery is still
    # required in production and by the worker/beat processes.
    celery_app = None

__all__ = ("celery_app",)
