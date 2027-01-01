from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("adminapi", "0001_initial")]

    operations = [
        migrations.AlterField(
            model_name="platformwithdrawal",
            name="method",
            field=models.CharField(choices=[("BANK", "تحويل بنكي"), ("WALLET", "محفظة إلكترونية"), ("CARD", "فيزا")], max_length=10),
        ),
    ]
