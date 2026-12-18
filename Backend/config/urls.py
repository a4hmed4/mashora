from django.contrib import admin
from django.core.cache import cache
from django.db import connection
from django.http import JsonResponse
from django.urls import path
from django.views.decorators.http import require_GET
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.permissions import AllowAny

from accounts.views import LogoutView, MeView, OTPRequestView, OTPVerifyView, RefreshView
from accounts.registration_views import (
    AccountRegistrationView,
    LawOfficeActivateLawyerView,
    LawOfficeLawyersView,
    RegistrationOCRView,
)
from adminapi.views import (
    AdminConsultations,
    LawOfficeApproval,
    LawOffices,
    LawyerActivate,
    Lawyers,
    Refund,
    Stats,
    Transactions,
)
from chat.views import MessageEndpoint
from consultations.views import (
    AcceptView,
    CancelView,
    CompleteView,
    CreateView,
    DetailView,
    LawyerFeed,
    LawyerMine,
    MineView,
    RatingView,
)
from core.exceptions import bad_request, forbidden, not_found, server_error
from notifications.views import Device, Notifications
from lawyers.views import LawyerEarningsView, LawyerProfileConsultations, LawyerProfileView, LawyerWithdrawalListCreateView
from payments.views import MockPay, PaymentStatus, StartPayment, Webhook
from uploads.views import ConfirmUpload, DownloadView, PresignView


@require_GET
def health(request):
    return JsonResponse({"status": "ok"})


@require_GET
def readiness(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        cache.set("mashora:readyz", "1", timeout=10)
        if cache.get("mashora:readyz") != "1":
            raise RuntimeError("Redis cache unavailable")
    except Exception:
        return JsonResponse({"status": "not_ready"}, status=503)
    return JsonResponse({"status": "ready"})


urlpatterns = [
    path("admin/", admin.site.urls),
    path("healthz", health),
    path("readyz", readiness),
    path("api/v1/auth/otp/request", OTPRequestView.as_view()),
    path("api/v1/auth/otp/verify", OTPVerifyView.as_view()),
    path("api/v1/auth/register", AccountRegistrationView.as_view()),
    path("api/v1/auth/register/identity-ocr", RegistrationOCRView.as_view()),
    path("api/v1/auth/refresh", RefreshView.as_view()),
    path("api/v1/auth/logout", LogoutView.as_view()),
    path("api/v1/me", MeView.as_view()),
    path("api/v1/consultations", CreateView.as_view()),
    path("api/v1/consultations/mine", MineView.as_view()),
    path("api/v1/consultations/<uuid:pk>", DetailView.as_view()),
    path("api/v1/consultations/<uuid:pk>/cancel", CancelView.as_view()),
    path("api/v1/consultations/<uuid:pk>/payments", StartPayment.as_view()),
    path("api/v1/consultations/<uuid:pk>/payment-status", PaymentStatus.as_view()),
    path("api/v1/consultations/<uuid:pk>/rating", RatingView.as_view()),
    path("api/v1/consultations/<uuid:pk>/messages", MessageEndpoint.as_view()),
    path("api/v1/lawyer/feed", LawyerFeed.as_view()),
    path("api/v1/lawyer/profile", LawyerProfileView.as_view()),
    path("api/v1/lawyer/profile/consultations", LawyerProfileConsultations.as_view()),
    path("api/v1/lawyer/earnings", LawyerEarningsView.as_view()),
    path("api/v1/lawyer/withdrawals", LawyerWithdrawalListCreateView.as_view()),
    path("api/v1/lawyer/consultations/mine", LawyerMine.as_view()),
    path("api/v1/lawyer/consultations/<uuid:pk>/accept", AcceptView.as_view()),
    path("api/v1/law-office/lawyers", LawOfficeLawyersView.as_view()),
    path(
        "api/v1/law-office/lawyers/<uuid:pk>/activate",
        LawOfficeActivateLawyerView.as_view(),
    ),
    path("api/v1/consultations/<uuid:pk>/complete", CompleteView.as_view()),
    path("api/v1/uploads/presign", PresignView.as_view()),
    path("api/v1/uploads/<int:pk>/confirm", ConfirmUpload.as_view()),
    path("api/v1/uploads/<int:pk>/download", DownloadView.as_view()),
    path("api/v1/webhooks/payments", Webhook.as_view()),
    path("api/v1/dev/mock-pay/<str:ref>", MockPay.as_view()),
    path("api/v1/admin/stats", Stats.as_view()),
    path("api/v1/admin/lawyers", Lawyers.as_view()),
    path("api/v1/admin/lawyers/<uuid:pk>", LawyerActivate.as_view()),
    path("api/v1/admin/law-offices", LawOffices.as_view()),
    path("api/v1/admin/law-offices/<uuid:pk>", LawOfficeApproval.as_view()),
    path("api/v1/admin/consultations", AdminConsultations.as_view()),
    path("api/v1/admin/transactions", Transactions.as_view()),
    path("api/v1/admin/payments/<int:pk>/refund", Refund.as_view()),
    path("api/v1/devices", Device.as_view()),
    path("api/v1/notifications", Notifications.as_view()),
    path(
        "api/v1/mashoraapi.yaml",
        SpectacularAPIView.as_view(permission_classes=[AllowAny]),
        name="schema",
    ),
    path(
        "api/v1/openapi.yaml",
        SpectacularAPIView.as_view(permission_classes=[AllowAny]),
        name="schema-legacy",
    ),
    path(
        "api/v1/docs",
        SpectacularSwaggerView.as_view(url_name="schema", permission_classes=[AllowAny]),
        name="swagger-ui",
    ),
]

handler400 = bad_request
handler403 = forbidden
handler404 = not_found
handler500 = server_error
