from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0006_identityprofile_selfies")]
    operations = [migrations.AddField(model_name="identityprofile", name="verification_issues", field=models.JSONField(blank=True, default=dict))]
