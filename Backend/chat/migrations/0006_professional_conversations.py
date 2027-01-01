import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import core.models


class Migration(migrations.Migration):
    dependencies = [
        ("chat", "0005_message_delivery_receipts"),
    ]

    operations = [
        migrations.CreateModel(
            name="ProfessionalConversation",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("participant_a", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="professional_conversations_a", to=settings.AUTH_USER_MODEL)),
                ("participant_b", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="professional_conversations_b", to=settings.AUTH_USER_MODEL)),
            ],
            options={
                "ordering": ("-updated_at",),
                "constraints": [models.UniqueConstraint(fields=("participant_a", "participant_b"), name="one_professional_conversation_per_pair")],
            },
        ),
        migrations.CreateModel(
            name="ProfessionalMessage",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("text", core.models.EncryptedTextField()),
                ("delivered_at", models.DateTimeField(blank=True, null=True)),
                ("read_at", models.DateTimeField(blank=True, null=True)),
                ("created_at", models.DateTimeField(auto_now_add=True, db_index=True)),
                ("conversation", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="messages", to="chat.professionalconversation")),
                ("sender", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, to=settings.AUTH_USER_MODEL)),
            ],
            options={"ordering": ("created_at", "id")},
        ),
    ]
