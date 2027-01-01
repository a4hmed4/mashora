from django.conf import settings
from django.db import models

from core.models import EncryptedTextField


class PlatformWithdrawal(models.Model):
    class Method(models.TextChoices):
        BANK = "BANK", "تحويل بنكي"
        WALLET = "WALLET", "محفظة إلكترونية"
        CARD = "CARD", "فيزا"

    class Status(models.TextChoices):
        PENDING = "PENDING", "بانتظار التحويل"
        PAID = "PAID", "تم التحويل"
        REJECTED = "REJECTED", "مرفوض"

    amount = models.PositiveIntegerField()
    method = models.CharField(max_length=10, choices=Method.choices)
    destination = EncryptedTextField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING, db_index=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="platform_withdrawals_created")
    paid_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="platform_withdrawals_paid")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    admin_note = models.CharField(max_length=500, blank=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = [models.CheckConstraint(condition=models.Q(amount__gt=0), name="platform_withdrawal_positive_amount")]

    def __str__(self):
        return f"Platform withdrawal {self.amount} ({self.status})"
