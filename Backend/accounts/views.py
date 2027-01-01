import hashlib
import secrets
import hashlib
import json
import urllib.parse
import urllib.request
import uuid
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import AccessToken

from core.exceptions import Conflict

from .models import RefreshTokenRecord, User
from core.models import AuditLog
from .otp import request_otp, verify_otp
from .serializers import (
    AuthSessionSerializer,
    MyProfileSerializer,
    OTPRequestResponseSerializer,
    OTPRequestSerializer,
    OTPVerifySerializer,
    ProfileSerializer,
    RefreshTokenSerializer,
    UserSerializer,
    GoogleLoginSerializer,
)


def _google_profile(id_token):
    try:
        query = urllib.parse.urlencode({"id_token": id_token})
        with urllib.request.urlopen(f"https://oauth2.googleapis.com/tokeninfo?{query}", timeout=8) as response:
            payload = json.loads(response.read().decode())
    except Exception as exc:
        raise Conflict("تعذر التحقق من حساب Google الآن", code="GOOGLE_VERIFICATION_FAILED") from exc
    email = str(payload.get("email", "")).strip().lower()
    if not email or payload.get("email_verified") not in (True, "true", "True"):
        raise Conflict("حساب Google غير موثق بالبريد الإلكتروني", code="GOOGLE_EMAIL_NOT_VERIFIED")
    expected_audience = getattr(settings, "GOOGLE_OAUTH_CLIENT_ID", "")
    if expected_audience and payload.get("aud") != expected_audience:
        raise Conflict("بيانات حساب Google غير صالحة لهذا التطبيق", code="GOOGLE_AUDIENCE_MISMATCH")
    return email, str(payload.get("name", "")).strip()


class GoogleLoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = GoogleLoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email, google_name = _google_profile(serializer.validated_data["id_token"])
        with transaction.atomic():
            user = User.objects.select_for_update().filter(email=email, deleted_at__isnull=True).first()
            if not user:
                raise Conflict("لا يوجد حساب بهذا البريد. أنشئ حساب عميل أو محامٍ أولًا ثم استخدم Google للدخول.", code="GOOGLE_ACCOUNT_NOT_REGISTERED")
            if not user.is_active and not user.needs_data_review:
                raise Conflict("هذا الحساب غير مفعل.", code="ACCOUNT_INACTIVE")
            user.email_verified_at = user.email_verified_at or timezone.now()
            if google_name and not user.name:
                user.name = google_name[:160]
            user.last_login = timezone.now()
            user.active_session_id = uuid.uuid4()
            user.is_active = True
            user.save(update_fields=("email_verified_at", "name", "last_login", "active_session_id", "is_active"))
            RefreshTokenRecord.objects.filter(user=user, revoked_at__isnull=True).update(revoked_at=timezone.now())
            access_token = AccessToken.for_user(user)
            access_token["sid"] = str(user.active_session_id)
            opaque = secrets.token_urlsafe(48)
            RefreshTokenRecord.objects.create(user=user, token_hash=hashlib.sha256(opaque.encode()).hexdigest(), family=uuid.uuid4(), session_id=user.active_session_id, expires_at=timezone.now() + timedelta(days=30))
        return Response({"accessToken": str(access_token), "refreshToken": opaque, "user": UserSerializer(user).data})


class OTPRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = []

    @extend_schema(request=OTPRequestSerializer, responses={202: OTPRequestResponseSerializer})
    def post(self, request):
        s = OTPRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        identity = s.validated_data["identity"]
        lookup = {"email": identity} if "@" in identity else {"phone": identity}
        exists = User.objects.filter(**lookup).exists()
        if s.validated_data["flow"] == "login" and not exists:
            raise Conflict("الرقم أو البريد الإلكتروني غير مسجل", code="IDENTITY_NOT_REGISTERED")
        if s.validated_data["flow"] == "register" and exists:
            raise Conflict("الرقم أو البريد الإلكتروني مسجل بالفعل، استخدم تسجيل الدخول", code="IDENTITY_ALREADY_REGISTERED")
        if s.validated_data["flow"] == "login" and User.objects.filter(**lookup, deleted_at__isnull=False).exists():
            raise Conflict("هذا الحساب محذوف ولا يمكن تسجيل الدخول إليه", code="ACCOUNT_DELETED")
        inactive_user = User.objects.filter(**lookup, deleted_at__isnull=True).first()
        if inactive_user and inactive_user.is_active and inactive_user.last_login and inactive_user.last_login < timezone.now() - timedelta(days=90):
            inactive_user.is_active = False
            inactive_user.needs_data_review = True
            inactive_user.deactivated_at = timezone.now()
            inactive_user.deactivation_reason = "INACTIVE_FOR_90_DAYS"
            inactive_user.active_session_id = None
            inactive_user.save(update_fields=("is_active", "needs_data_review", "deactivated_at", "deactivation_reason", "active_session_id"))
        request_otp(identity)
        return Response({"message": "إذا كانت البيانات صالحة فسيصلك رمز التحقق"}, status=202)


class OTPVerifyView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=OTPVerifySerializer, responses={200: AuthSessionSerializer})
    def post(self, request):
        s = OTPVerifySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        ident = s.validated_data["identity"]
        if not verify_otp(ident, s.validated_data["code"]):
            raise Conflict("رمز التحقق غير صالح أو منتهي")
        lookup = {"email": ident} if "@" in ident else {"phone": ident}
        requested_role = {
            "CLIENT": User.Role.CLIENT,
            "LAWYER": User.Role.LAWYER,
            "LAW_OFFICE": User.Role.LAW_OFFICE,
        }.get(s.validated_data.get("account_type", "CLIENT"), User.Role.CLIENT)
        with transaction.atomic():
            user, _ = User.objects.select_for_update().get_or_create(
                **lookup, defaults={"role": requested_role if s.validated_data.get("flow") == "register" else User.Role.CLIENT, "is_active": True}
            )
            if not user.is_active and not user.needs_data_review:
                raise Conflict("رمز التحقق غير صالح أو منتهي")
            if s.validated_data.get("name"):
                user.name = s.validated_data["name"].strip()
            verified_field = "email_verified_at" if "@" in ident else "phone_verified_at"
            setattr(user, verified_field, timezone.now())
            user.last_login = timezone.now()
            user.active_session_id = uuid.uuid4()
            user.is_active = True
            update_fields = [verified_field, "last_login", "active_session_id", "is_active"]
            if s.validated_data.get("name"):
                update_fields.append("name")
            user.save(update_fields=update_fields)
            RefreshTokenRecord.objects.filter(user=user, revoked_at__isnull=True).update(revoked_at=timezone.now())
            access_token = AccessToken.for_user(user)
            access_token["sid"] = str(user.active_session_id)
            access = str(access_token)
            opaque = secrets.token_urlsafe(48)
            family = uuid.uuid4()
            RefreshTokenRecord.objects.create(
                user=user,
                token_hash=hashlib.sha256(opaque.encode()).hexdigest(),
                family=family,
                session_id=user.active_session_id,
                expires_at=timezone.now() + timedelta(days=30),
            )
        return Response(
            {"accessToken": access, "refreshToken": opaque, "user": UserSerializer(user).data}
        )


class RefreshView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(request=RefreshTokenSerializer, responses={200: AuthSessionSerializer})
    def post(self, request):
        serializer = RefreshTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        raw = serializer.validated_data["refresh_token"]
        digest = hashlib.sha256(raw.encode()).hexdigest()
        error = False
        with transaction.atomic():
            old = RefreshTokenRecord.objects.select_for_update().filter(token_hash=digest).first()
            if not old or old.revoked_at or old.expires_at <= timezone.now():
                if old:
                    RefreshTokenRecord.objects.filter(family=old.family).update(
                        revoked_at=timezone.now()
                    )
                    if old.session_id:
                        family_user = User.objects.select_for_update().get(pk=old.user_id)
                        if str(family_user.active_session_id or "") == str(old.session_id):
                            family_user.active_session_id = None
                            family_user.save(update_fields=["active_session_id"])
                error = True
            else:
                user = User.objects.select_for_update().get(pk=old.user_id)
                if not user.active_session_id or str(user.active_session_id) != str(old.session_id or ""):
                    RefreshTokenRecord.objects.filter(family=old.family).update(
                        revoked_at=timezone.now()
                    )
                    error = True
                else:
                    old.revoked_at = timezone.now()
                    old.save(update_fields=["revoked_at"])
                    fresh = secrets.token_urlsafe(48)
                    RefreshTokenRecord.objects.create(
                        user=old.user,
                        token_hash=hashlib.sha256(fresh.encode()).hexdigest(),
                        family=old.family,
                        session_id=old.session_id,
                        expires_at=timezone.now() + timedelta(days=30),
                    )
                    session_id = str(user.active_session_id)
        if error:
            raise Conflict("رمز التجديد غير صالح")
        access_token = AccessToken.for_user(user)
        access_token["sid"] = session_id
        return Response(
            {
                "accessToken": str(access_token),
                "refreshToken": fresh,
                "user": UserSerializer(user).data,
            }
        )


class LogoutView(APIView):
    @extend_schema(request=RefreshTokenSerializer, responses={204: None})
    def post(self, request):
        serializer = RefreshTokenSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        raw = serializer.validated_data["refresh_token"]
        record = RefreshTokenRecord.objects.filter(
            token_hash=hashlib.sha256(raw.encode()).hexdigest(), user=request.user
        ).first()
        if record:
            RefreshTokenRecord.objects.filter(family=record.family).update(
                revoked_at=timezone.now()
            )
        token_sid = getattr(request, "auth", {}).get("sid") if request.auth else None
        if token_sid and str(request.user.active_session_id or "") == str(token_sid):
            request.user.active_session_id = None
            request.user.save(update_fields=["active_session_id"])
        return Response(status=204)


class MeView(APIView):
    @extend_schema(responses={200: MyProfileSerializer})
    def get(self, request):
        return Response(MyProfileSerializer(request.user).data)

    @extend_schema(request=ProfileSerializer, responses={200: UserSerializer})
    def patch(self, request):
        s = ProfileSerializer(request.user, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(UserSerializer(request.user).data)

    def delete(self, request):
        if request.user.role in (User.Role.ADMIN, User.Role.MANAGER):
            raise Conflict("لا يمكن حذف حساب إداري من هذه الصفحة")
        from consultations.models import Attachment
        from lawyers.models import LawyerProfile, LawyerService, LawOffice, OfficeEarning, OfficeWithdrawalRequest, PayoutProfile, WithdrawalRequest
        from notifications.models import DeviceToken, Notification

        user = request.user
        with transaction.atomic():
            AuditLog.objects.create(actor=user, action="account.personal_data_deleted", object_type="User", object_id=str(user.pk))
            RefreshTokenRecord.objects.filter(user=user).delete()
            Notification.objects.filter(user=user).delete()
            DeviceToken.objects.filter(user=user).delete()
            PayoutProfile.objects.filter(user=user).delete()
            WithdrawalRequest.objects.filter(lawyer=user).delete()
            LawyerService.objects.filter(lawyer=user).delete()
            profile = LawyerProfile.objects.filter(user=user).first()
            if profile:
                profile.office = None
                profile.bar_card_document = None
                profile.profile_image = None
                profile.save(update_fields=("office", "bar_card_document", "profile_image"))
                profile.delete()
            office = LawOffice.objects.filter(owner=user).first()
            if office:
                LawyerProfile.objects.filter(office=office).update(office=None)
                OfficeEarning.objects.filter(office=office).delete()
                OfficeWithdrawalRequest.objects.filter(office=office).delete()
                office.license_document = None
                office.save(update_fields=("license_document",))
                office.delete()
            from .models import IdentityProfile, RegistrationDocument
            IdentityProfile.objects.filter(user=user).delete()
            RegistrationDocument.objects.filter(user=user).delete()
            Attachment.objects.filter(uploader=user, consultation__isnull=True).delete()
            user.name = "حساب محذوف"
            user.bio = ""
            user.phone = None
            user.email = None
            user.profile_image = None
            user.is_active = False
            user.deleted_at = timezone.now()
            user.deactivated_at = timezone.now()
            user.deactivation_reason = "USER_REQUESTED_DELETION"
            user.active_session_id = None
            user.save(update_fields=("name", "bio", "phone", "email", "profile_image", "is_active", "deleted_at", "deactivated_at", "deactivation_reason", "active_session_id"))
        return Response(status=204)


class ReactivateAccountView(APIView):
    def post(self, request):
        if request.user.deleted_at:
            raise Conflict("هذا الحساب محذوف ولا يمكن إعادة تفعيله")
        request.user.is_active = True
        request.user.needs_data_review = False
        request.user.deactivated_at = None
        request.user.deactivation_reason = ""
        request.user.save(update_fields=("is_active", "needs_data_review", "deactivated_at", "deactivation_reason"))
        AuditLog.objects.create(actor=request.user, action="account.reactivated_after_review", object_type="User", object_id=str(request.user.pk))
        return Response(UserSerializer(request.user).data)


class EmailOTPRequestView(APIView):
    throttle_classes = []

    def post(self, request):
        from rest_framework.exceptions import ValidationError

        serializer = OTPRequestSerializer(data={"identity": request.data.get("email", "")})
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["identity"]
        if "@" not in email:
            raise ValidationError({"email": "أدخل بريدًا إلكترونيًا صالحًا."})
        if User.objects.filter(email__iexact=email).exclude(pk=request.user.pk).exists():
            raise Conflict("هذا البريد الإلكتروني مرتبط بحساب آخر.")
        from .otp import ConsoleOTPProvider, EmailOTPProvider

        email_provider = ConsoleOTPProvider() if settings.DEBUG and not settings.EMAIL_HOST else EmailOTPProvider()
        request_otp(email, provider=email_provider)
        return Response({"message": "أرسلنا رمز التحقق إلى بريدك الإلكتروني."}, status=202)


class EmailOTPVerifyView(APIView):
    def post(self, request):
        from django.db import IntegrityError, transaction
        from rest_framework.exceptions import ValidationError

        serializer = OTPVerifySerializer(data={"identity": request.data.get("email", ""), "code": request.data.get("code", "")})
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["identity"]
        if "@" not in email:
            raise ValidationError({"email": "أدخل بريدًا إلكترونيًا صالحًا."})
        if not verify_otp(email, serializer.validated_data["code"]):
            raise Conflict("رمز التحقق غير صالح أو منتهي")
        if User.objects.filter(email__iexact=email).exclude(pk=request.user.pk).exists():
            raise Conflict("هذا البريد الإلكتروني مرتبط بحساب آخر.")
        request.user.email = email
        request.user.email_verified_at = timezone.now()
        try:
            with transaction.atomic():
                request.user.save(update_fields=["email", "email_verified_at"])
        except IntegrityError as exc:
            raise Conflict("هذا البريد الإلكتروني مرتبط بحساب آخر.") from exc
        return Response(UserSerializer(request.user).data)


class PhoneOTPRequestView(APIView):
    throttle_classes = []

    def post(self, request):
        from rest_framework.exceptions import ValidationError
        from .otp import ConsoleOTPProvider, SMSOTPProvider

        raw_phone = str(request.data.get("phone", "")).translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
        serializer = OTPRequestSerializer(data={"identity": raw_phone})
        serializer.is_valid(raise_exception=True)
        phone = serializer.validated_data["identity"]
        if "@" in phone:
            raise ValidationError({"phone": "أدخل رقم هاتف مصرياً صحيحاً."})
        if User.objects.filter(phone=phone).exclude(pk=request.user.pk).exists():
            raise Conflict("رقم الهاتف مرتبط بحساب آخر.")
        sms_provider = ConsoleOTPProvider() if settings.DEBUG and not settings.SMS_PROVIDER_URL else SMSOTPProvider()
        request_otp(phone, provider=sms_provider)
        return Response({"message": "أرسلنا رمز التحقق إلى رقم الهاتف الجديد."}, status=202)


class PhoneOTPVerifyView(APIView):
    def post(self, request):
        from django.db import IntegrityError, transaction
        from rest_framework.exceptions import ValidationError
        from lawyers.models import LawOffice, LawyerProfile
        from .models import IdentityProfile

        raw_phone = str(request.data.get("phone", "")).translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
        serializer = OTPVerifySerializer(data={"identity": raw_phone, "code": request.data.get("code", "")})
        serializer.is_valid(raise_exception=True)
        phone = serializer.validated_data["identity"]
        if "@" in phone:
            raise ValidationError({"phone": "أدخل رقم هاتف مصرياً صحيحاً."})
        if not verify_otp(phone, serializer.validated_data["code"]):
            raise Conflict("رمز التحقق غير صالح أو منتهي")
        if User.objects.filter(phone=phone).exclude(pk=request.user.pk).exists():
            raise Conflict("رقم الهاتف مرتبط بحساب آخر.")
        try:
            with transaction.atomic():
                user = User.objects.select_for_update().get(pk=request.user.pk)
                changed = user.phone != phone
                user.phone = phone
                user.phone_verified_at = timezone.now()
                user.save(update_fields=["phone", "phone_verified_at"])
                if changed:
                    IdentityProfile.objects.filter(user=user).update(verified_at=None, verified_by=None)
                    LawyerProfile.objects.filter(user=user).update(is_active=False, review_status=LawyerProfile.ReviewStatus.PENDING)
                    LawOffice.objects.filter(owner=user).update(is_active=False, is_approved=False)
                AuditLog.objects.create(actor=user, action="account.phone.verified", object_type="User", object_id=str(user.pk))
        except IntegrityError as exc:
            raise Conflict("رقم الهاتف مرتبط بحساب آخر.") from exc
        return Response(UserSerializer(user).data)
