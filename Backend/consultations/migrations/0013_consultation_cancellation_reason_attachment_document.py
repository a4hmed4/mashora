from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("consultations", "0005_consultation_lawyer_service_target")]
    operations = [
        migrations.AddField(
            model_name="consultation",
            name="cancellation_reason",
            field=models.CharField(blank=True, max_length=500),
        ),
        migrations.AlterField(
            model_name="attachment",
            name="kind",
            field=models.CharField(choices=[("DOCUMENT", "ملف"), ("PDF", "PDF"), ("IMAGE", "صورة"), ("VOICE", "صوت")], max_length=10),
        ),
    ]
