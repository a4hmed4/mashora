from celery import shared_task
from django.core.cache import cache
from django.utils import timezone

from .models import Consultation
from .services import transition


@shared_task
def process_deadlines():
    now = timezone.now()
    cache.set("mashora:ops:celery-beat-last-run", now.timestamp(), timeout=180)
    from notifications.services import notify_consultation_parties

    for c in (
        Consultation.objects.filter(
            status="AWAITING_PAYMENT",
            payment_deadline__gt=now,
            payment_deadline__lte=now + timezone.timedelta(hours=2),
        )
        .select_related("client", "lawyer")
        .iterator()
    ):
        notify_consultation_parties(
            c,
            "تبقى ساعتان على انتهاء المهلة",
            "يرجى إتمام الدفع قبل انتهاء مهلة الاستشارة.",
            f"consultation.expiry_warning:{c.pk}",
        )
    for c in Consultation.objects.filter(
        status="AWAITING_PAYMENT", payment_deadline__lt=now
    ).iterator():
        try:
            transition(c, "EXPIRED")
        except Exception:
            continue
    # Warning delivery is intentionally routed through the notification task.
    return Consultation.objects.filter(
        status="AWAITING_PAYMENT", payment_deadline__range=(now, now + timezone.timedelta(hours=2))
    ).count()
