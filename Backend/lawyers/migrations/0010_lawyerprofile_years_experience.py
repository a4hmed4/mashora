from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0009_lawyerservice")]
    operations = [migrations.AddField(model_name="lawyerprofile", name="years_experience", field=models.PositiveSmallIntegerField(default=0))]
