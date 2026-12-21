from django.conf import settings
from django.db import transaction

from core.models import AuditLog

from .models import LawyerEarning, LawyerProfile, OfficeEarning


@transaction.atomic
def create_lawyer_earning(payment):
    """Record the configured platform, office, and lawyer shares exactly once."""
    from consultations.models import Consultation

    consultation = Consultation.objects.select_for_update().get(pk=payment.consultation_id)
    if not consultation.lawyer_id:
        return None
    commission = payment.amount * settings.PLATFORM_COMMISSION_PERCENT // 100
    office_id = LawyerProfile.objects.filter(user_id=consultation.lawyer_id).values_list(
        "office_id", flat=True
    ).first()
    office_share = (
        payment.amount * settings.OFFICE_EARNING_PERCENT // 100 if office_id else 0
    )
    lawyer_share = payment.amount - commission - office_share
    earning, created = LawyerEarning.objects.get_or_create(
        payment=payment,
        defaults={
            "lawyer_id": consultation.lawyer_id,
            "gross_amount": payment.amount,
            "commission_amount": commission,
            "office_amount": office_share,
            "net_amount": lawyer_share,
        },
    )
    if office_id:
        OfficeEarning.objects.get_or_create(
            payment=payment,
            defaults={
                "office_id": office_id,
                "gross_amount": payment.amount,
                "platform_commission": commission,
                "office_amount": office_share,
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
                "officeShareAmount": office_share,
                "netAmount": earning.net_amount,
            },
        )
    return earning
