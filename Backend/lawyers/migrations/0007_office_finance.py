import core.models
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("lawyers", "0006_backfill_paid_lawyer_earnings"),
        ("payments", "0002_payment_one_pending_payment_per_consultation"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="OfficeEarning",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("gross_amount", models.PositiveIntegerField()),
                ("platform_commission", models.PositiveIntegerField()),
                ("office_amount", models.PositiveIntegerField()),
                ("status", models.CharField(choices=[("PENDING", "بانتظار اعتماد الإدارة"), ("AVAILABLE", "متاح للسحب"), ("REVERSED", "ملغي أو مسترد")], db_index=True, default="PENDING", max_length=12)),
                ("approved_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("approved_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="approved_office_earnings", to=settings.AUTH_USER_MODEL)),
                ("office", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="earnings", to="lawyers.lawoffice")),
                ("payment", models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name="office_earning", to="payments.payment")),
            ],
            options={"ordering": ("-created_at", "-id")},
        ),
        migrations.CreateModel(
            name="OfficeWithdrawalRequest",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("amount", models.PositiveIntegerField()),
                ("method", models.CharField(choices=[("BANK", "تحويل بنكي"), ("WALLET", "محفظة إلكترونية")], max_length=10)),
                ("destination", core.models.EncryptedTextField()),
                ("status", models.CharField(choices=[("PENDING", "بانتظار موافقة الإدارة"), ("APPROVED", "تمت الموافقة وبانتظار التحويل"), ("REJECTED", "مرفوض"), ("PAID", "تم التحويل")], db_index=True, default="PENDING", max_length=10)),
                ("admin_note", models.CharField(blank=True, max_length=500)),
                ("reviewed_at", models.DateTimeField(blank=True, null=True)),
                ("paid_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("office", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="withdrawals", to="lawyers.lawoffice")),
                ("reviewed_by", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="reviewed_office_withdrawals", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("-created_at", "-id")},
        ),
    ]
