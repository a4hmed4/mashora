from django.conf import settings
from django.db import models

from core.models import EncryptedTextField


class Message(models.Model):
    class Kind(models.TextChoices):
        TEXT = "TEXT", "نص"
        VOICE = "VOICE", "صوت"
        FILE = "FILE", "ملف"

    consultation = models.ForeignKey(
        "consultations.Consultation", on_delete=models.CASCADE, related_name="messages"
    )
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.TEXT)
    text = EncryptedTextField(blank=True)
    attachment = models.ForeignKey(
        "consultations.Attachment",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="attached_to_messages",
        related_query_name="attached_to_message",
    )
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    def __str__(self):
        return f"Message in consultation {self.consultation_id}"


class ConversationReadState(models.Model):
    consultation = models.ForeignKey(
        "consultations.Consultation", on_delete=models.CASCADE, related_name="read_states"
    )
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    read_at = models.DateTimeField(db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("consultation", "user"), name="one_conversation_read_state_per_user")
        ]
