import core.models
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0010_lawyerprofile_years_experience")]
    operations = [migrations.AddField(model_name="lawyerprofile", name="practice_address", field=core.models.EncryptedTextField(blank=True, default=""))]
