import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0011_lawyerprofile_practice_address")]
    operations = [migrations.AlterField(model_name="lawoffice", name="license_document", field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, to="accounts.registrationdocument"))]
