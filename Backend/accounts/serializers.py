import re

from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.core.validators import validate_email
from rest_framework import serializers
from consultations.models import Attachment
from core.permissions import account_is_verified

from .models import RegistrationDocument, User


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
    flow = serializers.ChoiceField(choices=("login", "register"), required=False, default="login")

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
    name = serializers.CharField(max_length=160, required=False, allow_blank=True)
    account_type = serializers.ChoiceField(
        choices=("CLIENT", "LAWYER"), required=False, default="CLIENT"
    )


class GoogleLoginSerializer(serializers.Serializer):
    id_token = serializers.CharField(min_length=20, max_length=10000)


class RefreshTokenSerializer(serializers.Serializer):
    refresh_token = serializers.CharField(min_length=1, max_length=256, write_only=True)


class UserSerializer(serializers.ModelSerializer):
    account_status = serializers.SerializerMethodField()
    profile_image_id = serializers.IntegerField(read_only=True)
    is_verified = serializers.SerializerMethodField()
    phone_verified = serializers.SerializerMethodField()
    email_verified = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["id", "role", "name", "bio", "phone", "email", "account_status", "profile_image_id", "is_verified", "phone_verified", "email_verified", "needs_data_review"]
        extra_kwargs = {"needs_data_review": {"read_only": True}}

    def get_is_verified(self, user):
        return account_is_verified(user)

    def get_phone_verified(self, user):
        return bool(user.phone_verified_at)

    def get_email_verified(self, user):
        return bool(user.email_verified_at)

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


class MyProfileSerializer(serializers.ModelSerializer):
    account_status = serializers.SerializerMethodField()
    is_verified = serializers.SerializerMethodField()
    phone_verified = serializers.SerializerMethodField()
    email_verified = serializers.SerializerMethodField()
    identity_profile = serializers.SerializerMethodField()
    office_profile = serializers.SerializerMethodField()
    lawyer_account = serializers.SerializerMethodField()
    registration_documents = serializers.SerializerMethodField()
    profile_image_id = serializers.IntegerField(read_only=True)

    class Meta:
        model = User
        fields = (
            "id", "role", "name", "bio", "phone", "email", "account_status", "date_joined",
            "phone_verified", "email_verified", "identity_profile", "office_profile",
            "lawyer_account", "registration_documents", "profile_image_id", "is_verified",
            "needs_data_review",
        )

    def get_account_status(self, user):
        if user.deleted_at:
            return "DELETED"
        if user.needs_data_review:
            return "INACTIVE_REVIEW"
        return UserSerializer().get_account_status(user)

    def get_is_verified(self, user):
        return account_is_verified(user)

    def get_phone_verified(self, user):
        return bool(user.phone_verified_at)

    def get_email_verified(self, user):
        return bool(user.email_verified_at)

    def get_identity_profile(self, user):
        try:
            identity = user.identity_profile
        except ObjectDoesNotExist:
            return None
        return {
            "nationalId": identity.national_id,
            "address": identity.address,
            "verified": bool(identity.verified_at),
            "frontAttachmentId": identity.id_front_id,
            "backAttachmentId": identity.id_back_id,
            "selfieFrontAttachmentId": identity.selfie_front_id,
            "selfieLeftAttachmentId": identity.selfie_left_id,
            "selfieRightAttachmentId": identity.selfie_right_id,
            "verifiedAt": identity.verified_at,
            "verificationIssues": identity.verification_issues,
        }

    def get_office_profile(self, user):
        try:
            office = user.law_office
        except ObjectDoesNotExist:
            return None
        return {
            "legalName": office.legal_name,
            "registrationNumber": office.registration_number,
            "phone": office.phone,
            "address": office.address,
            "isApproved": office.is_approved,
            "isActive": office.is_active,
            "ratingAvg": office.rating_avg,
            "createdAt": office.created_at,
        }

    def get_lawyer_account(self, user):
        try:
            profile = user.lawyer_profile
        except ObjectDoesNotExist:
            return None
        return {
            "barNumber": profile.bar_number,
            "barRegistrationDate": profile.bar_registration_date,
            "practiceAddress": profile.practice_address,
            "reviewStatus": profile.review_status,
            "isActive": profile.is_active,
            "officeName": profile.office.legal_name if profile.office_id else None,
            "practiceAddress": profile.office.address if profile.office_id else profile.practice_address,
        }

    def get_registration_documents(self, user):
        documents = RegistrationDocument.objects.filter(user=user).select_related("attachment")
        return [
            {
                "kind": document.kind,
                "attachmentId": document.attachment_id,
                "fileName": document.attachment.file_name,
                "verified": bool(document.attachment.verified_at),
                "createdAt": document.created_at,
            }
            for document in documents
        ]
class OTPRequestResponseSerializer(serializers.Serializer):
    message = serializers.CharField()


class AuthSessionSerializer(serializers.Serializer):
    accessToken = serializers.CharField()
    refreshToken = serializers.CharField()
    user = UserSerializer()


class ProfileSerializer(serializers.ModelSerializer):
    profile_image_id = serializers.IntegerField(required=False, allow_null=True, min_value=1)

    class Meta:
        model = User
        fields = ["name", "bio", "profile_image_id"]

    def validate_profile_image_id(self, value):
        if value is None:
            return None
        attachment = Attachment.objects.filter(
            pk=value, uploader=self.instance, consultation__isnull=True,
            kind=Attachment.Kind.IMAGE, verified_at__isnull=False,
        ).first()
        if not attachment:
            raise serializers.ValidationError("الصورة غير مكتملة الرفع أو لا تخص هذا الحساب.")
        return attachment

    def update(self, instance, validated_data):
        if "profile_image_id" in validated_data:
            instance.profile_image = validated_data.pop("profile_image_id")
        return super().update(instance, validated_data)


class AccountRegistrationSerializer(serializers.Serializer):
    account_type = serializers.ChoiceField(choices=("CLIENT", "LAWYER"))
    accepted_privacy = serializers.BooleanField()
    name = serializers.CharField(max_length=160, required=False)
    national_id = serializers.CharField(max_length=32, required=False)
    address = serializers.CharField(max_length=1000, required=False)
    identity_front_attachment_id = serializers.IntegerField(required=False, min_value=1)
    identity_back_attachment_id = serializers.IntegerField(required=False, min_value=1)
    selfie_front_attachment_id = serializers.IntegerField(required=False, min_value=1)
    selfie_left_attachment_id = serializers.IntegerField(required=False, min_value=1)
    selfie_right_attachment_id = serializers.IntegerField(required=False, min_value=1)
    specialties = serializers.ListField(
        child=serializers.ChoiceField(choices=SPECIALTY_CHOICES), required=False, allow_empty=False
    )
    bar_number = serializers.CharField(max_length=80, required=False)
    bar_registration_date = serializers.DateField(required=False)
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False)
    years_experience = serializers.IntegerField(min_value=0, max_value=60, required=False)
    practice_address = serializers.CharField(max_length=1000, required=False)
    bar_card_attachment_id = serializers.IntegerField(required=False, min_value=1)
    is_freelance = serializers.BooleanField(required=False, default=True)
    office_name = serializers.CharField(max_length=200, required=False)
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
                "identity_back_attachment_id", "selfie_front_attachment_id", "selfie_left_attachment_id", "selfie_right_attachment_id",
            ),
            "LAWYER": (
                "name",
                "national_id",
                "address",
                "identity_front_attachment_id",
                "identity_back_attachment_id", "selfie_front_attachment_id", "selfie_left_attachment_id", "selfie_right_attachment_id",
                "specialties",
                "bar_number",
                "bar_registration_date",
                "years_experience",
                "practice_address",
                "bar_card_attachment_id",
            ),
            "LAW_OFFICE": (
                "name",
                "national_id",
                "address",
                "identity_front_attachment_id",
                "identity_back_attachment_id", "selfie_front_attachment_id", "selfie_left_attachment_id", "selfie_right_attachment_id",
                "legal_name",
                "registration_number",
                "office_phone",
                "office_address",
                "office_license_attachment_id",
            ),
        }[account_type]
        missing = [field for field in required_by_type if field not in attrs or attrs[field] in (None, "", [])]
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
            attrs["is_freelance"] = True
            attrs.pop("office_name", None)
            attrs.pop("office_registration_number", None)
            if attrs.get("is_freelance", True) and attrs.get("office_registration_number"):
                raise serializers.ValidationError(
                    {"office_registration_number": "اختر العمل الحر أو التسجيل من خلال مكتب"}
                )
            if not attrs.get("is_freelance") and not attrs.get("office_registration_number"):
                raise serializers.ValidationError(
                    {"office_registration_number": "أدخل رقم تسجيل المكتب"}
                )
            if not attrs.get("is_freelance") and not attrs.get("office_name"):
                raise serializers.ValidationError({"office_name": "أدخل اسم المكتب"})
        return attrs


class VerificationSubmissionSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=160)
    national_id = serializers.CharField(max_length=32)
    address = serializers.CharField(max_length=1000)
    phone = serializers.CharField(max_length=13, required=False, allow_blank=True)
    practice_address = serializers.CharField(max_length=1000, required=False, allow_blank=True)
    legal_name = serializers.CharField(max_length=200, required=False)
    registration_number = serializers.CharField(max_length=80, required=False)
    office_phone = serializers.RegexField(r"^01\d{9}$", required=False)
    office_address = serializers.CharField(max_length=1000, required=False)
    identity_front_attachment_id = serializers.IntegerField(min_value=1)
    identity_back_attachment_id = serializers.IntegerField(min_value=1)
    selfie_front_attachment_id = serializers.IntegerField(min_value=1)
    selfie_left_attachment_id = serializers.IntegerField(min_value=1)
    selfie_right_attachment_id = serializers.IntegerField(min_value=1)
    bar_card_attachment_id = serializers.IntegerField(min_value=1, required=False)
    bar_registration_date = serializers.DateField(required=False)
    office_license_attachment_id = serializers.IntegerField(min_value=1, required=False)

    def validate(self, attrs):
        role = self.context["user"].role
        if role not in (User.Role.CLIENT, User.Role.LAWYER, User.Role.LAW_OFFICE):
            raise serializers.ValidationError("هذا المسار مخصص لحسابات العملاء والمحامين والمكاتب")
        if role == User.Role.LAWYER and not attrs.get("bar_card_attachment_id"):
            raise serializers.ValidationError({"barCardAttachmentId": "أرفق كارنيه مزاولة المهنة"})
        if role == User.Role.LAWYER and not attrs.get("bar_registration_date"):
            raise serializers.ValidationError({"barRegistrationDate": "أدخل تاريخ القيد"})
        if role == User.Role.LAW_OFFICE:
            required = ("legal_name", "registration_number", "office_phone", "office_address", "office_license_attachment_id")
            missing = [field for field in required if field not in attrs or attrs[field] in (None, "")]
            if missing:
                raise serializers.ValidationError({field: "هذا الحقل مطلوب للمكتب" for field in missing})
        if role == User.Role.LAWYER and not attrs.get("practice_address"):
            raise serializers.ValidationError({"practiceAddress": "أدخل عنوان مقر العمل"})
        phone = attrs.get("phone", "").strip()
        if phone and phone != (self.context["user"].phone or ""):
            raise serializers.ValidationError({"phone": "تغيير رقم الجوال يتطلب التحقق منه برمز OTP أولاً"})
        national_id = attrs["national_id"].strip().translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
        if not national_id.isdigit() or len(national_id) != 14:
            raise serializers.ValidationError({"nationalId": "يجب إدخال رقم قومي مصري صحيح من 14 رقماً"})
        if len(attrs["name"].strip()) < 2 or len(attrs["address"].strip()) < 5:
            raise serializers.ValidationError("أدخل الاسم والعنوان بالتفصيل")
        attrs["national_id"] = national_id
        return attrs
