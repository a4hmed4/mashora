from django.db import migrations


def encrypt_existing_user_names(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    database = schema_editor.connection.alias
    for user in User.objects.using(database).only("pk", "name").iterator():
        if user.name and not user.name.startswith("enc1:"):
            user.save(using=database, update_fields=["name"])


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0003_identityprofile_consented_at"),
    ]

    operations = [
        migrations.RunPython(encrypt_existing_user_names, migrations.RunPython.noop),
    ]
