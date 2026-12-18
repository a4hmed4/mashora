from celery import shared_task
from django.db import transaction

from core.models import AuditLog
from notifications.services import notify_user

from .models import Payment
from .providers import PaymentProviderError, provider


@shared_task(
    autoretry_for=(PaymentProviderError, OSError),
    retry_backoff=True,
    retry_jitter=True,
    max_retries=8,
)
def refund_late_payment(payment_id):
    with transaction.atomic():
        payment = (
            Payment.objects.select_for_update()
            .select_related("consultation__client")
            .get(pk=payment_id)
        )
        if payment.status != "PAID":
            return
        provider().refund(payment)
        payment.status = "REFUNDED"
        payment.save(update_fields=["status"])
        AuditLog.objects.create(
            actor=None,
            action="payment.late_refund",
            object_type="Payment",
            object_id=str(payment.pk),
        )
        transaction.on_commit(
            lambda: notify_user(
                payment.consultation.client,
                "تم رد مبلغ الدفع",
                "تم رد المبلغ لأن مهلة سداد الاستشارة انتهت.",
                {"consultationId": str(payment.consultation_id), "paymentId": str(payment.pk)},
                f"payment.late_refund:{payment.pk}",
            ),
            robust=True,
        )
