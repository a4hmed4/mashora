from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0011_refresh_token_record_session_id")]
    operations = [
        migrations.AddField(model_name="user", name="needs_data_review", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="user", name="deactivated_at", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name="user", name="deleted_at", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name="user", name="deactivation_reason", field=models.CharField(blank=True, max_length=120)),
    ]
