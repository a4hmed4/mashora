from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("accounts", "0010_user_active_session_id")]

    operations = [
        migrations.AddField(
            model_name="refreshtokenrecord",
            name="session_id",
            field=models.UUIDField(blank=True, db_index=True, null=True),
        ),
    ]
