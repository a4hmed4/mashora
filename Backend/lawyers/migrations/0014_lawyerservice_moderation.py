from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0013_lawyerservice_view_count")]

    operations = [
        migrations.AddField(model_name="lawyerservice", name="moderation_status", field=models.CharField(choices=[("PENDING", "بانتظار اعتماد الإدارة"), ("APPROVED", "معتمدة"), ("REJECTED", "مرفوضة")], db_index=True, default="PENDING", max_length=10)),
        migrations.AddField(model_name="lawyerservice", name="rejection_reason", field=models.CharField(blank=True, max_length=500)),
        migrations.AddField(model_name="lawyerservice", name="moderated_at", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name="lawyerservice", name="moderated_by", field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="moderated_lawyer_services", to="accounts.user")),
    ]
