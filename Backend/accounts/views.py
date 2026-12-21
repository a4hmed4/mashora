import hashlib
import secrets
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
)


class OTPRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = []

    @extend_schema(request=OTPRequestSerializer, responses={202: OTPRequestResponseSerializer})
    def post(self, request):
        s = OTPRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        identity = s.validated_data["identity"]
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
        with transaction.atomic():
            user, _ = User.objects.select_for_update().get_or_create(
                **lookup, defaults={"role": "CLIENT", "is_active": True}
            )
            if not user.is_active:
                raise Conflict("رمز التحقق غير صالح أو منتهي")
            verified_field = "email_verified_at" if "@" in ident else "phone_verified_at"
            setattr(user, verified_field, timezone.now())
            user.last_login = timezone.now()
            user.active_session_id = uuid.uuid4()
            user.save(update_fields=[verified_field, "last_login", "active_session_id"])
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
