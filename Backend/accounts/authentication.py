from django.core.cache import cache
from django.utils import timezone
from rest_framework_simplejwt.authentication import JWTAuthentication


class LastSeenJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if user.role == "LAWYER":
            try:
                if cache.add(f"lawyer-last-seen:{user.pk}", True, timeout=300):
                    from lawyers.models import LawyerProfile

                    LawyerProfile.objects.filter(user_id=user.pk).update(last_seen_at=timezone.now())
            except Exception:
                # Availability of presence tracking must not block API authentication.
                pass
        return user
