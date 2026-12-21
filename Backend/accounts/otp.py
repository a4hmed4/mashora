import hashlib
import hmac
import json
import secrets
import urllib.request
import uuid

from django.conf import settings
from django.core.cache import cache
from django.core.mail import send_mail


class OTPProvider:
    def send(self, identity, code):
        raise NotImplementedError


class ConsoleOTPProvider(OTPProvider):
    def send(self, identity, code):
        print(f"Mashora development OTP: {code}")


class EmailOTPProvider(OTPProvider):
    def send(self, identity, code):
        if "@" not in identity:
            raise ValueError("Email OTP provider only supports email identities")
        send_mail(
            "رمز تسجيل الدخول إلى مشوري",
            f"رمزك: {code}",
            settings.DEFAULT_FROM_EMAIL,
            [identity],
            fail_silently=False,
        )


class SMSOTPProvider(OTPProvider):
    def send(self, identity, code):
        if "@" in identity:
            raise ValueError("SMS OTP provider only supports phone identities")
        request = urllib.request.Request(
            settings.SMS_PROVIDER_URL,
            data=json.dumps(
                {"to": identity, "message": f"رمز تسجيل الدخول إلى مشوري: {code}"}
            ).encode(),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {settings.SMS_PROVIDER_TOKEN}",
            },
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=15) as response:
            if response.status >= 400:
                raise RuntimeError("تعذر إرسال رمز التحقق")


def key(identity):
    return "mashora:otp:" + hashlib.sha256(identity.encode()).hexdigest()


def attempts_key(identity, version):
    return key(identity) + f":{version}:attempts"


def used_key(identity, version):
    return key(identity) + f":{version}:used"


def request_otp(identity, provider=None):
    # Store only a keyed digest and enforce a maximum of five verification attempts.
    code = f"{secrets.randbelow(1_000_000):06d}"
    version = uuid.uuid4().hex
    digest = hmac.new(
        settings.OTP_PEPPER.encode() or settings.SECRET_KEY.encode(), code.encode(), hashlib.sha256
    ).hexdigest()
    cache.set(key(identity), {"digest": digest, "version": version}, timeout=300)
    cache.set(attempts_key(identity, version), 0, timeout=300)
    if provider is None:
        if settings.OTP_PROVIDER == "console":
            provider = ConsoleOTPProvider()
        elif settings.OTP_PROVIDER == "email":
            provider = EmailOTPProvider()
        elif settings.OTP_PROVIDER == "sms":
            provider = SMSOTPProvider()
        elif settings.OTP_PROVIDER == "multi":
            provider = EmailOTPProvider() if "@" in identity else SMSOTPProvider()
        else:
            raise RuntimeError("Unknown OTP provider")
    try:
        provider.send(identity, code)
    except Exception:
        current = cache.get(key(identity))
        if current and current.get("version") == version:
            cache.delete_many([key(identity), attempts_key(identity, version)])
        raise


def verify_otp(identity, code):
    item = cache.get(key(identity))
    if not item:
        return False
    stored = item["digest"]
    version = item["version"]
    attempts_key_value = attempts_key(identity, version)
    if cache.add(attempts_key_value, 1, timeout=300):
        attempts = 1
    else:
        attempts = cache.incr(attempts_key_value)
    if attempts > 5:
        return False
    pepper = settings.OTP_PEPPER.encode() or settings.SECRET_KEY.encode()
    digest = hmac.new(pepper, code.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(stored, digest):
        return False
    if not cache.add(used_key(identity, version), 1, timeout=300):
        return False
    return True
