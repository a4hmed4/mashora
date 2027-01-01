from rest_framework import serializers

from consultations.models import Attachment


class PresignSerializer(serializers.Serializer):
    kind = serializers.CharField(max_length=20, required=False, default="DOCUMENT")
    file_name = serializers.CharField(max_length=255)
    mime_type = serializers.CharField(max_length=120)
    size_bytes = serializers.IntegerField(min_value=1)
    purpose = serializers.ChoiceField(choices=("VERIFICATION",), required=False)

    def validate(self, d):
        if d["kind"] not in {choice for choice, _ in Attachment.Kind.choices}:
            d["kind"] = "DOCUMENT"
        allowed = {
            "DOCUMENT": True,
            "PDF": d["mime_type"] == "application/pdf",
            "IMAGE": d["mime_type"].startswith("image/"),
            "VOICE": d["mime_type"].startswith("audio/"),
        }
        limit = 5 * 1024 * 1024 if d["kind"] == "VOICE" else 100 * 1024 * 1024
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
