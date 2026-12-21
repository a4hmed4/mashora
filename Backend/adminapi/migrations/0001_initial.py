import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
import core.models


class Migration(migrations.Migration):
    initial = True

    dependencies = [migrations.swappable_dependency(settings.AUTH_USER_MODEL)]

    operations = [
        migrations.CreateModel(
            name="PlatformWithdrawal",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("amount", models.PositiveIntegerField()),
                ("method", models.CharField(choices=[("BANK", "تحويل بنكي"), ("WALLET", "محفظة إلكترونية")], max_length=10)),
                ("destination", core.models.EncryptedTextField()),
                ("status", models.CharField(choices=[("PENDING", "بانتظار التحويل"), ("PAID", "تم التحويل"), ("REJECTED", "مرفوض")], db_index=True, default="PENDING", max_length=10)),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("paid_at", models.DateTimeField(blank=True, null=True)),
                ("admin_note", models.CharField(blank=True, max_length=500)),
                ("created_by", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="platform_withdrawals_created", to=settings.AUTH_USER_MODEL)),
                ("paid_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="platform_withdrawals_paid", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("-created_at", "-id")},
        ),
        migrations.AddConstraint(
            model_name="platformwithdrawal",
            constraint=models.CheckConstraint(condition=models.Q(("amount__gt", 0)), name="platform_withdrawal_positive_amount"),
        ),
    ]
