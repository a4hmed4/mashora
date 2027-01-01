from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("payments", "0002_payment_one_pending_payment_per_consultation"), ("consultations", "0014_consultation_revision_request")]
    operations = [
        migrations.AddField(model_name="payment", name="client_payment_details", field=models.CharField(blank=True, max_length=1000)),
        migrations.AddField(model_name="payment", name="client_confirmed_amount", field=models.BooleanField(default=False)),
        migrations.AddField(model_name="payment", name="proof_submitted_at", field=models.DateTimeField(blank=True, null=True)),
        migrations.AddField(model_name="payment", name="proof_attachment", field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="payment_proofs", to="consultations.attachment")),
    ]
