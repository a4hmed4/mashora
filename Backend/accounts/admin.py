from django import forms
from django.contrib import admin
from django.contrib.auth import get_user_model
from django.contrib.auth.admin import GroupAdmin
from django.contrib.auth.models import Group
from django.core.exceptions import ValidationError
from django.utils import timezone

from .models import IdentityProfile, RefreshTokenRecord, RegistrationDocument

User = get_user_model()


class UserAddForm(forms.ModelForm):
    password1 = forms.CharField(label="كلمة المرور", widget=forms.PasswordInput)
    password2 = forms.CharField(label="تأكيد كلمة المرور", widget=forms.PasswordInput)

    class Meta:
        model = User
        fields = (
            "phone",
            "email",
            "name",
            "role",
            "is_active",
            "is_staff",
            "is_superuser",
        )

    def clean(self):
        values = super().clean()
        if not values.get("phone") and not values.get("email"):
            raise ValidationError("يجب إدخال رقم هاتف أو بريد إلكتروني.")
        if values.get("password1") != values.get("password2"):
            self.add_error("password2", "كلمتا المرور غير متطابقتين.")
        return values

    def save(self, commit=True):
        user = super().save(commit=False)
        user.set_password(self.cleaned_data["password1"])
        if commit:
            user.save()
            self.save_m2m()
        return user


class UserChangeForm(forms.ModelForm):
    class Meta:
        model = User
        fields = (
            "phone",
            "email",
            "name",
            "role",
            "is_active",
            "is_staff",
            "is_superuser",
            "groups",
            "user_permissions",
        )


class IdentityProfileInline(admin.StackedInline):
    model = IdentityProfile
    fk_name = "user"
    extra = 0
    can_delete = False
    autocomplete_fields = ("id_front", "id_back")


class RegistrationDocumentInline(admin.TabularInline):
    model = RegistrationDocument
    extra = 0
    autocomplete_fields = ("attachment",)


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    add_form = UserAddForm
    form = UserChangeForm
    list_display = ("name", "phone", "email", "role", "is_active", "is_staff", "date_joined")
    list_filter = ("role", "is_active", "is_staff", "is_superuser")
    search_fields = ("phone", "email", "id")
    ordering = ("-date_joined",)
    readonly_fields = ("last_login", "date_joined")
    inlines = (IdentityProfileInline, RegistrationDocumentInline)
    filter_horizontal = ("groups", "user_permissions")

    fieldsets = (
        ("بيانات الحساب", {"fields": ("phone", "email", "name", "role")}),
        ("الصلاحيات والحالة", {"fields": ("is_active", "is_staff", "is_superuser", "groups", "user_permissions")}),
        ("التواريخ", {"fields": ("last_login", "date_joined")}),
    )
    add_fieldsets = (
        (
            "إنشاء حساب",
            {
                "classes": ("wide",),
                "fields": (
                    "phone",
                    "email",
                    "name",
                    "role",
                    "password1",
                    "password2",
                    "is_active",
                    "is_staff",
                    "is_superuser",
                ),
            },
        ),
    )

    def get_fieldsets(self, request, obj=None):
        return self.fieldsets if obj else self.add_fieldsets


@admin.register(IdentityProfile)
class IdentityProfileAdmin(admin.ModelAdmin):
    list_display = ("user", "national_id", "address", "verified_at", "verified_by", "id_front", "id_back", "selfie_front", "selfie_left", "selfie_right", "consented_at")
    search_fields = ("user__phone", "user__email", "national_id_hash", "user__id")
    readonly_fields = ("updated_at", "verified_at", "verified_by")
    autocomplete_fields = ("user", "id_front", "id_back", "selfie_front", "selfie_left", "selfie_right")
    actions = ("verify_identities",)

    def get_actions(self, request):
        actions = super().get_actions(request)
        if not request.user.is_superuser:
            actions.pop("verify_identities", None)
        return actions

    @admin.action(description="اعتماد التحقق من الهويات الشخصية المحددة")
    def verify_identities(self, request, queryset):
        count = 0
        for identity in queryset.select_related("user", "id_front", "id_back", "selfie_front", "selfie_left", "selfie_right"):
            attachments = (identity.id_front, identity.id_back, identity.selfie_front, identity.selfie_left, identity.selfie_right)
            if not identity.user.phone_verified_at or any(not item or not item.verified_at for item in attachments):
                continue
            identity.verified_at = timezone.now()
            identity.verified_by = request.user
            identity.save(update_fields=("verified_at", "verified_by", "updated_at"))
            count += 1
        self.message_user(request, f"تم اعتماد {count} هوية.", level="success")


@admin.register(RegistrationDocument)
class RegistrationDocumentAdmin(admin.ModelAdmin):
    list_display = ("user", "kind", "attachment", "created_at")
    list_filter = ("kind", "created_at")
    search_fields = ("user__phone", "user__email", "attachment__file_name")
    readonly_fields = ("created_at",)
    autocomplete_fields = ("user", "attachment")


@admin.register(RefreshTokenRecord)
class RefreshTokenRecordAdmin(admin.ModelAdmin):
    list_display = ("user", "family", "expires_at", "revoked_at", "created_at")
    list_filter = ("revoked_at", "expires_at", "created_at")
    search_fields = ("user__phone", "user__email", "family", "token_hash")
    readonly_fields = ("user", "token_hash", "family", "expires_at", "revoked_at", "created_at")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.unregister(Group)
admin.site.register(Group, GroupAdmin)
