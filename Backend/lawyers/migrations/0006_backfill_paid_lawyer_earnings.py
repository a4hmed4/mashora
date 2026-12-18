from django.conf import settings
from django.db import migrations


def backfill_paid_earnings(apps, schema_editor):
    Payment = apps.get_model("payments", "Payment")
    LawyerEarning = apps.get_model("lawyers", "LawyerEarning")
    database = schema_editor.connection.alias
    commission_percent = settings.PLATFORM_COMMISSION_PERCENT
    for payment in Payment.objects.using(database).filter(status="PAID").select_related(
        "consultation"
    ).iterator():
        lawyer_id = payment.consultation.lawyer_id
        if not lawyer_id:
            continue
        commission = payment.amount * commission_percent // 100
        LawyerEarning.objects.using(database).get_or_create(
            payment_id=payment.pk,
            defaults={
                "lawyer_id": lawyer_id,
                "gross_amount": payment.amount,
                "commission_amount": commission,
                "net_amount": payment.amount - commission,
                "status": "PENDING",
            },
        )


class Migration(migrations.Migration):
    dependencies = [
        ("lawyers", "0005_lawyerprofile_last_seen_at_and_more"),
    ]

    operations = [
        migrations.RunPython(backfill_paid_earnings, migrations.RunPython.noop),
    ]
