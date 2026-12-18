from django.conf import settings
from django.contrib import admin, messages
from django.db import transaction
from django.utils import timezone

from consultations.models import Consultation
from consultations.services import transition
from core.models import AuditLog

from .models import Payment


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "consultation",
        "amount",
        "currency",
        "method",
        "provider",
        "provider_ref",
        "status",
        "is_manual_override",
        "created_at",
    )
    list_filter = ("status", "method", "provider", "currency", "created_at")
    search_fields = (
        "provider_ref",
        "provider_order_id",
        "provider_transaction_id",
        "consultation__public_number",
    )
    autocomplete_fields = ("consultation",)
    readonly_fields = tuple(field.name for field in Payment._meta.fields)
    date_hierarchy = "created_at"
    list_select_related = ("consultation",)
    actions = ("mark_selected_paid", "mark_selected_unpaid")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        if not self._manual_override_enabled(request):
            actions.pop("mark_selected_paid", None)
            actions.pop("mark_selected_unpaid", None)
        return actions

    @staticmethod
    def _manual_override_enabled(request):
        return settings.DEBUG and settings.PAYMENT_PROVIDER == "mock" and request.user.is_superuser

    @admin.display(boolean=True, description="تغيير يدوي للتطوير")
    def is_manual_override(self, payment):
        return bool(payment.raw_payload.get("adminManualOverride"))

    @admin.action(description="تأكيد الدفع يدويًا (تطوير فقط): تفعيل المحادثة")
    def mark_selected_paid(self, request, queryset):
        if not self._manual_override_enabled(request):
            self.message_user(request, "تأكيد الدفع اليدوي متاح للمسؤول في بيئة التطوير فقط.", messages.ERROR)
            return

        updated = 0
        skipped = 0
        for payment_id in queryset.values_list("pk", flat=True):
            with transaction.atomic():
                payment = Payment.objects.select_for_update().get(pk=payment_id)
                consultation = Consultation.objects.select_for_update().get(
                    pk=payment.consultation_id
                )
                deadline_passed = (
                    consultation.payment_deadline
                    and consultation.payment_deadline <= timezone.now()
                )
                if (
                    payment.status not in (Payment.Status.PENDING, Payment.Status.FAILED)
                    or consultation.status != Consultation.Status.AWAITING_PAYMENT
                    or deadline_passed
                ):
                    skipped += 1
                    continue

                payment.status = Payment.Status.PAID
                payment.raw_payload = {
                    **payment.raw_payload,
                    "adminManualOverride": True,
                    "adminActorId": str(request.user.pk),
                    "adminMarkedAt": timezone.now().isoformat(),
                }
                payment.save(update_fields=("status", "raw_payload"))
                transition(
                    consultation,
                    Consultation.Status.ACTIVE,
                    actor=request.user,
                    metadata={"paymentId": str(payment.pk), "source": "django_admin_manual"},
                )
                AuditLog.objects.create(
                    actor=request.user,
                    action="payment.admin_marked_paid",
                    object_type="Payment",
                    object_id=str(payment.pk),
                    metadata={"consultationId": str(consultation.pk)},
                )
                updated += 1

        self.message_user(
            request,
            f"تم تأكيد {updated} عملية دفع يدويًا وتفعيل استشاراتها. تم تخطي {skipped} لعدم توافق حالتها أو انتهاء المهلة.",
            messages.SUCCESS if updated else messages.WARNING,
        )

    @admin.action(description="تسجيل الدفع كغير مدفوع (فشل مؤقت قابل لإعادة المحاولة)")
    def mark_selected_unpaid(self, request, queryset):
        if not self._manual_override_enabled(request):
            self.message_user(request, "تغيير الدفع اليدوي متاح للمسؤول في بيئة التطوير فقط.", messages.ERROR)
            return

        updated = 0
        skipped = 0
        for payment_id in queryset.values_list("pk", flat=True):
            with transaction.atomic():
                payment = Payment.objects.select_for_update().get(pk=payment_id)
                consultation = Consultation.objects.select_for_update().get(
                    pk=payment.consultation_id
                )
                if (
                    payment.status not in (Payment.Status.PENDING, Payment.Status.FAILED)
                    or consultation.status != Consultation.Status.AWAITING_PAYMENT
                ):
                    skipped += 1
                    continue

                payment.status = Payment.Status.FAILED
                payment.raw_payload = {
                    **payment.raw_payload,
                    "adminManualOverride": True,
                    "adminActorId": str(request.user.pk),
                    "adminMarkedAt": timezone.now().isoformat(),
                    "adminMarkedUnpaid": True,
                }
                payment.save(update_fields=("status", "raw_payload"))
                AuditLog.objects.create(
                    actor=request.user,
                    action="payment.admin_marked_unpaid",
                    object_type="Payment",
                    object_id=str(payment.pk),
                    metadata={"consultationId": str(consultation.pk)},
                )
                updated += 1

        self.message_user(
            request,
            f"تم تسجيل {updated} عملية كغير مدفوعة. تم تخطي {skipped} لعدم توافق حالتها.",
            messages.SUCCESS if updated else messages.WARNING,
        )
