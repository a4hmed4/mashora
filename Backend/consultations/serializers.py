from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.db.models import Q
from rest_framework import serializers

from .models import Attachment, Consultation, ConsultationOffer, Rating


class ConsultationSerializer(serializers.ModelSerializer):
    client_name = serializers.CharField(source="client.name", read_only=True)
    lawyer_name = serializers.CharField(source="lawyer.name", read_only=True, allow_null=True)
    lawyer_rating_avg = serializers.SerializerMethodField()
    lawyer_verified = serializers.SerializerMethodField()
    lawyer_profile_image_id = serializers.SerializerMethodField()
    lawyer_office_name = serializers.SerializerMethodField()
    lawyer_freelance = serializers.SerializerMethodField()
    lawyer_office_rating_avg = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField()
    attachment_ids = serializers.SerializerMethodField()
    lawyer_service_id = serializers.IntegerField(read_only=True, allow_null=True)
    lawyer_service_title = serializers.CharField(source="lawyer_service.title", read_only=True, allow_null=True)
    cancellation_reason = serializers.CharField(read_only=True)
    client_budget = serializers.IntegerField(read_only=True, allow_null=True)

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
            "lawyer_freelance",
            "lawyer_service_id",
            "lawyer_service_title",
            "lawyer_office_rating_avg",
            "rating",
            "specialty",
            "title",
            "description",
            "status",
            "price",
            "client_budget",
            "currency",
            "payment_deadline",
            "locked_at",
            "paid_at",
            "completed_at",
            "cancellation_reason",
            "revision_requested",
            "revision_reason",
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

    def get_lawyer_office_name(self, obj):
        try:
            profile = obj.lawyer.lawyer_profile if obj.lawyer_id else None
            return profile.office.legal_name if profile and profile.office_id else None
        except ObjectDoesNotExist:
            return None

    def get_lawyer_freelance(self, obj):
        try:
            profile = obj.lawyer.lawyer_profile if obj.lawyer_id else None
            return bool(profile and profile.office_id is None)
        except ObjectDoesNotExist:
            return False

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
    lawyer_service_id = serializers.IntegerField(required=False, write_only=True, min_value=1)
    attachment_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1), required=False, write_only=True, max_length=10
    )
    initial_price = serializers.IntegerField(min_value=100, max_value=5000, write_only=True)

    class Meta:
        model = Consultation
        fields = ["specialty", "initial_price", "title", "description", "attachment_ids", "lawyer_service_id"]
        extra_kwargs = {"specialty": {"required": True}, "title": {"required": False}, "description": {"required": False}, "attachment_ids": {"write_only": True}}

    def validate(self, attrs):
        attachment_ids = attrs.get("attachment_ids", [])
        service_id = attrs.get("lawyer_service_id")
        if service_id:
            from lawyers.models import LawyerService

            service = LawyerService.objects.filter(
                pk=service_id,
                is_active=True,
                moderation_status="APPROVED",
                lawyer__is_active=True,
                lawyer__lawyer_profile__is_active=True,
                lawyer__lawyer_profile__review_status="APPROVED",
                lawyer__phone_verified_at__isnull=False,
                lawyer__identity_profile__verified_at__isnull=False,
                lawyer__lawyer_profile__bar_card_document__attachment__verified_at__isnull=False,
            ).filter(
                Q(lawyer__lawyer_profile__office__isnull=True)
                | Q(lawyer__lawyer_profile__office__is_active=True, lawyer__lawyer_profile__office__is_approved=True)
            ).first()
            if not service:
                raise serializers.ValidationError({"lawyerServiceId": "الخدمة غير متاحة حاليًا."})
            attrs["_lawyer_service"] = service
            attrs["specialty"] = service.specialty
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
        service = validated_data.pop("_lawyer_service", None)
        initial_price = validated_data.pop("initial_price")
        validated_data.setdefault("title", f"استشارة {validated_data.get('specialty', '')}")
        validated_data.setdefault("description", "سيتم توضيح تفاصيل الاستشارة داخل المحادثة.")
        validated_data["client_budget"] = initial_price
        validated_data.pop("lawyer_service_id", None)
        if service:
            validated_data["lawyer_service"] = service
            validated_data["requested_lawyer_id"] = service.lawyer_id
            validated_data["specialty"] = service.specialty
        consultation = Consultation.objects.create(**validated_data)
        if attachment_ids:
            Attachment.objects.filter(pk__in=attachment_ids).update(consultation=consultation)
        return consultation


class ConsultationOfferSerializer(serializers.ModelSerializer):
    lawyer_name = serializers.CharField(source="lawyer.name", read_only=True)
    lawyer_rating = serializers.SerializerMethodField()

    class Meta:
        model = ConsultationOffer
        fields = ["id", "lawyer", "lawyer_name", "lawyer_rating", "amount", "message", "status", "created_at"]
        read_only_fields = ["id", "lawyer", "lawyer_name", "lawyer_rating", "status", "created_at"]

    def get_lawyer_rating(self, obj):
        try:
            return obj.lawyer.lawyer_profile.rating_avg
        except ObjectDoesNotExist:
            return None


class CreateOfferSerializer(serializers.Serializer):
    amount = serializers.IntegerField(min_value=100, max_value=5000)
    message = serializers.CharField(required=False, allow_blank=True, max_length=1000)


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
            "client_budget",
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


