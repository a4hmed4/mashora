from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ("lawyers", "0008_lawyerearning_office_amount"),
        ("consultations", "0004_consultation_lawyer_hidden_at"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="LawyerService",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("specialty", models.CharField(max_length=20)),
                ("title", models.CharField(max_length=120)),
                ("details", models.TextField(max_length=2500)),
                ("background_color", models.CharField(choices=[("#173B63", "كحلي"), ("#315B75", "أزرق"), ("#355D52", "أخضر"), ("#77583A", "بني"), ("#625276", "بنفسجي"), ("#46536B", "رمادي مزرق")], default="#173B63", max_length=7)),
                ("is_active", models.BooleanField(db_index=True, default=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("lawyer", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="legal_services", to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("-created_at", "-id")},
        ),
    ]
