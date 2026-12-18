import hashlib
import secrets
import uuid
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import AccessToken

from core.exceptions import Conflict

from .models import RefreshTokenRecord, User
from .otp import request_otp, verify_otp
from .serializers import (
    AuthSessionSerializer,
    OTPRequestResponseSerializer,
    OTPRequestSerializer,
    OTPVerifySerializer,
    ProfileSerializer,
    RefreshTokenSerializer,
    UserSerializer,
)


class OTPRequestView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "otp"

    @extend_schema(request=OTPRequestSerializer, responses={202: OTPRequestResponseSerializer})
    def post(self, request):
        s = OTPRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        identity = s.validated_data["identity"]
        identity_hash = hashlib.sha256(identity.encode()).hexdigest()
        counter = f"otp-limit:v2:identity:{identity_hash}"
        if cache.add(counter, 1, timeout=3600):
            requests_this_hour = 1
        else:
            requests_this_hour = cache.incr(counter)
        if requests_this_hour > settings.OTP_REQUESTS_PER_HOUR:
            from rest_framework.exceptions import Throttled

            raise Throttled(detail="وصلت للحد الأقصى لطلب رموز التحقق خلال الساعة")
        request_otp(identity)
        return Response({"message": "إذا كانت البيانات صالحة فسيصلك رمز التحقق"}, status=202)


class OTPVerifyView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "otp"

    @extend_schema(request=OTPVerifySerializer, responses={200: AuthSessionSerializer})
    def post(self, request):
        s = OTPVerifySerializer(data=request.data)
        s.is_valid(raise_exception=True)
        ident = s.validated_data["identity"]
        if not verify_otp(ident, s.validated_data["code"]):
            raise Conflict("رمز التحقق غير صالح أو منتهي")
        lookup = {"email": ident} if "@" in ident else {"phone": ident}
        user, _ = User.objects.get_or_create(
            **lookup, defaults={"role": "CLIENT", "is_active": True}
        )
        verified_field = "email_verified_at" if "@" in ident else "phone_verified_at"
        setattr(user, verified_field, timezone.now())
        user.last_login = timezone.now()
        user.save(update_fields=[verified_field, "last_login"])
        if not user.is_active:
            raise Conflict("رمز التحقق غير صالح أو منتهي")
        access = str(AccessToken.for_user(user))
        opaque = secrets.token_urlsafe(48)
        family = uuid.uuid4()
        RefreshTokenRecord.objects.create(
            user=user,
            token_hash=hashlib.sha256(opaque.encode()).hexdigest(),
            family=family,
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
                error = True
            else:
                old.revoked_at = timezone.now()
                old.save(update_fields=["revoked_at"])
                fresh = secrets.token_urlsafe(48)
                RefreshTokenRecord.objects.create(
                    user=old.user,
                    token_hash=hashlib.sha256(fresh.encode()).hexdigest(),
                    family=old.family,
                    expires_at=timezone.now() + timedelta(days=30),
                )
                user = old.user
        if error:
            raise Conflict("رمز التجديد غير صالح")
        return Response(
            {
                "accessToken": str(AccessToken.for_user(user)),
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
        return Response(status=204)


class MeView(APIView):
    @extend_schema(responses={200: UserSerializer})
    def get(self, request):
        return Response(UserSerializer(request.user).data)

    @extend_schema(request=ProfileSerializer, responses={200: UserSerializer})
    def patch(self, request):
        s = ProfileSerializer(request.user, data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(UserSerializer(request.user).data)
