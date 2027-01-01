from django.db import migrations


def convert_to_freelance(apps, schema_editor):
    LawyerProfile = apps.get_model("lawyers", "LawyerProfile")
    LawyerProfile.objects.filter(office__isnull=False).update(office=None)


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0019_lawyerservice_specialties")]
    operations = [migrations.RunPython(convert_to_freelance, migrations.RunPython.noop)]
