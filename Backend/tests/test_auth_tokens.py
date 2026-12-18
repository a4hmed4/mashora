import hashlib
import uuid
from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import RefreshTokenRecord


@pytest.mark.django_db
def test_reusing_rotated_refresh_token_revokes_token_family():
    user = get_user_model().objects.create_user(phone="01100000001")
    original = "opaque-original-refresh-token"
    record = RefreshTokenRecord.objects.create(
        user=user,
        token_hash=hashlib.sha256(original.encode()).hexdigest(),
        family=uuid.uuid4(),
        expires_at=timezone.now() + timedelta(days=30),
    )
    client = APIClient()
    first = client.post("/api/v1/auth/refresh", {"refreshToken": original}, format="json")
    assert first.status_code == 200
    rotated = first.json()["refreshToken"]
    reused = client.post("/api/v1/auth/refresh", {"refreshToken": original}, format="json")
    assert reused.status_code == 409
    rejected = client.post("/api/v1/auth/refresh", {"refreshToken": rotated}, format="json")
    assert rejected.status_code == 409
    record.refresh_from_db()
    assert record.revoked_at is not None
