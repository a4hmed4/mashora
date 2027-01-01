from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("lawyers", "0017_payoutprofile")]

    operations = [
        migrations.AlterField(
            model_name="withdrawalrequest",
            name="method",
            field=models.CharField(choices=[("BANK", "تحويل بنكي"), ("WALLET", "محفظة إلكترونية"), ("CARD", "فيزا")], max_length=10),
        ),
        migrations.AlterField(
            model_name="officewithdrawalrequest",
            name="method",
            field=models.CharField(choices=[("BANK", "تحويل بنكي"), ("WALLET", "محفظة إلكترونية"), ("CARD", "فيزا")], max_length=10),
        ),
    ]
