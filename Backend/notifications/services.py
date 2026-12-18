from django.db import transaction

from .models import DeviceToken, Notification


def notify_user(user, title, body, data, dedupe_key=None):
    if not user:
        return None
    notification, created = (
        Notification.objects.get_or_create(
            dedupe_key=dedupe_key,
            defaults={"user": user, "title": title, "body": body, "data": data},
        )
        if dedupe_key
        else (Notification.objects.create(user=user, title=title, body=body, data=data), True)
    )
    if created:
        from .tasks import send_expo_push

        tokens = list(DeviceToken.objects.filter(user=user).values_list("token", flat=True))
        if tokens:
            transaction.on_commit(
                lambda: send_expo_push.delay(tokens, title, body, data), robust=True
            )
    return notification


def notify_consultation_parties(consultation, title, body, event_key):
    data = {
        "consultationId": str(consultation.pk),
        "publicNumber": consultation.public_number,
        "status": consultation.status,
    }
    for user in (consultation.client, consultation.lawyer):
        if user:
            notify_user(user, title, body, data, f"{event_key}:{user.pk}")
