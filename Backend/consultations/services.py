from datetime import timedelta

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.conf import settings
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from core.exceptions import Conflict
from core.models import AuditLog
from lawyers.models import LawyerProfile

from .models import Consultation


@transaction.atomic
def transition(consultation, target, actor=None, metadata=None):
    allowed = {
        "AVAILABLE": {"LOCKED", "CANCELLED"},
        "LOCKED": {"AWAITING_PAYMENT", "CANCELLED"},
        "AWAITING_PAYMENT": {"ACTIVE", "EXPIRED", "CANCELLED"},
        "ACTIVE": {"COMPLETED"},
    }
    row = Consultation.objects.select_for_update().get(pk=consultation.pk)
    if target not in allowed.get(row.status, set()):
        raise Conflict("انتقال الحالة غير مسموح")
    row.status = target
    if target == "ACTIVE":
        row.paid_at = timezone.now()
    if target == "COMPLETED":
        row.completed_at = timezone.now()
    row.save(update_fields=["status", "paid_at", "completed_at"])
    if target == "COMPLETED" and row.lawyer_id:
        from lawyers.models import LawyerProfile

        LawyerProfile.objects.filter(user_id=row.lawyer_id).update(cases_count=F("cases_count") + 1)
    AuditLog.objects.create(
        actor=actor,
        action=f"consultation.{target.lower()}",
        object_type="Consultation",
        object_id=str(row.id),
        metadata=metadata or {},
    )
    event_data = {"id": str(row.id), "publicNumber": row.public_number, "status": row.status}

    def send_status_event():
        try:
            async_to_sync(get_channel_layer().group_send)(
                f"consultation_{row.id}", {"type": "consultation.status", "data": event_data}
            )
        except Exception:
            pass

    transaction.on_commit(send_status_event, robust=True)
    if target in ("AWAITING_PAYMENT", "ACTIVE", "COMPLETED", "EXPIRED"):

        def send_transition_notice():
            from notifications.services import notify_consultation_parties, notify_user

            titles = {
                "AWAITING_PAYMENT": "أرسل المحامي عرض السعر",
                "ACTIVE": "تم تأكيد الدفع",
                "COMPLETED": "اكتملت الاستشارة",
                "EXPIRED": "انتهت مهلة الدفع",
            }
            bodies = {
                "AWAITING_PAYMENT": (
                    f"قيمة الأتعاب {row.price} جنيه. أكمل الدفع خلال المهلة المحددة."
                ),
                "ACTIVE": "يمكنك الآن متابعة المحادثة مع المحامي.",
                "COMPLETED": "أصبحت الاستشارة مكتملة ويمكنك تقييمها.",
                "EXPIRED": "انتهت مهلة سداد أتعاب الاستشارة.",
            }
            key = f"consultation.{target.lower()}:{row.pk}"
            if target == "AWAITING_PAYMENT":
                notify_user(
                    row.client,
                    titles[target],
                    bodies[target],
                    {
                        "consultationId": str(row.pk),
                        "publicNumber": row.public_number,
                        "status": row.status,
                    },
                    f"{key}:{row.client_id}",
                )
            else:
                notify_consultation_parties(row, titles[target], bodies[target], key)

        transaction.on_commit(send_transition_notice)
    return row


@transaction.atomic
def accept_consultation(consultation_id, lawyer, price):
    if not settings.MIN_CONSULTATION_PRICE <= price <= settings.MAX_CONSULTATION_PRICE:
        raise ValueError("قيمة الأتعاب يجب أن تكون بين 100 و5000 جنيه")
    row = (
        Consultation.objects.select_for_update()
        .filter(pk=consultation_id, status="AVAILABLE")
        .first()
    )
    if not row:
        raise Conflict("تم حجز الاستشارة بواسطة محامٍ آخر", code="CONSULTATION_ALREADY_TAKEN")
    if row.requested_lawyer_id and row.requested_lawyer_id != lawyer.pk:
        raise Conflict("هذه الاستشارة موجهة لمحامٍ آخر", code="CONSULTATION_TARGETED_TO_OTHER_LAWYER")
    profile = LawyerProfile.objects.select_for_update().filter(user=lawyer, is_active=True).first()
    if not profile or row.specialty not in profile.specialties:
        raise Conflict("هذه الاستشارة خارج تخصصات حسابك", code="LAWYER_SPECIALTY_MISMATCH")
    row.lawyer = lawyer
    row.price = price
    row.locked_at = timezone.now()
    row.payment_deadline = timezone.now() + timedelta(hours=settings.PAYMENT_DEADLINE_HOURS)
    row.save()
    transition(row, "LOCKED", lawyer)
    transition(row, "AWAITING_PAYMENT", lawyer)
    return Consultation.objects.get(pk=row.pk)


@transaction.atomic
def accept_office_owner_consultation(consultation_id, owner, price):
    """Allow a verified office owner to work as the named lawyer in owner mode."""
    if not settings.MIN_CONSULTATION_PRICE <= price <= settings.MAX_CONSULTATION_PRICE:
        raise ValueError("قيمة الأتعاب يجب أن تكون بين 100 و5000 جنيه")
    row = Consultation.objects.select_for_update().filter(pk=consultation_id, status="AVAILABLE").first()
    if not row:
        raise Conflict("تم حجز الاستشارة بواسطة محامٍ آخر", code="CONSULTATION_ALREADY_TAKEN")
    if row.requested_lawyer_id and row.requested_lawyer_id != owner.pk:
        raise Conflict("هذه الاستشارة موجهة لمحامٍ آخر", code="CONSULTATION_TARGETED_TO_OTHER_LAWYER")
    row.lawyer = owner
    row.price = price
    row.locked_at = timezone.now()
    row.payment_deadline = timezone.now() + timedelta(hours=settings.PAYMENT_DEADLINE_HOURS)
    row.save()
    transition(row, "LOCKED", owner)
    transition(row, "AWAITING_PAYMENT", owner)
    return Consultation.objects.get(pk=row.pk)
