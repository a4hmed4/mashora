from django.db import migrations
from django.db.models import Avg


def backfill_rating_counts_and_offices(apps, schema_editor):
    LawyerProfile = apps.get_model("lawyers", "LawyerProfile")
    LawOffice = apps.get_model("lawyers", "LawOffice")
    Rating = apps.get_model("consultations", "Rating")
    database = schema_editor.connection.alias

    for profile in LawyerProfile.objects.using(database).only("user_id").iterator():
        count = Rating.objects.using(database).filter(lawyer_id=profile.user_id).count()
        LawyerProfile.objects.using(database).filter(user_id=profile.user_id).update(
            rating_count=count
        )

    for office in LawOffice.objects.using(database).only("owner_id").iterator():
        average = LawyerProfile.objects.using(database).filter(
            office_id=office.owner_id, rating_count__gt=0
        ).aggregate(value=Avg("rating_avg"))["value"] or 0
        LawOffice.objects.using(database).filter(owner_id=office.owner_id).update(
            rating_avg=average
        )


class Migration(migrations.Migration):
    dependencies = [
        ("consultations", "0002_rating_lawyer_rating_office_rating_office_comment_and_more"),
        ("lawyers", "0005_lawyerprofile_last_seen_at_and_more"),
    ]

    operations = [
        migrations.RunPython(backfill_rating_counts_and_offices, migrations.RunPython.noop),
    ]
