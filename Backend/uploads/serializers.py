from rest_framework import serializers

from consultations.models import Attachment


class PresignSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=Attachment.Kind.choices)
    file_name = serializers.CharField(max_length=255)
    mime_type = serializers.CharField(max_length=120)
    size_bytes = serializers.IntegerField(min_value=1)

    def validate(self, d):
        allowed = {
            "PDF": d["mime_type"] == "application/pdf",
            "IMAGE": d["mime_type"].startswith("image/"),
            "VOICE": d["mime_type"] in {"audio/mp4", "audio/aac", "audio/webm", "audio/x-m4a"},
        }
        limit = 5 * 1024 * 1024 if d["kind"] == "VOICE" else 10 * 1024 * 1024
        if not allowed[d["kind"]] or d["size_bytes"] > limit:
            raise serializers.ValidationError("نوع الملف أو حجمه غير مسموح")
        return d


class PresignResponseSerializer(serializers.Serializer):
    attachmentId = serializers.IntegerField()
    uploadUrl = serializers.URLField()
    expiresIn = serializers.IntegerField()


class ConfirmUploadResponseSerializer(serializers.Serializer):
    verified = serializers.BooleanField()
    attachmentId = serializers.IntegerField()


class DownloadResponseSerializer(serializers.Serializer):
    downloadUrl = serializers.URLField()
    expiresIn = serializers.IntegerField()
