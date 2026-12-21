import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("consultations", "0004_consultation_lawyer_hidden_at"),
        ("lawyers", "0009_lawyerservice"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AddField(
            model_name="consultation",
            name="requested_lawyer",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="requested_consultations", to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name="consultation",
            name="lawyer_service",
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="consultations", to="lawyers.lawyerservice"),
        ),
    ]
