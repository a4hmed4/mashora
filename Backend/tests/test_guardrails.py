from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from consultations.models import Attachment, Consultation
from lawyers.models import LawyerProfile
from payments.models import Payment


@pytest.mark.django_db
def test_payment_after_deadline_expires_consultation(settings):
    settings.PAYMENT_PROVIDER = "mock"
    settings.DEBUG = True
    User = get_user_model()
    client_user = User.objects.create_user(phone="01165432101")
    lawyer = User.objects.create_user(phone="01065432101", role=User.Role.LAWYER)
    c = Consultation.objects.create(
        client=client_user,
        lawyer=lawyer,
        specialty="CIVIL",
        title="استشارة",
        description="وصف",
        status="AWAITING_PAYMENT",
        price=300,
        payment_deadline=timezone.now() - timedelta(seconds=1),
    )
    api = APIClient()
    api.force_authenticate(client_user)

    response = api.post(f"/api/v1/consultations/{c.pk}/payments", {"method": "CARD"}, format="json")

    c.refresh_from_db()
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "PAYMENT_DEADLINE_EXPIRED"
    assert c.status == Consultation.Status.EXPIRED
    assert not Payment.objects.filter(consultation=c).exists()


@pytest.mark.django_db
def test_chat_requires_participant_and_active_state():
    User = get_user_model()
    client_user = User.objects.create_user(phone="01165432102")
    lawyer = User.objects.create_user(phone="01065432102", role=User.Role.LAWYER)
    stranger = User.objects.create_user(phone="01165432103")
    c = Consultation.objects.create(
        client=client_user,
        lawyer=lawyer,
        specialty="CIVIL",
        title="استشارة",
        description="وصف",
        status="COMPLETED",
        price=300,
    )
    api = APIClient()
    api.force_authenticate(stranger)
    assert api.get(f"/api/v1/consultations/{c.pk}/messages").status_code == 403

    api.force_authenticate(client_user)
    assert api.get(f"/api/v1/consultations/{c.pk}/messages").status_code == 200
    response = api.post(f"/api/v1/consultations/{c.pk}/messages", {"text": "رسالة"}, format="json")
    assert response.status_code == 403


@pytest.mark.django_db
def test_consultation_file_download_requires_participant():
    User = get_user_model()
    client_user = User.objects.create_user(phone="01165432104")
    lawyer = User.objects.create_user(phone="01065432104", role=User.Role.LAWYER)
    stranger = User.objects.create_user(phone="01165432105")
    c = Consultation.objects.create(
        client=client_user,
        lawyer=lawyer,
        specialty="CIVIL",
        title="استشارة",
        description="وصف",
        status="ACTIVE",
        price=300,
    )
    attachment = Attachment.objects.create(
        consultation=c,
        uploader=client_user,
        kind="PDF",
        file_name="contract.pdf",
        size_bytes=100,
        mime_type="application/pdf",
        storage_key="private/contract.pdf",
        verified_at=timezone.now(),
    )
    api = APIClient()
    api.force_authenticate(stranger)
    response = api.get(f"/api/v1/uploads/{attachment.pk}/download")
    assert response.status_code == 403


@pytest.mark.django_db
def test_lawyer_cannot_accept_outside_specialty():
    User = get_user_model()
    client_user = User.objects.create_user(phone="01165432106")
    lawyer = User.objects.create_user(phone="01065432106", role=User.Role.LAWYER)
    LawyerProfile.objects.create(
        user=lawyer,
        bar_number="EG-GUARDRAIL-01",
        specialties=["FAMILY"],
        is_active=True,
    )
    c = Consultation.objects.create(
        client=client_user,
        specialty="CIVIL",
        title="استشارة",
        description="وصف",
    )
    api = APIClient()
    api.force_authenticate(lawyer)
    response = api.post(
        f"/api/v1/lawyer/consultations/{c.pk}/accept", {"price": 300}, format="json"
    )
    c.refresh_from_db()
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "LAWYER_SPECIALTY_MISMATCH"
    assert c.status == Consultation.Status.AVAILABLE
