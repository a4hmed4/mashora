from django.contrib import admin
from django.db import transaction
from django.utils import timezone

from core.models import AuditLog

from .models import (
    LawOffice,
    LawyerEarning,
    LawyerProfile,
    OfficeEarning,
    OfficeWithdrawalRequest,
    WithdrawalRequest,
)


@admin.register(LawyerProfile)
class LawyerProfileAdmin(admin.ModelAdmin):
    list_display = (
        "user",
        "bar_number",
        "review_status",
        "is_active",
        "office",
        "rating_avg",
        "rating_count",
        "cases_count",
    )
    list_filter = ("review_status", "is_active", "office")
    search_fields = ("user__phone", "user__email", "bar_number_hash", "user__id")
    autocomplete_fields = ("user", "bar_card_document", "office")
    readonly_fields = ("bar_number_hash", "rating_avg", "rating_count", "cases_count", "last_seen_at")
    actions = ("approve_lawyers", "reject_lawyers", "deactivate_lawyers")

    @admin.action(description="اعتماد وتفعيل المحامين المحددين")
    def approve_lawyers(self, request, queryset):
        for profile in queryset.select_related("user"):
            try:
                identity = profile.user.identity_profile
                documents_verified = bool(identity.verified_at and identity.id_back_id and identity.selfie_front_id and identity.selfie_left_id and identity.selfie_right_id)
            except Exception:
                documents_verified = False
            bar_verified = bool(profile.bar_card_document_id and profile.bar_card_document.attachment.verified_at)
            if not (documents_verified and bar_verified and profile.user.phone_verified_at):
                self.message_user(request, f"لم يتم تفعيل {profile.user}: أكمل توثيق الهوية والهاتف والكارنيه أولاً.", level="error")
                continue
            profile.review_status = LawyerProfile.ReviewStatus.APPROVED
            profile.is_active = True
            profile.save(update_fields=("review_status", "is_active"))
            AuditLog.objects.create(
                actor=request.user,
                action="lawyer.approved",
                object_type="LawyerProfile",
                object_id=str(profile.user_id),
                metadata={"source": "django_admin"},
            )

    @admin.action(description="رفض طلبات المحامين المحددين")
    def reject_lawyers(self, request, queryset):
        for profile in queryset:
            profile.review_status = LawyerProfile.ReviewStatus.REJECTED
            profile.is_active = False
            profile.save(update_fields=("review_status", "is_active"))
            AuditLog.objects.create(
                actor=request.user,
                action="lawyer.rejected",
                object_type="LawyerProfile",
                object_id=str(profile.user_id),
                metadata={"source": "django_admin"},
            )

    @admin.action(description="إيقاف المحامين المحددين")
    def deactivate_lawyers(self, request, queryset):
        for profile in queryset:
            profile.is_active = False
            profile.save(update_fields=("is_active",))
            AuditLog.objects.create(
                actor=request.user,
                action="lawyer.deactivated",
                object_type="LawyerProfile",
                object_id=str(profile.user_id),
                metadata={"source": "django_admin"},
            )


@admin.register(LawOffice)
class LawOfficeAdmin(admin.ModelAdmin):
    list_display = ("legal_name", "owner", "registration_number", "phone", "rating_avg", "is_approved", "is_active", "created_at")
    list_filter = ("is_approved", "is_active", "created_at")
    search_fields = ("legal_name", "registration_number_hash", "phone", "owner__email")
    autocomplete_fields = ("owner", "license_document")
    readonly_fields = ("registration_number_hash", "rating_avg", "created_at")
    actions = ("approve_offices", "deactivate_offices")

    @admin.action(description="اعتماد وتفعيل المكاتب المحددة")
    def approve_offices(self, request, queryset):
        for office in queryset:
            office.is_approved = True
            office.is_active = True
            office.save(update_fields=("is_approved", "is_active"))
            AuditLog.objects.create(
                actor=request.user,
                action="law_office.approved",
                object_type="LawOffice",
                object_id=str(office.owner_id),
                metadata={"source": "django_admin"},
            )

    @admin.action(description="إيقاف المكاتب والمحامين التابعين لها")
    def deactivate_offices(self, request, queryset):
        for office in queryset:
            office.is_active = False
            office.is_approved = False
            office.save(update_fields=("is_active", "is_approved"))
            LawyerProfile.objects.filter(office=office).update(
                is_active=False, review_status=LawyerProfile.ReviewStatus.PENDING
            )
            AuditLog.objects.create(
                actor=request.user,
                action="law_office.deactivated",
                object_type="LawOffice",
                object_id=str(office.owner_id),
                metadata={"source": "django_admin"},
            )


@admin.register(LawyerEarning)
class LawyerEarningAdmin(admin.ModelAdmin):
    list_display = ("lawyer", "payment", "gross_amount", "commission_amount", "office_amount", "net_amount", "status", "created_at")
    list_filter = ("status", "created_at")
    search_fields = ("lawyer__phone", "lawyer__email", "payment__provider_ref")
    readonly_fields = tuple(field.name for field in LawyerEarning._meta.fields)
    actions = ("approve_earnings",)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        if not request.user.is_superuser:
            actions.pop("approve_earnings", None)
        return actions

    @admin.action(description="اعتماد الأرباح المحددة وإتاحتها للسحب")
    def approve_earnings(self, request, queryset):
        if not request.user.is_superuser:
            self.message_user(request, "اعتماد الأرباح متاح للمدير العام فقط.", level="error")
            return
        count = 0
        with transaction.atomic():
            for earning in queryset.select_for_update():
                if earning.status != LawyerEarning.Status.PENDING:
                    continue
                earning.status = LawyerEarning.Status.AVAILABLE
                earning.approved_at = timezone.now()
                earning.approved_by = request.user
                earning.save(update_fields=("status", "approved_at", "approved_by"))
                AuditLog.objects.create(
                    actor=request.user,
                    action="lawyer.earning.approved",
                    object_type="LawyerEarning",
                    object_id=str(earning.pk),
                    metadata={"netAmount": earning.net_amount, "lawyerId": str(earning.lawyer_id)},
                )
                count += 1
        self.message_user(request, f"تم اعتماد {count} رصيدًا وإتاحته للسحب.", level="success")


@admin.register(WithdrawalRequest)
class WithdrawalRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "lawyer", "amount", "method", "status", "created_at", "reviewed_at", "paid_at")
    list_filter = ("status", "method", "created_at")
    search_fields = ("lawyer__phone", "lawyer__email", "admin_note")
    readonly_fields = tuple(
        field.name for field in WithdrawalRequest._meta.fields if field.name != "admin_note"
    )
    actions = ("approve_requests", "reject_requests", "mark_as_paid")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        if not request.user.is_superuser:
            for name in ("approve_requests", "reject_requests", "mark_as_paid"):
                actions.pop(name, None)
        return actions

    def _change_status(self, request, queryset, target, action, message):
        if not request.user.is_superuser:
            self.message_user(request, "إدارة طلبات السحب متاحة للمدير العام فقط.", level="error")
            return
        allowed = {
            WithdrawalRequest.Status.APPROVED: {WithdrawalRequest.Status.PENDING},
            WithdrawalRequest.Status.REJECTED: {WithdrawalRequest.Status.PENDING},
            WithdrawalRequest.Status.PAID: {WithdrawalRequest.Status.APPROVED},
        }
        count = 0
        with transaction.atomic():
            for item in queryset.select_for_update():
                if item.status not in allowed[target]:
                    continue
                item.status = target
                item.reviewed_by = request.user
                item.reviewed_at = timezone.now()
                if target == WithdrawalRequest.Status.PAID:
                    item.paid_at = timezone.now()
                item.save(update_fields=("status", "reviewed_by", "reviewed_at", "paid_at"))
                AuditLog.objects.create(
                    actor=request.user,
                    action=action,
                    object_type="WithdrawalRequest",
                    object_id=str(item.pk),
                    metadata={"amount": item.amount, "lawyerId": str(item.lawyer_id)},
                )
                count += 1
        self.message_user(request, f"{message}: {count}.", level="success")

    @admin.action(description="الموافقة على طلبات السحب المحددة")
    def approve_requests(self, request, queryset):
        self._change_status(request, queryset, WithdrawalRequest.Status.APPROVED, "lawyer.withdrawal.approved", "تمت الموافقة على الطلبات")

    @admin.action(description="رفض طلبات السحب المحددة")
    def reject_requests(self, request, queryset):
        self._change_status(request, queryset, WithdrawalRequest.Status.REJECTED, "lawyer.withdrawal.rejected", "تم رفض الطلبات")

    @admin.action(description="تسجيل طلبات السحب الموافق عليها كتحويلات تمت")
    def mark_as_paid(self, request, queryset):
        self._change_status(request, queryset, WithdrawalRequest.Status.PAID, "lawyer.withdrawal.paid", "تم تسجيل التحويلات")


@admin.register(OfficeEarning)
class OfficeEarningAdmin(admin.ModelAdmin):
    list_display = ("office", "payment", "gross_amount", "platform_commission", "office_amount", "status", "created_at")
    list_filter = ("status", "created_at")
    search_fields = ("office__legal_name", "office__phone", "payment__provider_ref")
    readonly_fields = tuple(field.name for field in OfficeEarning._meta.fields)
    actions = ("approve_earnings",)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        if not request.user.is_superuser:
            actions.pop("approve_earnings", None)
        return actions

    @admin.action(description="اعتماد أرباح المكاتب المحددة")
    def approve_earnings(self, request, queryset):
        if not request.user.is_superuser:
            self.message_user(request, "اعتماد أرباح المكاتب متاح للمدير العام فقط.", level="error")
            return
        count = 0
        with transaction.atomic():
            for earning in queryset.select_for_update():
                if earning.status != OfficeEarning.Status.PENDING:
                    continue
                earning.status = OfficeEarning.Status.AVAILABLE
                earning.approved_at = timezone.now()
                earning.approved_by = request.user
                earning.save(update_fields=("status", "approved_at", "approved_by"))
                AuditLog.objects.create(
                    actor=request.user,
                    action="law_office.earning.approved",
                    object_type="OfficeEarning",
                    object_id=str(earning.pk),
                    metadata={"amount": earning.office_amount, "officeId": str(earning.office_id)},
                )
                count += 1
        self.message_user(request, f"تم اعتماد {count} رصيدًا للمكاتب.", level="success")


@admin.register(OfficeWithdrawalRequest)
class OfficeWithdrawalRequestAdmin(admin.ModelAdmin):
    list_display = ("id", "office", "amount", "method", "status", "created_at", "reviewed_at", "paid_at")
    list_filter = ("status", "method", "created_at")
    search_fields = ("office__legal_name", "office__phone", "admin_note")
    readonly_fields = tuple(
        field.name for field in OfficeWithdrawalRequest._meta.fields if field.name != "admin_note"
    )
    actions = ("approve_requests", "reject_requests", "mark_as_paid")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False

    def get_actions(self, request):
        actions = super().get_actions(request)
        if not request.user.is_superuser:
            for name in ("approve_requests", "reject_requests", "mark_as_paid"):
                actions.pop(name, None)
        return actions

    def _change_status(self, request, queryset, target, action, message):
        if not request.user.is_superuser:
            self.message_user(request, "إدارة سحوبات المكاتب متاحة للمدير العام فقط.", level="error")
            return
        allowed = {
            OfficeWithdrawalRequest.Status.APPROVED: {OfficeWithdrawalRequest.Status.PENDING},
            OfficeWithdrawalRequest.Status.REJECTED: {OfficeWithdrawalRequest.Status.PENDING},
            OfficeWithdrawalRequest.Status.PAID: {OfficeWithdrawalRequest.Status.APPROVED},
        }
        count = 0
        with transaction.atomic():
            for item in queryset.select_for_update():
                if item.status not in allowed[target]:
                    continue
                item.status = target
                item.reviewed_by = request.user
                item.reviewed_at = timezone.now()
                if target == OfficeWithdrawalRequest.Status.PAID:
                    item.paid_at = timezone.now()
                item.save(update_fields=("status", "reviewed_by", "reviewed_at", "paid_at"))
                AuditLog.objects.create(
                    actor=request.user,
                    action=action,
                    object_type="OfficeWithdrawalRequest",
                    object_id=str(item.pk),
                    metadata={"amount": item.amount, "officeId": str(item.office_id)},
                )
                count += 1
        self.message_user(request, f"{message}: {count}.", level="success")

    @admin.action(description="الموافقة على طلبات سحب المكاتب")
    def approve_requests(self, request, queryset):
        self._change_status(request, queryset, OfficeWithdrawalRequest.Status.APPROVED, "law_office.withdrawal.approved", "تمت الموافقة على الطلبات")

    @admin.action(description="رفض طلبات سحب المكاتب")
    def reject_requests(self, request, queryset):
        self._change_status(request, queryset, OfficeWithdrawalRequest.Status.REJECTED, "law_office.withdrawal.rejected", "تم رفض الطلبات")

    @admin.action(description="تسجيل طلبات سحب المكاتب كمحوّلة")
    def mark_as_paid(self, request, queryset):
        self._change_status(request, queryset, OfficeWithdrawalRequest.Status.PAID, "law_office.withdrawal.paid", "تم تسجيل التحويلات")
