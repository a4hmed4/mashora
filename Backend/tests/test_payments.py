import hashlib
import hmac

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from consultations.models import Consultation
from payments.models import Payment
from payments.providers import PaymobProvider


@pytest.mark.django_db
def test_mock_webhook_is_idempotent(settings):
    settings.DEBUG = True
    client = get_user_model().objects.create_user(phone="01111111111")
    lawyer = get_user_model().objects.create_user(phone="01011111111", role="LAWYER")
    c = Consultation.objects.create(
        client=client,
        lawyer=lawyer,
        specialty="CIVIL",
        title="طلب",
        description="نص",
        status="AWAITING_PAYMENT",
        price=120,
    )
    p = Payment.objects.create(
        consultation=c, amount=120, method="CARD", provider="mock", provider_ref="ref"
    )
    api = APIClient()
    assert api.post("/api/v1/dev/mock-pay/ref", format="json").status_code == 200
    p.refresh_from_db()
    c.refresh_from_db()
    assert p.status == "PAID" and c.status == "ACTIVE"
    response = api.post("/api/v1/dev/mock-pay/ref", format="json")
    assert response.json()["duplicate"] is True


@pytest.mark.django_db
def test_bad_webhook_signature_is_rejected(settings):
    settings.DEBUG = False
    settings.PAYMENT_PROVIDER = "paymob"
    settings.PAYMOB_HMAC_SECRET = "configured-test-secret"
    api = APIClient()
    response = api.post(
        "/api/v1/webhooks/payments",
        {"obj": {"success": True}},
        format="json",
        HTTP_HMAC="incorrect",
    )
    assert response.status_code == 403


def test_paymob_hmac_uses_ordered_nested_values_and_lowercase_booleans(settings):
    settings.PAYMOB_HMAC_SECRET = "test-secret"
    obj = {
        "amount_cents": 12000,
        "created_at": "2026-01-01T00:00:00.000000",
        "currency": "EGP",
        "error_occured": False,
        "has_parent_transaction": False,
        "id": 1234,
        "integration_id": 55,
        "is_3d_secure": True,
        "is_auth": True,
        "is_capture": True,
        "is_refunded": False,
        "is_standalone_payment": True,
        "is_voided": False,
        "order": {"id": 9876},
        "owner": 1,
        "pending": False,
        "source_data": {"pan": "2345", "sub_type": "card", "type": "card"},
        "success": True,
    }
    fields = PaymobProvider.hmac_fields
    from payments.providers import _hmac_value, _nested

    signed = "".join(_hmac_value(_nested(obj, field)) for field in fields)
    signature = hmac.new(
        settings.PAYMOB_HMAC_SECRET.encode(), signed.encode(), hashlib.sha512
    ).hexdigest()
    assert PaymobProvider().verify_signature({"obj": obj}, signature)
    assert not PaymobProvider().verify_signature({"obj": obj}, signature.upper())
