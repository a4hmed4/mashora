from django.db import migrations, models
import django.db.models.deletion
import core.models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0021_lawyerprofile_location")]

    operations = [
        migrations.CreateModel(
            name="LawyerCalendarEvent",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("title", models.CharField(max_length=200)),
                ("description", core.models.EncryptedTextField(blank=True, default="")),
                ("start_at", models.DateTimeField()),
                ("end_at", models.DateTimeField(blank=True, null=True)),
                ("all_day", models.BooleanField(default=False)),
                ("reminder_minutes", models.PositiveIntegerField(default=1440)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("lawyer", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="calendar_events", to="accounts.user")),
            ],
            options={
                "ordering": ("start_at", "id"),
                "indexes": [models.Index(fields=["lawyer", "start_at"], name="lawyers_lawyer_lawyer__c4d4a1_idx")],
            },
        ),
    ]
