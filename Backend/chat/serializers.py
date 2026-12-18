from rest_framework import serializers

from .models import Message


class MessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.CharField(source="sender.name", read_only=True)

    class Meta:
        model = Message
        fields = [
            "id",
            "consultation",
            "sender",
            "sender_name",
            "kind",
            "text",
            "attachment",
            "created_at",
        ]

    def to_representation(self, obj):
        d = super().to_representation(obj)
        d.pop("consultation", None)
        d.pop("sender", None)
        return d


class MessagePageSerializer(serializers.Serializer):
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = MessageSerializer(many=True)


class SendMessageSerializer(serializers.Serializer):
    text = serializers.CharField(required=False, allow_blank=False, max_length=10000)
    attachment_id = serializers.IntegerField(required=False, min_value=1)

    def validate(self, d):
        if not d.get("text") and not d.get("attachment_id"):
            raise serializers.ValidationError("أرسل نصاً أو مرفقاً")
        return d
