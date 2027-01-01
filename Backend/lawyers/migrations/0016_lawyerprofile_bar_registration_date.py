from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0015_lawyerserviceview")]
    operations = [migrations.AddField(model_name="lawyerprofile", name="bar_registration_date", field=models.DateField(blank=True, null=True))]
