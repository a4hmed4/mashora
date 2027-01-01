from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0012_lawoffice_license_optional")]

    operations = [
        migrations.AddField(
            model_name="lawyerservice",
            name="view_count",
            field=models.PositiveIntegerField(default=0),
        ),
    ]
