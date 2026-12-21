from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("consultations", "0003_backfill_lawyer_rating_counts"),
    ]

    operations = [
        migrations.AddField(
            model_name="consultation",
            name="lawyer_hidden_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
