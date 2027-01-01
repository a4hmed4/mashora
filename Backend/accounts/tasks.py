from datetime import timedelta

from celery import shared_task
from django.utils import timezone

from .models import User


@shared_task
def deactivate_inactive_accounts():
    cutoff = timezone.now() - timedelta(days=90)
    users = User.objects.filter(is_active=True, deleted_at__isnull=True, last_login__isnull=False, last_login__lt=cutoff).exclude(role__in=(User.Role.ADMIN, User.Role.MANAGER))
    updated = users.update(is_active=False, needs_data_review=True, deactivated_at=timezone.now(), deactivation_reason="INACTIVE_FOR_90_DAYS", active_session_id=None)
    return updated
