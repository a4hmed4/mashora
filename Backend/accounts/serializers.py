import re

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from rest_framework import serializers

from .models import User


SPECIALTY_CHOICES = (
    "CRIMINAL",
    "CIVIL",
    "FAMILY",
    "COMMERCIAL",
    "REAL_ESTATE",
    "LABOR",
)


class OTPRequestSerializer(serializers.Serializer):
    identity = serializers.CharField(max_length=254)

    def validate_identity(self, v):
        v = v.strip()
        if "@" not in v and not re.fullmatch(r"01\d{9}", v):
            raise serializers.ValidationError("أدخل رقم هاتف مصرياً أو بريداً إلكترونياً صحيحاً")
        if "@" in v:
            try:
                validate_email(v)
            except ValidationError as exc:
                raise serializers.ValidationError("أدخل بريداً إلكترونياً صحيحاً") from exc
            return v.lower()
        return v


class OTPVerifySerializer(OTPRequestSerializer):
    code = serializers.RegexField(r"^\d{6}$")


class RefreshTokenSerializer(serializers.Serializer):
    refresh_token = serializers.CharField(min_length=1, max_length=256, write_only=True)


class UserSerializer(serializers.ModelSerializer):
    account_status = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "role", "name", "phone", "email", "account_status"]

    def get_account_status(self, user):
        if user.role == User.Role.LAWYER:
            profile = getattr(user, "lawyer_profile", None)
            if not profile:
                return "PENDING_ADMIN_APPROVAL"
            if profile.is_active:
                return "ACTIVE"
            if profile.review_status == "REJECTED":
                return "REJECTED"
            return "PENDING_OFFICE_APPROVAL" if profile.office_id else "PENDING_ADMIN_APPROVAL"
        if user.role == User.Role.LAW_OFFICE:
            office = getattr(user, "law_office", None)
            return "ACTIVE" if office and office.is_active and office.is_approved else "PENDING_ADMIN_APPROVAL"
        return "ACTIVE"


class OTPRequestResponseSerializer(serializers.Serializer):
    message = serializers.CharField()


class AuthSessionSerializer(serializers.Serializer):
    accessToken = serializers.CharField()
    refreshToken = serializers.CharField()
    user = UserSerializer()


class ProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ["name"]


class AccountRegistrationSerializer(serializers.Serializer):
    account_type = serializers.ChoiceField(choices=("CLIENT", "LAWYER", "LAW_OFFICE"))
    accepted_privacy = serializers.BooleanField()
    name = serializers.CharField(max_length=160, required=False)
    national_id = serializers.CharField(max_length=32, required=False)
    address = serializers.CharField(max_length=1000, required=False)
    identity_front_attachment_id = serializers.IntegerField(required=False, min_value=1)
    identity_back_attachment_id = serializers.IntegerField(required=False, min_value=1)
    specialties = serializers.ListField(
        child=serializers.ChoiceField(choices=SPECIALTY_CHOICES), required=False, allow_empty=False
    )
    bar_number = serializers.CharField(max_length=80, required=False)
    bar_card_attachment_id = serializers.IntegerField(required=False, min_value=1)
    is_freelance = serializers.BooleanField(required=False, default=True)
    office_registration_number = serializers.CharField(max_length=80, required=False)
    legal_name = serializers.CharField(max_length=200, required=False)
    registration_number = serializers.CharField(max_length=80, required=False)
    office_phone = serializers.RegexField(r"^01\d{9}$", required=False)
    office_address = serializers.CharField(max_length=1000, required=False)
    office_license_attachment_id = serializers.IntegerField(required=False, min_value=1)

    def validate(self, attrs):
        account_type = attrs["account_type"]
        if not attrs.get("accepted_privacy"):
            raise serializers.ValidationError({"accepted_privacy": "يجب الموافقة على معالجة بيانات الهوية"})
        required_by_type = {
            "CLIENT": (
                "name",
                "national_id",
                "address",
                "identity_front_attachment_id",
            ),
            "LAWYER": (
                "name",
                "national_id",
                "address",
                "identity_front_attachment_id",
                "specialties",
                "bar_number",
                "bar_card_attachment_id",
            ),
            "LAW_OFFICE": (
                "name",
                "national_id",
                "address",
                "identity_front_attachment_id",
                "legal_name",
                "registration_number",
                "office_phone",
                "office_address",
                "office_license_attachment_id",
            ),
        }[account_type]
        missing = [field for field in required_by_type if not attrs.get(field)]
        if missing:
            raise serializers.ValidationError({field: "هذا الحقل مطلوب" for field in missing})

        national_id = attrs.get("national_id")
        if national_id:
            normalized_id = national_id.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
            if not normalized_id.isdigit() or len(normalized_id) != 14:
                raise serializers.ValidationError(
                    {"national_id": "يجب إدخال رقم قومي مصري صحيح من 14 رقماً"}
                )
            attrs["national_id"] = normalized_id

        if account_type == "LAWYER":
            if attrs.get("is_freelance", True) and attrs.get("office_registration_number"):
                raise serializers.ValidationError(
                    {"office_registration_number": "اختر العمل الحر أو التسجيل من خلال مكتب"}
                )
            if not attrs.get("is_freelance") and not attrs.get("office_registration_number"):
                raise serializers.ValidationError(
                    {"office_registration_number": "أدخل رقم تسجيل المكتب"}
                )
        return attrs
