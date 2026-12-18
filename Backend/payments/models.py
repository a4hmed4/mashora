from django.db import models
from django.db.models import Q


class Payment(models.Model):
    class Method(models.TextChoices):
        CARD = "CARD", "بطاقة"
        WALLET = "WALLET", "محفظة"
        FAWRY = "FAWRY", "فوري"

    class Status(models.TextChoices):
        PENDING = "PENDING", "قيد الانتظار"
        PAID = "PAID", "مدفوع"
        FAILED = "FAILED", "فشل"
        REFUNDED = "REFUNDED", "مسترد"

    consultation = models.ForeignKey(
        "consultations.Consultation", on_delete=models.PROTECT, related_name="payments"
    )
    amount = models.PositiveIntegerField()
    currency = models.CharField(max_length=3, default="EGP")
    method = models.CharField(max_length=10, choices=Method.choices)
    provider = models.CharField(max_length=40)
    provider_ref = models.CharField(max_length=160, unique=True)
    provider_order_id = models.CharField(max_length=80, null=True, blank=True, unique=True)
    provider_transaction_id = models.CharField(max_length=80, null=True, blank=True, unique=True)
    status = models.CharField(
        max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True
    )
    raw_payload = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["consultation"],
                condition=Q(status="PENDING"),
                name="one_pending_payment_per_consultation",
            )
        ]

    def __str__(self):
        return f"{self.provider} payment {self.provider_ref} ({self.status})"
