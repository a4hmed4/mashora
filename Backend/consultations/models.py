import uuid

from django.conf import settings
from django.db import models

from core.models import EncryptedTextField


class Specialty(models.TextChoices):
    CRIMINAL = "CRIMINAL", "جنائي"
    CIVIL = "CIVIL", "مدني"
    FAMILY = "FAMILY", "أسرة"
    COMMERCIAL = "COMMERCIAL", "تجاري"
    REAL_ESTATE = "REAL_ESTATE", "عقاري"
    LABOR = "LABOR", "عمالي"


class Consultation(models.Model):
    class Status(models.TextChoices):
        AVAILABLE = "AVAILABLE", "متاحة"
        LOCKED = "LOCKED", "محجوزة"
        AWAITING_PAYMENT = "AWAITING_PAYMENT", "بانتظار الدفع"
        ACTIVE = "ACTIVE", "نشطة"
        COMPLETED = "COMPLETED", "مكتملة"
        EXPIRED = "EXPIRED", "منتهية"
        CANCELLED = "CANCELLED", "ملغاة"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    public_number = models.PositiveIntegerField(unique=True, editable=False, null=True)
    client = models.ForeignKey(
        settings.AUTH_USER_MODEL, related_name="client_consultations", on_delete=models.PROTECT
    )
    lawyer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="lawyer_consultations",
        on_delete=models.PROTECT,
    )
    requested_lawyer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        related_name="requested_consultations",
        on_delete=models.SET_NULL,
    )
    lawyer_service = models.ForeignKey(
        "lawyers.LawyerService",
        null=True,
        blank=True,
        related_name="consultations",
        on_delete=models.SET_NULL,
    )
    specialty = models.CharField(max_length=20, choices=Specialty.choices, db_index=True)
    title = models.CharField(max_length=200)
    description = EncryptedTextField()
    status = models.CharField(
        max_length=20, choices=Status.choices, default=Status.AVAILABLE, db_index=True
    )
    price = models.PositiveIntegerField(null=True, blank=True)
    client_budget = models.PositiveIntegerField(null=True, blank=True)
    currency = models.CharField(max_length=3, default="EGP")
    payment_deadline = models.DateTimeField(null=True, blank=True)
    locked_at = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancellation_reason = models.CharField(max_length=500, blank=True)
    revision_requested = models.BooleanField(default=False)
    revision_reason = models.CharField(max_length=500, blank=True)
    lawyer_hidden_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["status", "specialty", "created_at"])]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(price__isnull=True) | models.Q(price__gte=100, price__lte=5000),
                name="consultation_price_range",
            )
        ]

    def __str__(self):
        return f"#{self.public_number or '…'} {self.title}"

    def save(self, *args, **kwargs):
        if self.public_number is None:
            from django.db import connection

            if connection.vendor == "postgresql":
                with connection.cursor() as cursor:
                    cursor.execute("SELECT nextval('consultation_public_number_seq')")
                    self.public_number = cursor.fetchone()[0]
            else:
                raise RuntimeError(
                    "PostgreSQL is required for consultation numbering and ArrayField support"
                )
        super().save(*args, **kwargs)


class ConsultationOffer(models.Model):
    class Status(models.TextChoices):
        PROPOSED = "PROPOSED", "مقترح"
        ACCEPTED = "ACCEPTED", "مقبول"
        REJECTED = "REJECTED", "مرفوض"

    consultation = models.ForeignKey(Consultation, on_delete=models.CASCADE, related_name="offers")
    lawyer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="consultation_offers")
    amount = models.PositiveIntegerField()
    message = EncryptedTextField(blank=True)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PROPOSED, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ("-created_at", "-id")

class Attachment(models.Model):
    class Kind(models.TextChoices):
        DOCUMENT = "DOCUMENT", "ملف"
        PDF = "PDF", "PDF"
        IMAGE = "IMAGE", "صورة"
        VOICE = "VOICE", "صوت"

    consultation = models.ForeignKey(
        Consultation, null=True, on_delete=models.CASCADE, related_name="attachments"
    )
    message = models.ForeignKey(
        "chat.Message", null=True, blank=True, on_delete=models.SET_NULL, related_name="attachments"
    )
    uploader = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    kind = models.CharField(max_length=10, choices=Kind.choices)
    file_name = models.CharField(max_length=255)
    size_bytes = models.PositiveIntegerField()
    mime_type = models.CharField(max_length=120)
    storage_key = models.CharField(max_length=500, unique=True)
    duration_sec = models.PositiveIntegerField(null=True, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.file_name


class Rating(models.Model):
    consultation = models.OneToOneField(
        Consultation, on_delete=models.CASCADE, related_name="rating"
    )
    lawyer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="consultation_ratings",
    )
    office = models.ForeignKey(
        "lawyers.LawOffice",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="consultation_ratings",
    )
    stars = models.PositiveSmallIntegerField()
    comment = models.CharField(max_length=1000, blank=True)
    office_stars = models.PositiveSmallIntegerField(null=True, blank=True)
    office_comment = models.CharField(max_length=1000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=models.Q(stars__gte=1, stars__lte=5), name="rating_stars_1_5"
            ),
            models.CheckConstraint(
                condition=models.Q(office_stars__isnull=True)
                | models.Q(office_stars__gte=1, office_stars__lte=5),
                name="rating_office_stars_1_5",
            ),
        ]

    def __str__(self):
        return f"Rating {self.stars}/5 for {self.consultation_id}"
