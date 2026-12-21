from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("lawyers", "0007_office_finance"),
    ]

    operations = [
        migrations.AddField(
            model_name="lawyerearning",
            name="office_amount",
            field=models.PositiveIntegerField(default=0),
        ),
    ]
