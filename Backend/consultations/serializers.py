from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from rest_framework import serializers

from .models import Attachment, Consultation, Rating


class ConsultationSerializer(serializers.ModelSerializer):
    client_name = serializers.CharField(source="client.name", read_only=True)
    lawyer_name = serializers.CharField(source="lawyer.name", read_only=True, allow_null=True)
    lawyer_rating_avg = serializers.SerializerMethodField()
    lawyer_verified = serializers.SerializerMethodField()
    lawyer_profile_image_id = serializers.SerializerMethodField()
    lawyer_office_name = serializers.CharField(
        source="lawyer.lawyer_profile.office.legal_name", read_only=True, allow_null=True
    )
    lawyer_office_rating_avg = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField()
    attachment_ids = serializers.SerializerMethodField()

    class Meta:
        model = Consultation
        fields = [
            "id",
            "public_number",
            "client",
            "client_name",
            "lawyer",
            "lawyer_name",
            "lawyer_rating_avg",
            "lawyer_verified",
            "lawyer_profile_image_id",
            "lawyer_office_name",
            "lawyer_office_rating_avg",
            "rating",
            "specialty",
            "title",
            "description",
            "status",
            "price",
            "currency",
            "payment_deadline",
            "locked_at",
            "paid_at",
            "completed_at",
            "created_at",
            "attachment_ids",
        ]

    def to_representation(self, obj):
        d = super().to_representation(obj)
        d.pop("client", None)
        d.pop("lawyer", None)
        return d

    def get_lawyer_rating_avg(self, obj):
        try:
            return obj.lawyer.lawyer_profile.rating_avg if obj.lawyer_id else None
        except ObjectDoesNotExist:
            return None

    def get_lawyer_verified(self, obj):
        try:
            profile = obj.lawyer.lawyer_profile if obj.lawyer_id else None
            return bool(profile and profile.is_active and profile.review_status == "APPROVED")
        except ObjectDoesNotExist:
            return False

    def get_lawyer_profile_image_id(self, obj):
        try:
            profile = obj.lawyer.lawyer_profile if obj.lawyer_id else None
            return profile.profile_image_id if profile else None
        except ObjectDoesNotExist:
            return None

    def get_lawyer_office_rating_avg(self, obj):
        try:
            profile = obj.lawyer.lawyer_profile if obj.lawyer_id else None
            return profile.office.rating_avg if profile and profile.office_id else None
        except ObjectDoesNotExist:
            return None

    def get_rating(self, obj):
        try:
            rating = obj.rating
        except ObjectDoesNotExist:
            return None
        return {
            "stars": rating.stars,
            "comment": rating.comment,
            "office_stars": rating.office_stars,
            "office_comment": rating.office_comment,
        }

    def get_attachment_ids(self, obj):
        return list(
            obj.attachments.filter(verified_at__isnull=False).values_list("id", flat=True)
        )


class CreateConsultationSerializer(serializers.ModelSerializer):
    attachment_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), required=False, write_only=True, max_length=10
    )

    class Meta:
        model = Consultation
        fields = ["specialty", "title", "description", "attachment_ids"]
        extra_kwargs = {"specialty": {"required": True}, "attachment_ids": {"write_only": True}}

    def validate(self, attrs):
        attachment_ids = attrs.get("attachment_ids", [])
        if len(set(attachment_ids)) != len(attachment_ids):
            raise serializers.ValidationError({"attachmentIds": "لا تكرر المرفق نفسه"})
        if attachment_ids:
            owned = Attachment.objects.filter(
                pk__in=attachment_ids,
                uploader=self.context["request"].user,
                consultation__isnull=True,
                verified_at__isnull=False,
            )
            if owned.count() != len(attachment_ids):
                raise serializers.ValidationError({"attachmentIds": "أحد المرفقات غير متاح"})
        return attrs

    def create(self, validated_data):
        attachment_ids = validated_data.pop("attachment_ids", [])
        consultation = Consultation.objects.create(**validated_data)
        if attachment_ids:
            Attachment.objects.filter(pk__in=attachment_ids).update(consultation=consultation)
        return consultation


class LawyerFeedSerializer(serializers.ModelSerializer):
    attachment_ids = serializers.SerializerMethodField()

    class Meta:
        model = Consultation
        fields = [
            "id",
            "public_number",
            "specialty",
            "title",
            "description",
            "status",
            "created_at",
            "attachment_ids",
        ]

    def get_attachment_ids(self, obj):
        return list(
            obj.attachments.filter(verified_at__isnull=False).values_list("id", flat=True)
        )


class AcceptSerializer(serializers.Serializer):
    price = serializers.IntegerField()

    def validate_price(self, value):
        if not settings.MIN_CONSULTATION_PRICE <= value <= settings.MAX_CONSULTATION_PRICE:
            raise serializers.ValidationError("قيمة الأتعاب خارج النطاق المسموح")
        return value


class RatingSerializer(serializers.ModelSerializer):
    office_stars = serializers.IntegerField(min_value=1, max_value=5, required=False)
    office_comment = serializers.CharField(max_length=1000, allow_blank=True, required=False)

    class Meta:
        model = Rating
        fields = ["stars", "comment", "office_stars", "office_comment"]

    def validate_stars(self, v):
        if not 1 <= v <= 5:
            raise serializers.ValidationError("التقييم يجب أن يكون من 1 إلى 5")
        return v

    def validate(self, attrs):
        consultation = self.context.get("consultation")
        has_office = bool(
            consultation
            and consultation.lawyer_id
            and getattr(
                getattr(consultation.lawyer, "lawyer_profile", None), "office_id", None
            )
        )
        if not has_office and "office_stars" in attrs:
            raise serializers.ValidationError(
                {"officeStars": "هذه الاستشارة غير مرتبطة بمكتب محاماة."}
            )
        if not has_office and attrs.get("office_comment"):
            raise serializers.ValidationError(
                {"officeComment": "هذه الاستشارة غير مرتبطة بمكتب محاماة."}
            )
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.office_stars is None:
            data.pop("office_stars", None)
            data.pop("office_comment", None)
        return data


