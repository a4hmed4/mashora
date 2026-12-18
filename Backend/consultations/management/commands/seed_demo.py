from datetime import timedelta

from django.core.management.base import BaseCommand
from django.db import connection
from django.utils import timezone

from accounts.models import User
from chat.models import Message
from consultations.models import Consultation, Specialty
from lawyers.models import LawyerProfile


class Command(BaseCommand):
    help = "إنشاء بيانات عربية تجريبية لمنصة مشوري"

    def handle(self, *args, **kwargs):
        if connection.vendor == "postgresql":
            with connection.cursor() as c:
                c.execute(
                    "CREATE SEQUENCE IF NOT EXISTS consultation_public_number_seq START WITH 1000"
                )
        lawyers = []
        for phone, name, specialty, bar in [
            ("01000000001", "أ. هبة عبد الرحمن", "CIVIL", "DEMO-001"),
            ("01000000002", "أ. محمود السيد", "FAMILY", "DEMO-002"),
            ("01000000003", "أ. طارق فؤاد", "CRIMINAL", "DEMO-003"),
        ]:
            u, _ = User.objects.get_or_create(
                phone=phone, defaults={"name": name, "role": "LAWYER"}
            )
            p, _ = LawyerProfile.objects.get_or_create(
                user=u, defaults={"specialties": [specialty], "bar_number": bar, "is_active": True}
            )
            p.is_active = True
            p.save()
            lawyers.append(u)
        client, _ = User.objects.get_or_create(
            phone="01100000001", defaults={"name": "مريم أحمد", "role": "CLIENT"}
        )
        statuses = [
            "AVAILABLE",
            "LOCKED",
            "AWAITING_PAYMENT",
            "ACTIVE",
            "COMPLETED",
            "EXPIRED",
            "CANCELLED",
        ]
        for index, st in enumerate(statuses):
            num = (
                1042
                if st == "AWAITING_PAYMENT"
                else 1038
                if st == "ACTIVE"
                else 1031
                if st == "COMPLETED"
                else None
            )
            c = Consultation.objects.filter(public_number=num).first() if num else None
            if not c:
                now = timezone.now()
                c = Consultation(
                    client=client,
                    lawyer=lawyers[index % 3] if st != "AVAILABLE" else None,
                    specialty=Specialty.choices[index % len(Specialty.choices)][0],
                    title=["استشارة قانونية", "مراجعة عقد", "نزاع أسري", "قضية مدنية"][index % 4],
                    description="أحتاج إلى استشارة قانونية بشأن حقوقي وإجراءات القضية.",
                    status=st,
                    price=1200 if st != "AVAILABLE" else None,
                    public_number=num,
                    payment_deadline=now + timedelta(hours=24)
                    if st == "AWAITING_PAYMENT"
                    else None,
                    locked_at=now
                    if st in ("LOCKED", "AWAITING_PAYMENT", "ACTIVE", "COMPLETED")
                    else None,
                    paid_at=now if st in ("ACTIVE", "COMPLETED") else None,
                    completed_at=now if st == "COMPLETED" else None,
                )
                c.save()
            if st in ("ACTIVE", "COMPLETED") and not c.messages.exists():
                Message.objects.create(
                    consultation=c,
                    sender=client,
                    text="مرحباً، أرجو مراجعة المستندات وإرشادي إلى الخطوات التالية.",
                )
        if connection.vendor == "postgresql":
            maximum = (
                Consultation.objects.order_by("-public_number")
                .values_list("public_number", flat=True)
                .first()
                or 999
            )
            with connection.cursor() as c:
                c.execute("SELECT setval('consultation_public_number_seq', %s, true)", [maximum])
        self.stdout.write(self.style.SUCCESS("تم إنشاء البيانات التجريبية"))
