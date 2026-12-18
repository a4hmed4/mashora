import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from lawyers.models import LawyerProfile


def test_swagger_and_schema_are_public_for_mobile_integration():
    api = APIClient()
    docs = api.get("/api/v1/docs")
    schema = api.get("/api/v1/mashoraapi.yaml")
    legacy_schema = api.get("/api/v1/openapi.yaml")
    assert docs.status_code == 200
    assert schema.status_code == 200
    assert legacy_schema.status_code == 200
    assert "title: mashoraapi" in schema.content.decode()
    assert "/api/v1/consultations" in schema.content.decode()


@pytest.mark.django_db
def test_consultation_api_flow_from_request_to_rating(settings):
    settings.DEBUG = True
    settings.PAYMENT_PROVIDER = "mock"
    User = get_user_model()
    client_user = User.objects.create_user(phone="01123456789", name="عميل تجريبي")
    lawyer = User.objects.create_user(
        phone="01023456789", name="أ. هبة عبد الرحمن", role=User.Role.LAWYER
    )
    LawyerProfile.objects.create(
        user=lawyer,
        bar_number="EG-API-TEST-01",
        specialties=["CIVIL"],
        is_active=True,
    )
    api = APIClient()

    api.force_authenticate(client_user)
    created = api.post(
        "/api/v1/consultations",
        {
            "specialty": "CIVIL",
            "title": "مراجعة عقد",
            "description": "أحتاج مراجعة عقد إيجار.",
        },
        format="json",
    )
    assert created.status_code == 201
    consultation_id = created.json()["id"]
    assert created.json()["status"] == "AVAILABLE"
    assert created.json()["publicNumber"] >= 1000

    api.force_authenticate(lawyer)
    accepted = api.post(
        f"/api/v1/lawyer/consultations/{consultation_id}/accept",
        {"price": 1200},
        format="json",
    )
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "AWAITING_PAYMENT"

    api.force_authenticate(client_user)
    payment = api.post(
        f"/api/v1/consultations/{consultation_id}/payments",
        {"method": "CARD"},
        format="json",
    )
    assert payment.status_code == 201
    assert payment.json()["checkoutUrl"].startswith("/api/v1/dev/mock-pay/")
    provider_ref = payment.json()["providerRef"]
    paid = api.post(f"/api/v1/dev/mock-pay/{provider_ref}", format="json")
    assert paid.status_code == 200
    assert (
        api.get(f"/api/v1/consultations/{consultation_id}/payment-status").json()[
            "consultationStatus"
        ]
        == "ACTIVE"
    )

    message = api.post(
        f"/api/v1/consultations/{consultation_id}/messages",
        {"text": "أرسلت المستندات المطلوبة."},
        format="json",
    )
    assert message.status_code == 201
    assert message.json()["text"] == "أرسلت المستندات المطلوبة."

    api.force_authenticate(lawyer)
    completed = api.post(f"/api/v1/consultations/{consultation_id}/complete")
    assert completed.status_code == 200
    assert completed.json()["status"] == "COMPLETED"

    api.force_authenticate(client_user)
    rating = api.post(
        f"/api/v1/consultations/{consultation_id}/rating",
        {"stars": 5, "comment": "تجربة جيدة"},
        format="json",
    )
    assert rating.status_code == 201
    assert rating.json() == {"stars": 5, "comment": "تجربة جيدة"}
