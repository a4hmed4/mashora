import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
import core.models


class Migration(migrations.Migration):
    dependencies = [("consultations", "0014_consultation_revision_request")]
    operations = [
        migrations.AddField(
            model_name="consultation",
            name="client_budget",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name="ConsultationOffer",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("amount", models.PositiveIntegerField()),
                ("message", core.models.EncryptedTextField(blank=True)),
                ("status", models.CharField(choices=[("PROPOSED", "مقترح"), ("ACCEPTED", "مقبول"), ("REJECTED", "مرفوض")], db_index=True, max_length=10)),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("consultation", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="offers", to="consultations.consultation")),
                ("lawyer", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="consultation_offers", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("-created_at", "-id")},
        ),
    ]
