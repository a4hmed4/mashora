from django.core.cache import cache
from django.utils import timezone
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework.exceptions import AuthenticationFailed


class LastSeenJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        session_id = validated_token.get("sid")
        if not session_id or str(user.active_session_id or "") != str(session_id):
            raise AuthenticationFailed("تم تسجيل الدخول إلى الحساب من جهاز آخر. سجل الدخول مرة أخرى.")
        if user.role == "LAWYER":
            try:
                if cache.add(f"lawyer-last-seen:{user.pk}", True, timeout=300):
                    from lawyers.models import LawyerProfile

                    LawyerProfile.objects.filter(user_id=user.pk).update(last_seen_at=timezone.now())
            except Exception:
                # Availability of presence tracking must not block API authentication.
                pass
        return user
