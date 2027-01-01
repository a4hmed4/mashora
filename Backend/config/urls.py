from django.contrib import admin
from django.core.cache import cache
from django.db import connection
from django.http import JsonResponse
from django.urls import path
from django.views.decorators.http import require_GET
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.permissions import AllowAny

from accounts.views import EmailOTPRequestView, EmailOTPVerifyView, GoogleLoginView, LogoutView, MeView, OTPRequestView, OTPVerifyView, PhoneOTPRequestView, PhoneOTPVerifyView, RefreshView, ReactivateAccountView
from accounts.registration_views import (
    AccountRegistrationView,
    LawOfficeActivateLawyerView,
    LawOfficeLawyersView,
    LawOfficeRemoveLawyerView,
    RegistrationOCRView,
    VerificationSubmissionView,
)
from adminapi.views import (
    AdminSystemHealth,
    AdminLawOfficeReport,
    AdminRequestVerificationResubmission,
    AdminConsultations,
    AdminConsultationAction,
    AdminAnalytics,
    AdminAuditLog,
    AdminUserDetail,
    PlatformWithdrawalAction,
    AdminFinance,
    AdminReport,
    AdminLawyerServices,
    AdminFinanceAction,
    AdminVerifications,
    AdminUsers,
    LawOfficeApproval,
    LawOffices,
    LawyerActivate,
    Lawyers,
    Refund,
    Stats,
    Transactions,
    PaymentDetail,
)
from chat.views import (
    MessageEndpoint,
    ProfessionalConversationList,
    ProfessionalConversationMessages,
    ProfessionalDirectory,
    UnreadConversations,
)
from consultations.views import (
    AcceptView,
    CancelView,
    CompleteView,
    CreateView,
    DetailView,
    LawyerFeed,
    ConsultationOffersView,
    AcceptOfferView,
    RejectOfferView,
    ConsultationBudgetView,
    LawyerMine,
    MineView,
    RatingView,
    RevisionUpdateView,
)
from core.exceptions import bad_request, forbidden, not_found, server_error
from notifications.views import Device, NotificationReadAll, NotificationUnreadCount, Notifications
from lawyers.views import (
    LawyerEarningsView,
    LawyerProfileConsultations,
    LawyerProfileView,
    LawyerWithdrawalListCreateView,
    LawOfficeDashboard,
    OfficeEarningsView,
    OfficeLawyerFeed,
    OfficeLawyerConsultations,
    OfficeLawyerAccept,
    OfficeLawyerComplete,
    OfficeWithdrawalListCreateView,
    LawyerServiceManagement,
    LawyerServiceManagementDetail,
    PayoutDetailsView,
    PublicLawyerServiceDetail,
    PublicLawyerServices,
    OfficeServiceManagement,
    OfficeServiceManagementDetail,
    LawyerCalendarView,
    LawyerCalendarEventDetail,
)
from payments.views import ClientPayments, MockPay, PaymentStatus, StartPayment, SubmitPaymentProof, Webhook
from uploads.views import ConfirmUpload, DirectUploadView, DownloadView, PresignView, ProfessionalFileRecordsView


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
    path("api/v1/auth/google", GoogleLoginView.as_view()),
    path("api/v1/auth/register", AccountRegistrationView.as_view()),
    path("api/v1/auth/register/identity-ocr", RegistrationOCRView.as_view()),
    path("api/v1/auth/refresh", RefreshView.as_view()),
    path("api/v1/auth/logout", LogoutView.as_view()),
    path("api/v1/me", MeView.as_view()),
    path("api/v1/me/reactivate", ReactivateAccountView.as_view()),
    path("api/v1/me/verification", VerificationSubmissionView.as_view()),
    path("api/v1/me/email/otp/request", EmailOTPRequestView.as_view()),
    path("api/v1/me/email/otp/verify", EmailOTPVerifyView.as_view()),
    path("api/v1/me/phone/otp/request", PhoneOTPRequestView.as_view()),
    path("api/v1/me/phone/otp/verify", PhoneOTPVerifyView.as_view()),
    path("api/v1/consultations", CreateView.as_view()),
    path("api/v1/consultations/mine", MineView.as_view()),
    path("api/v1/consultations/<uuid:pk>", DetailView.as_view()),
    path("api/v1/consultations/<uuid:pk>/cancel", CancelView.as_view()),
    path("api/v1/consultations/<uuid:pk>/revision", RevisionUpdateView.as_view()),
    path("api/v1/consultations/<uuid:pk>/payments", StartPayment.as_view()),
    path("api/v1/consultations/<uuid:pk>/payments/proof", SubmitPaymentProof.as_view()),
    path("api/v1/consultations/<uuid:pk>/payment-status", PaymentStatus.as_view()),
    path("api/v1/payments/mine", ClientPayments.as_view()),
    path("api/v1/consultations/<uuid:pk>/rating", RatingView.as_view()),
    path("api/v1/consultations/<uuid:pk>/messages", MessageEndpoint.as_view()),
    path("api/v1/consultations/<uuid:pk>/offers", ConsultationOffersView.as_view()),
    path("api/v1/consultations/<uuid:pk>/budget", ConsultationBudgetView.as_view()),
    path("api/v1/consultations/<uuid:pk>/offers/<int:offer_id>/accept", AcceptOfferView.as_view()),
    path("api/v1/consultations/<uuid:pk>/offers/<int:offer_id>/reject", RejectOfferView.as_view()),
    path("api/v1/chat/unread", UnreadConversations.as_view()),
    path("api/v1/professional-chat/directory", ProfessionalDirectory.as_view()),
    path("api/v1/professional-chat/conversations", ProfessionalConversationList.as_view()),
    path("api/v1/professional-chat/conversations/<uuid:pk>/messages", ProfessionalConversationMessages.as_view()),
    path("api/v1/lawyer/feed", LawyerFeed.as_view()),
    path("api/v1/lawyer/profile", LawyerProfileView.as_view()),
    path("api/v1/lawyer/profile/consultations", LawyerProfileConsultations.as_view()),
    path("api/v1/lawyer/calendar", LawyerCalendarView.as_view()),
    path("api/v1/lawyer/calendar/<int:pk>", LawyerCalendarEventDetail.as_view()),
    path("api/v1/lawyer/earnings", LawyerEarningsView.as_view()),
    path("api/v1/lawyer/withdrawals", LawyerWithdrawalListCreateView.as_view()),
    path("api/v1/lawyer/services", LawyerServiceManagement.as_view()),
    path("api/v1/lawyer/services/<int:pk>", LawyerServiceManagementDetail.as_view()),
    path("api/v1/account/payout-details", PayoutDetailsView.as_view()),
    path("api/v1/services", PublicLawyerServices.as_view()),
    path("api/v1/services/<int:pk>", PublicLawyerServiceDetail.as_view()),
    path("api/v1/lawyer/consultations/mine", LawyerMine.as_view()),
    path("api/v1/lawyer/consultations/<uuid:pk>/accept", AcceptView.as_view()),
    path("api/v1/law-office/lawyers", LawOfficeLawyersView.as_view()),
    path("api/v1/law-office/lawyers/<uuid:lawyer_id>/feed", OfficeLawyerFeed.as_view()),
    path("api/v1/law-office/lawyers/<uuid:lawyer_id>/consultations", OfficeLawyerConsultations.as_view()),
    path("api/v1/law-office/lawyers/<uuid:lawyer_id>/consultations/<uuid:pk>/accept", OfficeLawyerAccept.as_view()),
    path("api/v1/law-office/lawyers/<uuid:lawyer_id>/consultations/<uuid:pk>/complete", OfficeLawyerComplete.as_view()),
    path("api/v1/law-office/dashboard", LawOfficeDashboard.as_view()),
    path("api/v1/law-office/earnings", OfficeEarningsView.as_view()),
    path("api/v1/law-office/withdrawals", OfficeWithdrawalListCreateView.as_view()),
    path("api/v1/law-office/services", OfficeServiceManagement.as_view()),
    path("api/v1/law-office/services/<int:pk>", OfficeServiceManagementDetail.as_view()),
    path(
        "api/v1/law-office/lawyers/<uuid:pk>/activate",
        LawOfficeActivateLawyerView.as_view(),
    ),
    path("api/v1/law-office/lawyers/<uuid:lawyer_id>", LawOfficeRemoveLawyerView.as_view()),
    path("api/v1/consultations/<uuid:pk>/complete", CompleteView.as_view()),
    path("api/v1/uploads/presign", PresignView.as_view()),
    path("api/v1/uploads/direct", DirectUploadView.as_view()),
    path("api/v1/uploads/<int:pk>/confirm", ConfirmUpload.as_view()),
    path("api/v1/uploads/<int:pk>/download", DownloadView.as_view()),
    path("api/v1/professional-files", ProfessionalFileRecordsView.as_view()),
    path("api/v1/webhooks/payments", Webhook.as_view()),
    path("api/v1/dev/mock-pay/<str:ref>", MockPay.as_view()),
    path("api/v1/admin/stats", Stats.as_view()),
    path("api/v1/admin/system-health", AdminSystemHealth.as_view()),
    path("api/v1/admin/users", AdminUsers.as_view()),
    path("api/v1/admin/users/<uuid:user_id>", AdminUserDetail.as_view()),
    path("api/v1/admin/finance", AdminFinance.as_view()),
    path("api/v1/admin/platform-withdrawals", AdminFinance.as_view()),
    path("api/v1/admin/platform-withdrawals/<int:pk>/<str:action>", PlatformWithdrawalAction.as_view()),
    path("api/v1/admin/report", AdminReport.as_view()),
    path("api/v1/admin/services", AdminLawyerServices.as_view()),
    path("api/v1/admin/services/<int:pk>", AdminLawyerServices.as_view()),
    path("api/v1/admin/analytics", AdminAnalytics.as_view()),
    path("api/v1/admin/audit-log", AdminAuditLog.as_view()),
    path("api/v1/admin/finance/<str:kind>/<int:pk>/<str:action>", AdminFinanceAction.as_view()),
    path("api/v1/admin/verifications", AdminVerifications.as_view()),
    path("api/v1/admin/verifications/<uuid:user_id>/verify", AdminVerifications.as_view()),
    path("api/v1/admin/verifications/<uuid:user_id>/request-resubmission", AdminRequestVerificationResubmission.as_view()),
    path("api/v1/admin/lawyers", Lawyers.as_view()),
    path("api/v1/admin/lawyers/<uuid:pk>", LawyerActivate.as_view()),
    path("api/v1/admin/law-offices", LawOffices.as_view()),
    path("api/v1/admin/law-offices/<uuid:office_id>/report", AdminLawOfficeReport.as_view()),
    path("api/v1/admin/law-offices/<uuid:pk>", LawOfficeApproval.as_view()),
    path("api/v1/admin/consultations", AdminConsultations.as_view()),
    path("api/v1/admin/consultations/<uuid:pk>", AdminConsultationAction.as_view()),
    path("api/v1/admin/transactions", Transactions.as_view()),
    path("api/v1/admin/payments/<int:pk>", PaymentDetail.as_view()),
    path("api/v1/admin/payments/<int:pk>/refund", Refund.as_view()),
    path("api/v1/devices", Device.as_view()),
    path("api/v1/notifications", Notifications.as_view()),
    path("api/v1/notifications/unread-count", NotificationUnreadCount.as_view()),
    path("api/v1/notifications/read-all", NotificationReadAll.as_view()),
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
