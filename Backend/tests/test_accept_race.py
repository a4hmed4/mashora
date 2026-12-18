from concurrent.futures import ThreadPoolExecutor

import pytest
from django.contrib.auth import get_user_model
from django.db import close_old_connections

from consultations.models import Consultation
from consultations.services import accept_consultation
from core.exceptions import Conflict
from lawyers.models import LawyerProfile


@pytest.mark.django_db(transaction=True)
def test_only_one_lawyer_can_accept_same_consultation():
    User = get_user_model()
    client = User.objects.create_user(phone="01111111111")
    lawyers = [User.objects.create_user(phone=f"0101111110{i}", role="LAWYER") for i in (1, 2)]
    for index, lawyer in enumerate(lawyers, start=1):
        LawyerProfile.objects.create(
            user=lawyer,
            bar_number=f"EG-RACE-{index}",
            specialties=["CIVIL"],
            is_active=True,
        )
    consultation = Consultation.objects.create(
        client=client, specialty="CIVIL", title="طلب", description="نص"
    )

    def accept(lawyer):
        close_old_connections()
        try:
            try:
                accept_consultation(consultation.pk, lawyer, 1200)
                return "accepted"
            except Conflict:
                return "conflict"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(accept, lawyers))
    assert sorted(results) == ["accepted", "conflict"]
