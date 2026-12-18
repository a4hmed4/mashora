import pytest
from django.core.cache import cache

from accounts.otp import request_otp, verify_otp


class CapturingProvider:
    code = ""

    def send(self, identity, code):
        self.code = code


@pytest.mark.django_db
def test_otp_attempt_limit():
    provider = CapturingProvider()
    identity = "01100000001"
    request_otp(identity, provider)
    for _ in range(5):
        assert not verify_otp(identity, "000000" if provider.code != "000000" else "000001")
    assert not verify_otp(identity, provider.code)
    cache.clear()
