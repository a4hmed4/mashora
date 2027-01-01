import secrets

from django.conf import settings
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.exceptions import APIException, PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.views import APIView

from consultations.models import Attachment, Consultation
from consultations.services import transition
from core.exceptions import Conflict
from core.models import AuditLog
from core.permissions import IsClient, can_access_consultation, require_verified_account
from core.pagination import DefaultCursorPagination

from .models import Payment
from .providers import PaymentProviderError, provider


class WebhookRateThrottle(AnonRateThrottle):
    scope = "webhook"


class PaymentProviderUnavailable(APIException):
    status_code = 502
    default_code = "PAYMENT_PROVIDER_UNAVAILABLE"
    default_detail = "بوابة الدفع غير متاحة حالياً"


class PaymentConflict(APIException):
    status_code = 409
    default_code = "PAYMENT_ALREADY_PENDING"
    default_detail = "توجد عملية دفع معلقة لهذه الاستشارة"


class PaymentRequestSerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=Payment.Method.choices)


class PaymentProofSerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=Payment.Method.choices)
    amount = serializers.IntegerField(min_value=1)
    payment_details = serializers.CharField(max_length=1000)
    proof_attachment_id = serializers.IntegerField(min_value=1)


class CheckoutResponseSerializer(serializers.Serializer):
    paymentId = serializers.IntegerField()
    providerRef = serializers.CharField()
    checkoutUrl = serializers.CharField(required=False)
    fawryReference = serializers.CharField(required=False)


class PaymentStatusResponseSerializer(serializers.Serializer):
    status = serializers.CharField(
        help_text="NONE before a payment exists, otherwise a PaymentStatusEnum value."
    )
    consultationStatus = serializers.ChoiceField(choices=Consultation.Status.choices)


class WebhookResponseSerializer(serializers.Serializer):
    received = serializers.BooleanField()
    duplicate = serializers.BooleanField(required=False)


class StartPayment(APIView):
    @extend_schema(request=PaymentRequestSerializer, responses={201: CheckoutResponseSerializer})
    def post(self, request, pk):
        require_verified_account(request.user)
        s = PaymentRequestSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        ref = secrets.token_urlsafe(20)
        expired = False
        with transaction.atomic():
            c = get_object_or_404(
                Consultation.objects.select_for_update(), pk=pk, client=request.user
            )
            if c.status not in ("LOCKED", "AWAITING_PAYMENT") or not c.price:
                raise Conflict("الاستشارة غير جاهزة للدفع")
            if not c.payment_deadline:
                raise Conflict("لم يتم تحديد مهلة دفع لهذه الاستشارة")
            if c.payment_deadline <= timezone.now():
                if c.status == "AWAITING_PAYMENT":
                    transition(c, "EXPIRED", request.user)
                    expired = True
                else:
                    raise Conflict("انتهت مهلة الدفع لهذه الاستشارة")
            if not expired and c.status == "LOCKED":
                c = transition(c, "AWAITING_PAYMENT", request.user)
            if not expired:
                if Payment.objects.filter(consultation=c, status="PENDING").exists():
                    raise PaymentConflict()
                try:
                    adapter = provider()
                except PaymentProviderError as exc:
                    raise PaymentProviderUnavailable() from exc
                p = Payment.objects.create(
                    consultation=c,
                    amount=c.price,
                    method=s.validated_data["method"],
                    provider=adapter.name,
                    provider_ref=ref,
                )
        if expired:
            raise Conflict("انتهت مهلة الدفع لهذه الاستشارة", code="PAYMENT_DEADLINE_EXPIRED")
        try:
            checkout = adapter.create_checkout(p)
        except PaymentProviderError as exc:
            Payment.objects.filter(pk=p.pk, status="PENDING").update(status="FAILED")
            raise PaymentProviderUnavailable() from exc
        AuditLog.objects.create(
            actor=request.user,
            action="payment.initiated",
            object_type="Payment",
            object_id=str(p.id),
        )
        return Response({"paymentId": p.id, "providerRef": ref, **checkout}, status=201)


class SubmitPaymentProof(APIView):
    permission_classes = [IsClient]

    def post(self, request, pk):
        require_verified_account(request.user)
        serializer = PaymentProofSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        with transaction.atomic():
            consultation = get_object_or_404(Consultation.objects.select_for_update(), pk=pk, client=request.user)
            if consultation.status not in (Consultation.Status.LOCKED, Consultation.Status.AWAITING_PAYMENT) or not consultation.price:
                raise Conflict("الاستشارة غير جاهزة لتسجيل الدفع")
            if data["amount"] != consultation.price:
                raise serializers.ValidationError({"amount": "المبلغ يجب أن يطابق قيمة العرض المحددة من المحامي."})
            attachment = get_object_or_404(
                Attachment,
                pk=data["proof_attachment_id"],
                uploader=request.user,
                consultation__isnull=True,
                verified_at__isnull=False,
            )
            if consultation.status == Consultation.Status.LOCKED:
                transition(consultation, Consultation.Status.AWAITING_PAYMENT, request.user)
            payment = Payment.objects.filter(consultation=consultation, status=Payment.Status.PENDING).first()
            if payment is None:
                payment = Payment.objects.create(
                    consultation=consultation,
                    amount=consultation.price,
                    currency=consultation.currency,
                    method=data["method"],
                    provider="IN_APP_TRANSFER",
                    provider_ref=f"manual-{secrets.token_urlsafe(18)}",
                )
            payment.method = data["method"]
            payment.client_payment_details = data["payment_details"].strip()
            payment.client_confirmed_amount = True
            payment.proof_attachment = attachment
            payment.proof_submitted_at = timezone.now()
            payment.save(update_fields=("method", "client_payment_details", "client_confirmed_amount", "proof_attachment", "proof_submitted_at"))
        AuditLog.objects.create(actor=request.user, action="payment.proof_submitted", object_type="Payment", object_id=str(payment.pk))
        return Response({"paymentId": payment.pk, "status": payment.status, "message": "تم إرسال إثبات الدفع للمراجعة."}, status=201)


class PaymentStatus(APIView):
    @extend_schema(responses={200: PaymentStatusResponseSerializer})
    def get(self, request, pk):
        c = get_object_or_404(Consultation, pk=pk)
        if not can_access_consultation(request.user, c):
            raise PermissionDenied("غير مسموح")
        p = c.payments.order_by("-created_at").first()
        payload = {"status": p.status if p else "NONE", "consultationStatus": c.status}
        if request.user.role == "CLIENT" and c.status in (Consultation.Status.LOCKED, Consultation.Status.AWAITING_PAYMENT):
            from lawyers.models import LawyerProfile, PayoutProfile
            recipient_id = c.lawyer_id
            lawyer_profile = LawyerProfile.objects.filter(user_id=c.lawyer_id).select_related("office").first() if c.lawyer_id else None
            if lawyer_profile and lawyer_profile.office_id:
                recipient_id = lawyer_profile.office.owner_id
            payout = PayoutProfile.objects.filter(user_id=recipient_id, confirmed_by_user=True).first() if recipient_id else None
            if payout:
                payload["recipientPaymentDetails"] = {
                    "method": payout.method,
                    "accountName": payout.account_name,
                    "accountNumber": payout.account_number,
                    "bankName": payout.bank_name,
                    "iban": payout.iban,
                    "cardNumber": payout.card_number,
                    "cardExpiry": payout.card_expiry,
                }
        return Response(payload)


class ClientPaymentSerializer(serializers.ModelSerializer):
    consultation_id = serializers.UUIDField(read_only=True)
    consultation_number = serializers.IntegerField(source="consultation.public_number", read_only=True)
    consultation_title = serializers.CharField(source="consultation.title", read_only=True)
    client_payment_details = serializers.CharField(read_only=True)
    proof_attachment_id = serializers.IntegerField(read_only=True, allow_null=True)
    recipient_payment_details = serializers.SerializerMethodField()

    class Meta:
        model = Payment
        fields = (
            "id", "consultation_id", "consultation_number", "consultation_title",
            "amount", "currency", "method", "provider", "provider_ref", "status", "created_at",
            "client_payment_details", "proof_attachment_id", "recipient_payment_details",
        )

    def get_recipient_payment_details(self, payment):
        from lawyers.models import LawyerProfile, PayoutProfile
        recipient_id = payment.consultation.lawyer_id
        profile = LawyerProfile.objects.filter(user_id=recipient_id).first() if recipient_id else None
        if profile and profile.office_id:
            recipient_id = profile.office.owner_id
        payout = PayoutProfile.objects.filter(user_id=recipient_id, confirmed_by_user=True).first() if recipient_id else None
        if not payout:
            return None
        return {
            "method": payout.method,
            "accountName": payout.account_name,
            "accountNumber": payout.account_number,
            "bankName": payout.bank_name,
            "iban": payout.iban,
            "cardNumber": payout.card_number,
            "cardExpiry": payout.card_expiry,
        }


class ClientPayments(APIView):
    permission_classes = [IsClient]

    def get(self, request):
        queryset = Payment.objects.filter(consultation__client=request.user).select_related(
            "consultation"
        ).order_by("-created_at", "-id")
        paginator = DefaultCursorPagination()
        page = paginator.paginate_queryset(queryset, request, view=self)
        return paginator.get_paginated_response(ClientPaymentSerializer(page, many=True).data)


class Webhook(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [WebhookRateThrottle]

    @extend_schema(request=OpenApiTypes.OBJECT, responses={200: WebhookResponseSerializer})
    def post(self, request):
        try:
            adapter = provider()
        except PaymentProviderError as exc:
            raise PaymentProviderUnavailable() from exc
        signature = request.headers.get("hmac") or request.query_params.get("hmac")
        if not adapter.verify_signature(request.data, signature):
            raise PermissionDenied("توقيع بوابة الدفع غير صالح")
        body = request.data.get("obj", request.data)
        order = body.get("order")
        ref = (
            str(order.get("merchant_order_id", body.get("provider_ref", "")))
            if isinstance(order, dict)
            else str(body.get("provider_ref", ""))
        )
        order_id = order.get("id") if isinstance(order, dict) else order
        p = (
            Payment.objects.select_related("consultation").filter(provider_ref=ref).first()
            if ref
            else None
        )
        if not p and order_id is not None:
            p = (
                Payment.objects.select_related("consultation")
                .filter(provider_order_id=str(order_id))
                .first()
            )
        if not p:
            return Response({"received": True})
        with transaction.atomic():
            p = Payment.objects.select_for_update().get(pk=p.pk)
            c = Consultation.objects.select_for_update().get(pk=p.consultation_id)
            if p.status in ("PAID", "REFUNDED"):
                return Response({"received": True, "duplicate": True})
            paid = str(body.get("success", "false")).lower() in ("true", "1")
            if body.get("amount_cents") is None or body.get("currency") is None:
                raise Conflict("بيانات مبلغ أو عملة المعاملة غير مكتملة")
            try:
                cents = int(body["amount_cents"])
            except (TypeError, ValueError) as exc:
                raise Conflict("مبلغ المعاملة غير صالح") from exc
            if (
                cents != p.amount * 100
                or p.amount != c.price
                or p.currency != c.currency
                or c.currency != "EGP"
                or body["currency"] != c.currency
            ):
                raise Conflict("مبلغ أو عملة المعاملة غير متطابقين")
            p.status = "PAID" if paid else "FAILED"
            p.raw_payload = request.data
            p.save()
            if body.get("id") is not None:
                p.provider_transaction_id = str(body["id"])
                p.save(update_fields=["provider_transaction_id"])
            AuditLog.objects.create(
                actor=None,
                action="payment.confirmed" if paid else "payment.failed",
                object_type="Payment",
                object_id=str(p.id),
            )
            if paid and c.status == "AWAITING_PAYMENT":
                if c.payment_deadline and c.payment_deadline <= timezone.now():
                    transition(c, "EXPIRED", metadata={"paymentId": str(p.id)})
                    from .tasks import refund_late_payment

                    transaction.on_commit(lambda: refund_late_payment.delay(p.pk), robust=True)
                else:
                    transition(c, "ACTIVE", metadata={"paymentId": str(p.id)})
                    from lawyers.services import create_lawyer_earning

                    create_lawyer_earning(p)
            elif paid:
                from .tasks import refund_late_payment

                transaction.on_commit(lambda: refund_late_payment.delay(p.pk), robust=True)
        return Response({"received": True})


class MockPay(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        request=None,
        parameters=[OpenApiParameter("success", bool, required=False)],
        responses={200: WebhookResponseSerializer},
    )
    def post(self, request, ref):
        if not settings.DEBUG:
            raise PermissionDenied("غير متاح")
        p = get_object_or_404(Payment, provider_ref=ref)
        data = {
            "provider_ref": ref,
            "success": request.query_params.get("success", "true"),
            "amount_cents": p.amount * 100,
            "currency": "EGP",
        }
        # Mock only; use the same locked state updates without a remote provider signature.
        with transaction.atomic():
            p = Payment.objects.select_for_update().get(pk=p.pk)
            c = Consultation.objects.select_for_update().get(pk=p.consultation_id)
            if p.status in ("PAID", "REFUNDED"):
                return Response({"received": True, "duplicate": True})
            p.status = "PAID" if data["success"] == "true" else "FAILED"
            p.raw_payload = data
            p.save()
            if p.status == "PAID":
                if c.status != "AWAITING_PAYMENT" or (
                    c.payment_deadline and c.payment_deadline <= timezone.now()
                ):
                    raise Conflict("هذه الاستشارة لم تعد قابلة لتأكيد الدفع")
                transition(c, "ACTIVE", metadata={"paymentId": str(p.id)})
                from lawyers.services import create_lawyer_earning

                create_lawyer_earning(p)
        return Response({"received": True})
