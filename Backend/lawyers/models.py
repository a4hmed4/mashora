from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.db import models

from core.models import EncryptedTextField


class LawyerService(models.Model):
    class ModerationStatus(models.TextChoices):
        PENDING = "PENDING", "بانتظار اعتماد الإدارة"
        APPROVED = "APPROVED", "معتمدة"
        REJECTED = "REJECTED", "مرفوضة"
    BACKGROUNDS = (
        ("#173B63", "كحلي"),
        ("#315B75", "أزرق"),
        ("#355D52", "أخضر"),
        ("#77583A", "بني"),
        ("#625276", "بنفسجي"),
        ("#46536B", "رمادي مزرق"),
    )

    lawyer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="legal_services"
    )
    specialty = models.CharField(max_length=20)
    specialties = ArrayField(models.CharField(max_length=20), default=list, blank=True)
    title = models.CharField(max_length=120)
    details = models.TextField(max_length=2500)
    background_color = models.CharField(max_length=7, choices=BACKGROUNDS, default="#173B63")
    is_active = models.BooleanField(default=True, db_index=True)
    view_count = models.PositiveIntegerField(default=0)
    moderation_status = models.CharField(max_length=10, choices=ModerationStatus.choices, default=ModerationStatus.PENDING, db_index=True)
    rejection_reason = models.CharField(max_length=500, blank=True)
    moderated_at = models.DateTimeField(null=True, blank=True)
    moderated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="moderated_lawyer_services")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("-created_at", "-id")

    def __str__(self):
        return f"{self.title} — {self.lawyer_id}"


class LawyerServiceView(models.Model):
    service = models.ForeignKey(LawyerService, on_delete=models.CASCADE, related_name="account_views")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="viewed_lawyer_services")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=("service", "user"), name="one_service_view_per_account")]


class PayoutProfile(models.Model):
    class Method(models.TextChoices):
        WALLET = "WALLET", "محفظة إلكترونية"
        BANK = "BANK", "حساب بنكي"
        CARD = "CARD", "فيزا"

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="payout_profile")
    method = models.CharField(max_length=10, choices=Method.choices)
    account_name = EncryptedTextField()
    account_number = EncryptedTextField()
    bank_name = EncryptedTextField(blank=True, default="")
    iban = EncryptedTextField(blank=True, default="")
    card_number = EncryptedTextField(blank=True, default="")
    card_expiry = EncryptedTextField(blank=True, default="")
    confirmed_by_user = models.BooleanField(default=False)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)


class LawyerProfile(models.Model):
    class ReviewStatus(models.TextChoices):
        PENDING = "PENDING", "قيد المراجعة"
        APPROVED = "APPROVED", "مقبول"
        REJECTED = "REJECTED", "مرفوض"

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        primary_key=True,
        on_delete=models.CASCADE,
        related_name="lawyer_profile",
    )
    specialties = ArrayField(models.CharField(max_length=20), default=list)
    bar_number = EncryptedTextField()
    bar_registration_date = models.DateField(null=True, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    bar_number_hash = models.CharField(max_length=64, unique=True, null=True, blank=True)
    bar_card_document = models.ForeignKey(
        "accounts.RegistrationDocument", null=True, blank=True, on_delete=models.PROTECT
    )
    profile_image = models.ForeignKey(
        "consultations.Attachment",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="lawyer_profile_images",
    )
    office = models.ForeignKey(
        "lawyers.LawOffice", null=True, blank=True, on_delete=models.PROTECT, related_name="lawyers"
    )
    review_status = models.CharField(
        max_length=12, choices=ReviewStatus.choices, default=ReviewStatus.PENDING, db_index=True
    )
    credential_title = models.CharField(max_length=120, blank=True)
    practice_address = EncryptedTextField(blank=True, default="")
    bio = models.TextField(blank=True)
    services = models.JSONField(default=list, blank=True)
    rating_avg = models.DecimalField(max_digits=3, decimal_places=2, default=0)
    rating_count = models.PositiveIntegerField(default=0)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    cases_count = models.PositiveIntegerField(default=0)
    years_experience = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=False, db_index=True)

    def __str__(self):
        return f"Lawyer profile for {self.user}"


class LawyerCalendarEvent(models.Model):
    lawyer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="calendar_events",
    )
    title = models.CharField(max_length=200)
    description = EncryptedTextField(blank=True, default="")
    start_at = models.DateTimeField()
    end_at = models.DateTimeField(null=True, blank=True)
    all_day = models.BooleanField(default=False)
    reminder_minutes = models.PositiveIntegerField(default=1440)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ("start_at", "id")
        indexes = [models.Index(fields=("lawyer", "start_at"))]

    def __str__(self):
        return f"{self.title} — {self.lawyer_id}"


class LawOffice(models.Model):
    owner = models.OneToOneField(
        settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.CASCADE, related_name="law_office"
    )
    legal_name = models.CharField(max_length=200)
    registration_number = EncryptedTextField()
    registration_number_hash = models.CharField(max_length=64, unique=True, db_index=True)
    address = EncryptedTextField()
    phone = models.CharField(max_length=13)
    license_document = models.ForeignKey(
        "accounts.RegistrationDocument", null=True, blank=True, on_delete=models.PROTECT
    )
    is_approved = models.BooleanField(default=False, db_index=True)
    is_active = models.BooleanField(default=False, db_index=True)
    rating_avg = models.DecimalField(max_digits=3, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)


class LawyerEarning(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "بانتظار اعتماد الإدارة"
        AVAILABLE = "AVAILABLE", "متاح للسحب"
        REVERSED = "REVERSED", "ملغي أو مسترد"

    lawyer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="lawyer_earnings"
    )
    payment = models.OneToOneField(
        "payments.Payment", on_delete=models.PROTECT, related_name="lawyer_earning"
    )
    gross_amount = models.PositiveIntegerField()
    commission_amount = models.PositiveIntegerField()
    office_amount = models.PositiveIntegerField(default=0)
    net_amount = models.PositiveIntegerField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING, db_index=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="approved_lawyer_earnings",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-id")

    def __str__(self):
        return f"Earning {self.net_amount} for {self.lawyer_id} ({self.status})"


class WithdrawalRequest(models.Model):
    class Method(models.TextChoices):
        BANK = "BANK", "تحويل بنكي"
        WALLET = "WALLET", "محفظة إلكترونية"
        CARD = "CARD", "فيزا"

    class Status(models.TextChoices):
        PENDING = "PENDING", "بانتظار موافقة الإدارة"
        APPROVED = "APPROVED", "تمت الموافقة وبانتظار التحويل"
        REJECTED = "REJECTED", "مرفوض"
        PAID = "PAID", "تم التحويل"

    lawyer = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="withdrawal_requests"
    )
    amount = models.PositiveIntegerField()
    method = models.CharField(max_length=10, choices=Method.choices)
    destination = EncryptedTextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    admin_note = models.CharField(max_length=500, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_withdrawal_requests",
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-id")

    def __str__(self):
        return f"Withdrawal {self.amount} for {self.lawyer_id} ({self.status})"


class OfficeEarning(models.Model):
    class Status(models.TextChoices):
        PENDING = "PENDING", "بانتظار اعتماد الإدارة"
        AVAILABLE = "AVAILABLE", "متاح للسحب"
        REVERSED = "REVERSED", "ملغي أو مسترد"

    office = models.ForeignKey(LawOffice, on_delete=models.PROTECT, related_name="earnings")
    payment = models.OneToOneField(
        "payments.Payment", on_delete=models.PROTECT, related_name="office_earning"
    )
    gross_amount = models.PositiveIntegerField()
    platform_commission = models.PositiveIntegerField()
    office_amount = models.PositiveIntegerField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING, db_index=True)
    approved_at = models.DateTimeField(null=True, blank=True)
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="approved_office_earnings",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-id")

    def __str__(self):
        return f"Office earning {self.office_amount} for {self.office_id} ({self.status})"


class OfficeWithdrawalRequest(models.Model):
    class Method(models.TextChoices):
        BANK = "BANK", "تحويل بنكي"
        WALLET = "WALLET", "محفظة إلكترونية"
        CARD = "CARD", "فيزا"

    class Status(models.TextChoices):
        PENDING = "PENDING", "بانتظار موافقة الإدارة"
        APPROVED = "APPROVED", "تمت الموافقة وبانتظار التحويل"
        REJECTED = "REJECTED", "مرفوض"
        PAID = "PAID", "تم التحويل"

    office = models.ForeignKey(LawOffice, on_delete=models.PROTECT, related_name="withdrawals")
    amount = models.PositiveIntegerField()
    method = models.CharField(max_length=10, choices=Method.choices)
    destination = EncryptedTextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    admin_note = models.CharField(max_length=500, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_office_withdrawals",
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-id")

    def __str__(self):
        return f"Office withdrawal {self.amount} for {self.office_id} ({self.status})"
