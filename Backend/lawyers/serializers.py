from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from rest_framework import serializers

from consultations.models import Attachment, Consultation, Rating

from .models import LawyerEarning, LawyerProfile, LawOffice, WithdrawalRequest


class LawyerProfileSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="user.name", read_only=True)
    phone_verified = serializers.BooleanField(source="user.phone_verified_at", read_only=True)
    email_verified = serializers.BooleanField(source="user.email_verified_at", read_only=True)
    joined_at = serializers.DateTimeField(source="user.date_joined", read_only=True)
    identity_verified = serializers.SerializerMethodField()
    bar_card_verified = serializers.SerializerMethodField()
    verified_badge = serializers.SerializerMethodField()
    office_name = serializers.CharField(source="office.legal_name", read_only=True, allow_null=True)
    profile_image_id = serializers.IntegerField(required=False, allow_null=True)
    bio = serializers.CharField(max_length=3000, required=False, allow_blank=True)

    class Meta:
        model = LawyerProfile
        fields = (
            "name",
            "bio",
            "credential_title",
            "specialties",
            "services",
            "profile_image_id",
            "rating_avg",
            "rating_count",
            "cases_count",
            "review_status",
            "is_active",
            "verified_badge",
            "phone_verified",
            "email_verified",
            "identity_verified",
            "bar_card_verified",
            "office_name",
            "joined_at",
            "last_seen_at",
        )
        read_only_fields = (
            "name",
            "rating_avg",
            "rating_count",
            "cases_count",
            "review_status",
            "is_active",
            "verified_badge",
            "phone_verified",
            "email_verified",
            "identity_verified",
            "bar_card_verified",
            "office_name",
            "joined_at",
            "last_seen_at",
        )

    def get_identity_verified(self, profile):
        try:
            return bool(profile.user.identity_profile.verified_at)
        except ObjectDoesNotExist:
            return False

    def get_bar_card_verified(self, profile):
        return profile.review_status == LawyerProfile.ReviewStatus.APPROVED and bool(
            profile.bar_card_document_id
        )

    def get_verified_badge(self, profile):
        return profile.is_active and profile.review_status == LawyerProfile.ReviewStatus.APPROVED

    def validate_services(self, value):
        if not isinstance(value, list) or len(value) > 20:
            raise serializers.ValidationError("أضف بحد أقصى 20 خدمة.")
        cleaned = []
        for service in value:
            if not isinstance(service, str) or not service.strip() or len(service.strip()) > 120:
                raise serializers.ValidationError("اكتب اسمًا صحيحًا لكل خدمة بحد أقصى 120 حرفًا.")
            cleaned.append(service.strip())
        return cleaned

    def validate_profile_image_id(self, attachment_id):
        if attachment_id is None:
            return attachment_id
        profile = self.instance
        attachment = Attachment.objects.filter(
            pk=attachment_id,
            uploader=profile.user,
            consultation__isnull=True,
            kind=Attachment.Kind.IMAGE,
            verified_at__isnull=False,
        ).first()
        if not attachment:
            raise serializers.ValidationError("ارفع صورة شخصية وتأكد منها قبل الحفظ.")
        return attachment

    def update(self, instance, validated_data):
        attachment = validated_data.pop("profile_image_id", serializers.empty)
        if attachment is not serializers.empty:
            instance.profile_image = attachment
        return super().update(instance, validated_data)


class RatingSummarySerializer(serializers.ModelSerializer):
    consultation_number = serializers.IntegerField(source="consultation.public_number", read_only=True)
    office_name = serializers.CharField(source="office.legal_name", read_only=True, allow_null=True)

    class Meta:
        model = Rating
        fields = ("stars", "comment", "office_comment", "office_name", "consultation_number", "created_at")


class LawyerEarningSerializer(serializers.ModelSerializer):
    consultation_number = serializers.IntegerField(source="payment.consultation.public_number", read_only=True)
    consultation_title = serializers.CharField(source="payment.consultation.title", read_only=True)

    class Meta:
        model = LawyerEarning
        fields = (
            "id",
            "gross_amount",
            "commission_amount",
            "net_amount",
            "status",
            "consultation_number",
            "consultation_title",
            "created_at",
        )


class WithdrawalRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = WithdrawalRequest
        fields = ("id", "amount", "method", "destination", "status", "admin_note", "created_at", "reviewed_at", "paid_at")
        read_only_fields = ("id", "status", "admin_note", "created_at", "reviewed_at", "paid_at")

    def validate_amount(self, amount):
        if not settings.MIN_WITHDRAWAL_AMOUNT <= amount <= settings.MAX_WITHDRAWAL_AMOUNT:
            raise serializers.ValidationError(
                f"قيمة السحب يجب أن تكون بين {settings.MIN_WITHDRAWAL_AMOUNT} و{settings.MAX_WITHDRAWAL_AMOUNT} جنيه."
            )
        return amount

    def validate_destination(self, destination):
        value = destination.strip()
        if len(value) < 6 or len(value) > 250:
            raise serializers.ValidationError("أدخل رقم محفظة أو بيانات حساب بنكي صحيحة.")
        return value


class LawyerFinanceSummarySerializer(serializers.Serializer):
    grossEarnings = serializers.IntegerField()
    platformCommission = serializers.IntegerField()
    totalBalance = serializers.IntegerField()
    pendingBalance = serializers.IntegerField()
    availableBalance = serializers.IntegerField()
    withdrawableBalance = serializers.IntegerField()
    withdrawnTotal = serializers.IntegerField()
    commissionPercent = serializers.IntegerField()
    minimumWithdrawal = serializers.IntegerField()
    maximumWithdrawal = serializers.IntegerField()
    earnings = LawyerEarningSerializer(many=True)
    withdrawals = WithdrawalRequestSerializer(many=True)
