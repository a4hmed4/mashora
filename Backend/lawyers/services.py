from django.conf import settings
from django.db import transaction

from core.models import AuditLog

from .models import LawyerEarning


@transaction.atomic
def create_lawyer_earning(payment):
    """Split each successfully collected consultation payment once: 20% platform, 80% lawyer."""
    from consultations.models import Consultation

    consultation = Consultation.objects.select_for_update().get(pk=payment.consultation_id)
    if not consultation.lawyer_id:
        return None
    commission = payment.amount * settings.PLATFORM_COMMISSION_PERCENT // 100
    earning, created = LawyerEarning.objects.get_or_create(
        payment=payment,
        defaults={
            "lawyer_id": consultation.lawyer_id,
            "gross_amount": payment.amount,
            "commission_amount": commission,
            "net_amount": payment.amount - commission,
        },
    )
    if created:
        AuditLog.objects.create(
            action="lawyer.earning.created",
            object_type="LawyerEarning",
            object_id=str(earning.pk),
            metadata={
                "paymentId": str(payment.pk),
                "grossAmount": earning.gross_amount,
                "commissionAmount": earning.commission_amount,
                "netAmount": earning.net_amount,
            },
        )
    return earning
