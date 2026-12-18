from django.conf import settings
from django.db import models


class Notification(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notifications"
    )
    title = models.CharField(max_length=200)
    body = models.CharField(max_length=500)
    data = models.JSONField(default=dict)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    dedupe_key = models.CharField(max_length=180, null=True, blank=True, unique=True)

    def __str__(self):
        return self.title


class DeviceToken(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="devices"
    )
    token = models.CharField(max_length=500, unique=True)
    platform = models.CharField(max_length=20, default="EXPO")
    created_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.platform} device for {self.user_id}"
