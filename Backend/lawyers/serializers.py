from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from rest_framework import serializers

from consultations.models import Attachment, Consultation, Rating

from .models import (
    LawyerEarning,
    LawyerProfile,
    LawOffice,
    LawyerService,
    LawyerCalendarEvent,
    PayoutProfile,
    OfficeEarning,
    OfficeWithdrawalRequest,
    WithdrawalRequest,
)


class LawyerCalendarEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = LawyerCalendarEvent
        fields = ("id", "title", "description", "start_at", "end_at", "all_day", "reminder_minutes", "created_at", "updated_at")
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_title(self, value):
        if not value.strip():
            raise serializers.ValidationError("اكتب عنوان الموعد.")
        return value.strip()

    def validate(self, attrs):
        start_at = attrs.get("start_at", getattr(self.instance, "start_at", None))
        end_at = attrs.get("end_at", getattr(self.instance, "end_at", None))
        if end_at and start_at and end_at <= start_at:
            raise serializers.ValidationError({"end_at": "يجب أن يكون وقت الانتهاء بعد وقت البداية."})
        reminder_minutes = attrs.get("reminder_minutes", getattr(self.instance, "reminder_minutes", 1440))
        if reminder_minutes not in (0, 15, 30, 60, 180, 1440, 2880):
            raise serializers.ValidationError({"reminder_minutes": "اختر فترة تذكير صحيحة."})
        return attrs


class PayoutProfileSerializer(serializers.ModelSerializer):
    cvv = serializers.RegexField(r"^\d{3,4}$", write_only=True, required=False)
    class Meta:
        model = PayoutProfile
        fields = ("method", "account_name", "account_number", "bank_name", "iban", "card_number", "card_expiry", "cvv", "confirmed_by_user", "confirmed_at", "updated_at")
        read_only_fields = ("confirmed_at", "updated_at")

    def validate(self, attrs):
        if not attrs.get("confirmed_by_user", getattr(self.instance, "confirmed_by_user", False)):
            raise serializers.ValidationError({"confirmedByUser": "يجب تأكيد صحة بيانات التحويل قبل الحفظ."})
        method = attrs.get("method", getattr(self.instance, "method", None))
        if method == PayoutProfile.Method.BANK and not (attrs.get("iban", getattr(self.instance, "iban", "")) or attrs.get("account_number", getattr(self.instance, "account_number", ""))):
            raise serializers.ValidationError({"iban": "أدخل رقم الحساب أو IBAN للحساب البنكي."})
        if method == PayoutProfile.Method.CARD and not attrs.get("cvv"):
            raise serializers.ValidationError({"cvv": "أدخل CVV للتحقق من البطاقة، ولن يتم تخزينه."})
        if method == PayoutProfile.Method.CARD and not (attrs.get("card_number", getattr(self.instance, "card_number", "")) and attrs.get("card_expiry", getattr(self.instance, "card_expiry", ""))):
            raise serializers.ValidationError({"cardNumber": "أدخل رقم الفيزا وتاريخ انتهائها."})
        return attrs

    def create(self, validated_data):
        validated_data.pop("cvv", None)
        return super().create(validated_data)

    def update(self, instance, validated_data):
        validated_data.pop("cvv", None)
        return super().update(instance, validated_data)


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
    practice_address = serializers.CharField(max_length=1000, required=False, allow_blank=True)

    def validate_specialties(self, value):
        if not value:
            raise serializers.ValidationError("اختر مجالاً قانونياً واحداً على الأقل.")
        return value

    class Meta:
        model = LawyerProfile
        fields = (
            "name",
            "bio",
            "credential_title",
            "bar_registration_date",
            "practice_address",
            "specialties",
            "services",
            "profile_image_id",
            "rating_avg",
            "rating_count",
            "cases_count",
            "years_experience",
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
            "years_experience",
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
        try:
            return bool(profile.bar_card_document_id and profile.bar_card_document.attachment.verified_at and profile.user.identity_profile.verified_at)
        except ObjectDoesNotExist:
            return False

    def get_verified_badge(self, profile):
        return profile.is_active and profile.review_status == LawyerProfile.ReviewStatus.APPROVED and self.get_identity_verified(profile) and self.get_bar_card_verified(profile) and bool(profile.user.phone_verified_at)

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


class LawyerServiceSerializer(serializers.ModelSerializer):
    lawyer_id = serializers.UUIDField(read_only=True)
    lawyer_name = serializers.CharField(source="lawyer.name", read_only=True)
    lawyer_rating_avg = serializers.SerializerMethodField()
    lawyer_verified = serializers.SerializerMethodField()
    office_name = serializers.SerializerMethodField()
    lawyer_freelance = serializers.SerializerMethodField()
    provider_type = serializers.SerializerMethodField()
    lawyer_address = serializers.SerializerMethodField()
    consultation_count = serializers.SerializerMethodField()
    specialty = serializers.ChoiceField(choices=("CRIMINAL", "CIVIL", "FAMILY", "COMMERCIAL", "REAL_ESTATE", "LABOR"))
    specialties = serializers.ListField(
        child=serializers.ChoiceField(choices=("CRIMINAL", "CIVIL", "FAMILY", "COMMERCIAL", "REAL_ESTATE", "LABOR")),
        required=False, allow_empty=False,
    )

    class Meta:
        model = LawyerService
        fields = (
            "id", "lawyer_id", "lawyer_name", "office_name", "provider_type", "lawyer_freelance",
            "lawyer_rating_avg", "lawyer_verified", "lawyer_address", "title", "details", "specialty", "specialties",
            "background_color", "is_active", "view_count", "consultation_count", "moderation_status", "rejection_reason", "created_at", "updated_at",
        )
        read_only_fields = ("id", "lawyer_id", "lawyer_name", "office_name", "lawyer_freelance", "lawyer_rating_avg", "lawyer_verified", "lawyer_address", "view_count", "consultation_count", "moderation_status", "rejection_reason", "created_at", "updated_at")

    def validate_title(self, value):
        value = value.strip()
        if len(value) < 3:
            raise serializers.ValidationError("عنوان الخدمة قصير جدًا.")
        return value

    def validate(self, attrs):
        selected = attrs.get("specialties")
        if selected is None:
            selected = [attrs.get("specialty")] if attrs.get("specialty") else []
        selected = list(dict.fromkeys(selected))
        if not selected:
            raise serializers.ValidationError({"specialties": "اختر مجالًا واحدًا على الأقل."})
        attrs["specialties"] = selected
        attrs["specialty"] = selected[0]
        return attrs

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["specialties"] = instance.specialties or [instance.specialty]
        data["specialty"] = data["specialties"][0]
        return data

    def validate_details(self, value):
        value = value.strip()
        if len(value) < 15:
            raise serializers.ValidationError("اكتب تفاصيل أوضح للخدمة.")
        return value

    def get_lawyer_rating_avg(self, service):
        try:
            return service.lawyer.lawyer_profile.rating_avg
        except ObjectDoesNotExist:
            return 0

    def get_provider_type(self, service):
        return "OFFICE" if getattr(service.lawyer, "role", None) == "LAW_OFFICE" else "LAWYER"

    def get_lawyer_verified(self, service):
        try:
            profile = service.lawyer.lawyer_profile
            return bool(profile.is_active and profile.review_status == LawyerProfile.ReviewStatus.APPROVED)
        except ObjectDoesNotExist:
            return False

    def get_office_name(self, service):
        if getattr(service.lawyer, "role", None) == "LAW_OFFICE":
            try:
                return service.lawyer.law_office.legal_name
            except ObjectDoesNotExist:
                return None
        try:
            profile = service.lawyer.lawyer_profile
            return profile.office.legal_name if profile.office_id else None
        except ObjectDoesNotExist:
            return None

    def get_lawyer_freelance(self, service):
        try:
            profile = service.lawyer.lawyer_profile
            return profile.office_id is None
        except ObjectDoesNotExist:
            return False

    def get_lawyer_address(self, service):
        try:
            profile = service.lawyer.lawyer_profile
            if profile.office_id:
                return profile.office.address
            try:
                return service.lawyer.identity_profile.address
            except ObjectDoesNotExist:
                return profile.practice_address
        except ObjectDoesNotExist:
            return ""

    def get_consultation_count(self, service):
        return service.consultations.count()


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
            "office_amount",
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
    officeShareTotal = serializers.IntegerField()
    totalBalance = serializers.IntegerField()
    pendingBalance = serializers.IntegerField()
    availableBalance = serializers.IntegerField()
    withdrawableBalance = serializers.IntegerField()
    withdrawnTotal = serializers.IntegerField()
    commissionPercent = serializers.IntegerField()
    officePercent = serializers.IntegerField()
    minimumWithdrawal = serializers.IntegerField()
    maximumWithdrawal = serializers.IntegerField()
    earnings = LawyerEarningSerializer(many=True)
    withdrawals = WithdrawalRequestSerializer(many=True)


class OfficeEarningSerializer(serializers.ModelSerializer):
    consultation_id = serializers.UUIDField(source="payment.consultation_id", read_only=True)
    consultation_number = serializers.IntegerField(source="payment.consultation.public_number", read_only=True)
    consultation_title = serializers.CharField(source="payment.consultation.title", read_only=True)
    lawyer_name = serializers.CharField(source="payment.consultation.lawyer.name", read_only=True)

    class Meta:
        model = OfficeEarning
        fields = (
            "id", "consultation_id", "gross_amount", "platform_commission", "office_amount", "status",
            "consultation_number", "consultation_title", "lawyer_name", "created_at",
        )


class OfficeWithdrawalRequestSerializer(serializers.ModelSerializer):
    class Meta:
        model = OfficeWithdrawalRequest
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


class OfficeFinanceSummarySerializer(serializers.Serializer):
    grossEarnings = serializers.IntegerField()
    platformCommission = serializers.IntegerField()
    officeEarnings = serializers.IntegerField()
    totalBalance = serializers.IntegerField()
    pendingBalance = serializers.IntegerField()
    availableBalance = serializers.IntegerField()
    withdrawableBalance = serializers.IntegerField()
    withdrawnTotal = serializers.IntegerField()
    commissionPercent = serializers.IntegerField()
    officePercent = serializers.IntegerField()
    minimumWithdrawal = serializers.IntegerField()
    maximumWithdrawal = serializers.IntegerField()
    earnings = OfficeEarningSerializer(many=True)
    withdrawals = OfficeWithdrawalRequestSerializer(many=True)
