import hashlib
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from django.conf import settings
from django.db import models


def _encryption_key(key_id):
    configured = settings.FIELD_ENCRYPTION_KEYS.get(key_id, "").encode()
    if len(configured) == 32:
        return configured
    if settings.DEBUG and key_id == settings.FIELD_ENCRYPTION_KEY_ID:
        return hashlib.sha256(settings.SECRET_KEY.encode()).digest()
    raise ValueError("Encrypted field key is unavailable")


class EncryptedTextField(models.TextField):
    """AES-GCM encoded as key-id:nonce:ciphertext; configure a 32-byte key."""

    prefix = "enc1:"

    def get_prep_value(self, value):
        value = super().get_prep_value(value)
        if value is None:
            return value
        key = _encryption_key(settings.FIELD_ENCRYPTION_KEY_ID)
        nonce = os.urandom(12)
        encrypted = AESGCM(key).encrypt(nonce, value.encode(), None)
        import base64

        return (
            self.prefix
            + settings.FIELD_ENCRYPTION_KEY_ID
            + ":"
            + base64.urlsafe_b64encode(nonce + encrypted).decode()
        )

    def from_db_value(self, value, expression, connection):
        if not value or not value.startswith(self.prefix):
            return value
        import base64

        _, key_id, blob = value.split(":", 2)
        key = _encryption_key(key_id)
        raw = base64.urlsafe_b64decode(blob.encode())
        return AESGCM(key).decrypt(raw[:12], raw[12:], None).decode()


class AuditLog(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    action = models.CharField(max_length=80)
    object_type = models.CharField(max_length=80)
    object_id = models.CharField(max_length=80)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    def __str__(self):
        return f"{self.action}: {self.object_type} {self.object_id}"
