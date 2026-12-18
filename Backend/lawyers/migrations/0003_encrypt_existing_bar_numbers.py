import hashlib
import hmac

from django.conf import settings
from django.db import migrations


def encrypt_existing_bar_numbers(apps, schema_editor):
    LawyerProfile = apps.get_model("lawyers", "LawyerProfile")
    database = schema_editor.connection.alias
    secret = settings.SECRET_KEY.encode()
    for profile in LawyerProfile.objects.using(database).only(
        "user_id", "bar_number", "bar_number_hash"
    ).iterator():
        updates = []
        if profile.bar_number:
            if not profile.bar_number.startswith("enc1:"):
                updates.append("bar_number")
            if not profile.bar_number_hash:
                profile.bar_number_hash = hmac.new(
                    secret, profile.bar_number.strip().casefold().encode(), hashlib.sha256
                ).hexdigest()
                updates.append("bar_number_hash")
        if updates:
            profile.save(using=database, update_fields=updates)


class Migration(migrations.Migration):
    dependencies = [
        ("lawyers", "0002_lawyerprofile_bar_card_document_and_more"),
    ]

    operations = [
        migrations.RunPython(encrypt_existing_bar_numbers, migrations.RunPython.noop),
    ]
