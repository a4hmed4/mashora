from django.db import migrations, models
import django.db.models.deletion
from django.conf import settings
import core.models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0016_lawyerprofile_bar_registration_date")]
    operations = [
        migrations.CreateModel(
            name="PayoutProfile",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("method", models.CharField(choices=[("WALLET", "محفظة إلكترونية"), ("BANK", "حساب بنكي"), ("CARD", "فيزا")], max_length=10)),
                ("account_name", core.models.EncryptedTextField()),
                ("account_number", core.models.EncryptedTextField()),
                ("bank_name", core.models.EncryptedTextField(blank=True, default="")),
                ("iban", core.models.EncryptedTextField(blank=True, default="")),
                ("card_number", core.models.EncryptedTextField(blank=True, default="")),
                ("card_expiry", core.models.EncryptedTextField(blank=True, default="")),
                ("confirmed_by_user", models.BooleanField(default=False)),
                ("confirmed_at", models.DateTimeField(blank=True, null=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("user", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, related_name="payout_profile", to=settings.AUTH_USER_MODEL)),
            ],
        ),
    ]
