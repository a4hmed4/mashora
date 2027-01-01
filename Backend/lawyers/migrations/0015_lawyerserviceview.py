from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0014_lawyerservice_moderation"), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.CreateModel(
            name="LawyerServiceView",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("service", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="account_views", to="lawyers.lawyerservice")),
                ("user", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="viewed_lawyer_services", to=settings.AUTH_USER_MODEL)),
            ],
        ),
        migrations.AddConstraint(
            model_name="lawyerserviceview",
            constraint=models.UniqueConstraint(fields=("service", "user"), name="one_service_view_per_account"),
        ),
    ]
