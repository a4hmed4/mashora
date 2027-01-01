import uuid

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models
from django.conf import settings
from django.utils import timezone

from core.models import EncryptedTextField


class UserManager(BaseUserManager):
    def create_user(self, phone=None, email=None, name="", role="CLIENT", **extra):
        if not phone and not email:
            raise ValueError("Phone or email is required")
        user = self.model(
            phone=phone,
            email=self.normalize_email(email) if email else None,
            name=name,
            role=role,
            **extra,
        )
        user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, phone=None, email=None, name="مدير النظام", password=None, **extra):
        user = self.create_user(
            phone=phone,
            email=email,
            name=name,
            role="ADMIN",
            is_active=True,
            is_staff=True,
            is_superuser=True,
            **extra,
        )
        if password:
            user.set_password(password)
            user.save(update_fields=["password"])
        return user


class User(AbstractBaseUser, PermissionsMixin):
    class Role(models.TextChoices):
        CLIENT = "CLIENT", "عميل"
        LAWYER = "LAWYER", "محام"
        LAW_OFFICE = "LAW_OFFICE", "مكتب محاماة"
        MANAGER = "MANAGER", "مدير"
        ADMIN = "ADMIN", "مسؤول"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    role = models.CharField(max_length=10, choices=Role.choices, default=Role.CLIENT, db_index=True)
    name = EncryptedTextField(max_length=160, blank=True)
    bio = models.TextField(blank=True, max_length=3000)
    profile_image = models.ForeignKey(
        "consultations.Attachment", null=True, blank=True, on_delete=models.SET_NULL,
        related_name="user_profile_images",
    )
    phone = models.CharField(max_length=13, unique=True, null=True, blank=True)
    email = models.EmailField(unique=True, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    needs_data_review = models.BooleanField(default=False)
    deactivated_at = models.DateTimeField(null=True, blank=True)
    deleted_at = models.DateTimeField(null=True, blank=True)
    deactivation_reason = models.CharField(max_length=120, blank=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(auto_now_add=True)
    phone_verified_at = models.DateTimeField(null=True, blank=True)
    email_verified_at = models.DateTimeField(null=True, blank=True)
    active_session_id = models.UUIDField(null=True, blank=True, db_index=True)
    objects = UserManager()
    USERNAME_FIELD = "phone"
    REQUIRED_FIELDS = []

    def __str__(self):
        return self.name or self.phone or self.email or str(self.pk)


class IdentityProfile(models.Model):
    user = models.OneToOneField(
        User, on_delete=models.CASCADE, primary_key=True, related_name="identity_profile"
    )
    national_id = EncryptedTextField()
    national_id_hash = models.CharField(max_length=64, unique=True, db_index=True)
    address = EncryptedTextField()
    id_front = models.OneToOneField(
        "consultations.Attachment",
        on_delete=models.PROTECT,
        related_name="identity_front_for",
    )
    id_back = models.OneToOneField(
        "consultations.Attachment",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="identity_back_for",
    )
    selfie_front = models.ForeignKey("consultations.Attachment", null=True, blank=True, on_delete=models.PROTECT, related_name="identity_selfie_front_for")
    selfie_left = models.ForeignKey("consultations.Attachment", null=True, blank=True, on_delete=models.PROTECT, related_name="identity_selfie_left_for")
    selfie_right = models.ForeignKey("consultations.Attachment", null=True, blank=True, on_delete=models.PROTECT, related_name="identity_selfie_right_for")
    consented_at = models.DateTimeField(default=timezone.now)
    verified_at = models.DateTimeField(null=True, blank=True)
    verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="verified_identity_profiles",
    )
    verification_issues = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Identity profile for {self.user_id}"


class RegistrationDocument(models.Model):
    class Kind(models.TextChoices):
        LAWYER_BAR_CARD = "LAWYER_BAR_CARD", "كارنيه المحاماة"
        OFFICE_LICENSE = "OFFICE_LICENSE", "ترخيص المكتب"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="registration_documents")
    kind = models.CharField(max_length=24, choices=Kind.choices)
    attachment = models.OneToOneField(
        "consultations.Attachment", on_delete=models.PROTECT, related_name="registration_document"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "kind"], name="one_registration_doc_per_kind")
        ]


class RefreshTokenRecord(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    token_hash = models.CharField(max_length=64, unique=True)
    family = models.UUIDField(db_index=True)
    session_id = models.UUIDField(null=True, blank=True, db_index=True)
    expires_at = models.DateTimeField(db_index=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Refresh token for {self.user_id}"
