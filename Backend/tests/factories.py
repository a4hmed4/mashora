import factory

from accounts.models import User
from consultations.models import Consultation
from lawyers.models import LawyerProfile


class UserFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = User

    phone = factory.Sequence(lambda n: f"011{n:08d}")
    name = factory.Faker("name")
    role = User.Role.CLIENT


class LawyerFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = LawyerProfile

    user = factory.SubFactory(UserFactory, role=User.Role.LAWYER)
    specialties = ["CIVIL"]
    bar_number = factory.Sequence(lambda n: f"TEST-BAR-{n}")
    is_active = True


class ConsultationFactory(factory.django.DjangoModelFactory):
    class Meta:
        model = Consultation

    client = factory.SubFactory(UserFactory)
    specialty = "CIVIL"
    title = "استشارة تجريبية"
    description = "تفاصيل قانونية تجريبية"
