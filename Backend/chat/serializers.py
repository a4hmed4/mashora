from rest_framework import serializers

from .models import Message, ProfessionalConversation, ProfessionalMessage


class MessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.CharField(source="sender.name", read_only=True)
    delivered = serializers.SerializerMethodField()
    read = serializers.SerializerMethodField()
    voice_duration = serializers.IntegerField(source="attachment.duration_sec", read_only=True, allow_null=True)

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
            "delivered",
            "read",
            "voice_duration",
        ]

    def to_representation(self, obj):
        d = super().to_representation(obj)
        d.pop("consultation", None)
        d.pop("sender", None)
        return d

    def get_delivered(self, obj):
        return bool(obj.delivered_at)

    def get_read(self, obj):
        return bool(obj.read_at)


class MessagePageSerializer(serializers.Serializer):
    next = serializers.URLField(allow_null=True)
    previous = serializers.URLField(allow_null=True)
    results = MessageSerializer(many=True)


class SendMessageSerializer(serializers.Serializer):
    text = serializers.CharField(required=False, allow_blank=False, max_length=10000)
    attachment_id = serializers.IntegerField(required=False, min_value=1)
    voice_duration = serializers.IntegerField(required=False, min_value=0, max_value=86400)

    def validate(self, d):
        if not d.get("text") and not d.get("attachment_id"):
            raise serializers.ValidationError("أرسل نصاً أو مرفقاً")
        return d


class ProfessionalConversationSerializer(serializers.ModelSerializer):
    other_user_id = serializers.SerializerMethodField()
    other_user_name = serializers.SerializerMethodField()
    other_user_role = serializers.SerializerMethodField()
    last_message = serializers.SerializerMethodField()

    class Meta:
        model = ProfessionalConversation
        fields = ["id", "other_user_id", "other_user_name", "other_user_role", "last_message", "updated_at"]

    def other_user(self, obj):
        user_id = self.context["request"].user.pk
        return obj.participant_b if obj.participant_a_id == user_id else obj.participant_a

    def get_other_user_id(self, obj):
        return str(self.other_user(obj).pk)

    def get_other_user_name(self, obj):
        return self.other_user(obj).name

    def get_other_user_role(self, obj):
        return self.other_user(obj).role

    def get_last_message(self, obj):
        message = obj.messages.select_related("sender").order_by("-created_at", "-id").first()
        if not message:
            return None
        return {
            "id": message.id,
            "text": message.text,
            "senderName": message.sender.name,
            "createdAt": message.created_at,
            "read": bool(message.read_at),
        }


class ProfessionalMessageSerializer(serializers.ModelSerializer):
    sender_name = serializers.CharField(source="sender.name", read_only=True)
    delivered = serializers.SerializerMethodField()
    read = serializers.SerializerMethodField()

    class Meta:
        model = ProfessionalMessage
        fields = ["id", "sender_name", "text", "created_at", "delivered", "read"]

    def get_delivered(self, obj):
        return bool(obj.delivered_at)

    def get_read(self, obj):
        return bool(obj.read_at)


class ProfessionalMessageCreateSerializer(serializers.Serializer):
    text = serializers.CharField(max_length=10000, allow_blank=False)


class ProfessionalConversationCreateSerializer(serializers.Serializer):
    user_id = serializers.UUIDField()
