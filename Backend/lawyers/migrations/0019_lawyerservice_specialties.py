from django.contrib.postgres.fields import ArrayField
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0018_withdrawal_card_method")]

    operations = [
        migrations.AddField(
            model_name="lawyerservice",
            name="specialties",
            field=ArrayField(base_field=models.CharField(max_length=20), blank=True, default=list, size=None),
        ),
    ]
