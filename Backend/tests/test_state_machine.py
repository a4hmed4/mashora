import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from consultations.models import Consultation
from consultations.services import transition
from core.exceptions import Conflict


@pytest.mark.django_db
def test_illegal_transition_is_rejected():
    user = get_user_model().objects.create_user(phone="01111111111")
    c = Consultation.objects.create(
        client=user, specialty="CIVIL", title="طلب", description="نص", status="AVAILABLE"
    )
    with pytest.raises(Conflict):
        transition(c, "ACTIVE")


@pytest.mark.django_db
def test_client_cannot_read_another_clients_consultation():
    a = get_user_model().objects.create_user(phone="01111111111")
    b = get_user_model().objects.create_user(phone="01111111112")
    c = Consultation.objects.create(client=a, specialty="CIVIL", title="طلب", description="نص")
    api = APIClient()
    api.force_authenticate(b)
    response = api.get(f"/api/v1/consultations/{c.pk}")
    assert response.status_code == 403
    assert set(response.json()) == {"error"}


@pytest.mark.django_db
@pytest.mark.parametrize("role", ["MANAGER", "ADMIN"])
def test_staff_roles_can_read_consultation(role):
    client = get_user_model().objects.create_user(phone="01111111111")
    staff = get_user_model().objects.create_user(phone="01111111112", role=role)
    c = Consultation.objects.create(client=client, specialty="CIVIL", title="طلب", description="نص")
    api = APIClient()
    api.force_authenticate(staff)
    assert api.get(f"/api/v1/consultations/{c.pk}").status_code == 200


@pytest.mark.django_db
def test_unassigned_lawyer_cannot_read_consultation():
    client = get_user_model().objects.create_user(phone="01111111111")
    lawyer = get_user_model().objects.create_user(phone="01011111111", role="LAWYER")
    c = Consultation.objects.create(client=client, specialty="CIVIL", title="طلب", description="نص")
    api = APIClient()
    api.force_authenticate(lawyer)
    assert api.get(f"/api/v1/consultations/{c.pk}").status_code == 403
