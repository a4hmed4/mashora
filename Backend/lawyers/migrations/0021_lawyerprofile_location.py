from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0020_convert_all_lawyers_to_freelance")]
    operations = [
        migrations.AddField(model_name="lawyerprofile", name="latitude", field=models.DecimalField(blank=True, decimal_places=6, max_digits=9, null=True)),
        migrations.AddField(model_name="lawyerprofile", name="longitude", field=models.DecimalField(blank=True, decimal_places=6, max_digits=9, null=True)),
    ]
