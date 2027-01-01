from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("consultations", "0013_consultation_cancellation_reason_attachment_document")]
    operations = [
        migrations.AddField(model_name="consultation", name="revision_requested", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="consultation", name="revision_reason", field=models.CharField(blank=True, max_length=500)),
    ]
