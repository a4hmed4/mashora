from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0009_user_profile_image")]

    operations = [
        migrations.AddField(
            model_name="user",
            name="active_session_id",
            field=models.UUIDField(blank=True, db_index=True, null=True),
        ),
    ]
