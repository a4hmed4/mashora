import django.db.models.deletion
from django.db import migrations, models


def deactivate_unverified_lawyers(apps, schema_editor):
    LawyerProfile = apps.get_model("lawyers", "LawyerProfile")
    LawyerProfile.objects.filter(is_active=True).exclude(
        user__identity_profile__verified_at__isnull=False,
        user__identity_profile__id_back__isnull=False,
        user__identity_profile__selfie_front__isnull=False,
        user__identity_profile__selfie_left__isnull=False,
        user__identity_profile__selfie_right__isnull=False,
        bar_card_document__attachment__verified_at__isnull=False,
        user__phone_verified_at__isnull=False,
    ).update(is_active=False)


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0005_identityprofile_verified_at_and_more"),
        ("consultations", "0005_consultation_lawyer_service_target"),
        ("lawyers", "0010_lawyerprofile_years_experience"),
    ]

    operations = [
        migrations.AddField(model_name="identityprofile", name="selfie_front", field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="identity_selfie_front_for", to="consultations.attachment")),
        migrations.AddField(model_name="identityprofile", name="selfie_left", field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="identity_selfie_left_for", to="consultations.attachment")),
        migrations.AddField(model_name="identityprofile", name="selfie_right", field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.PROTECT, related_name="identity_selfie_right_for", to="consultations.attachment")),
        migrations.RunPython(deactivate_unverified_lawyers, migrations.RunPython.noop),
    ]
