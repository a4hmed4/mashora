import hashlib
import hmac
import json
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings


class PaymentProviderError(Exception):
    pass


class PaymentProvider:
    name = "base"

    def create_checkout(self, payment):
        raise NotImplementedError

    def verify_signature(self, payload, signature):
        raise NotImplementedError

    def refund(self, payment):
        raise NotImplementedError


class MockProvider(PaymentProvider):
    name = "mock"

    def create_checkout(self, payment):
        return {
            "checkoutUrl": f"/api/v1/dev/mock-pay/{payment.provider_ref}",
            "providerRef": payment.provider_ref,
        }

    def verify_signature(self, payload, signature):
        # Mock callbacks are only accepted through the development-only mock endpoint.
        return False

    def refund(self, payment):
        return {"refunded": True}


class PaymobProvider(PaymentProvider):
    name = "paymob"
    hmac_fields = (
        "amount_cents created_at currency error_occured has_parent_transaction id integration_id "
        "is_3d_secure is_auth is_capture is_refunded is_standalone_payment "
        "is_voided order.id owner "
        "pending source_data.pan source_data.sub_type source_data.type success"
    ).split()

    def _request(self, path, data=None, *, token=None):
        headers = {"Content-Type": "application/json", "Accept": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        request = urllib.request.Request(
            f"{settings.PAYMOB_API_BASE_URL.rstrip('/')}/{path.lstrip('/')}",
            data=json.dumps(data).encode() if data is not None else None,
            headers=headers,
            method="POST" if data is not None else "GET",
        )
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                return json.loads(response.read())
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            raise PaymentProviderError("تعذر الاتصال ببوابة الدفع") from exc

    def create_checkout(self, payment):
        integration_ids = {
            "CARD": settings.PAYMOB_CARD_INTEGRATION_ID,
            "WALLET": settings.PAYMOB_WALLET_INTEGRATION_ID,
            "FAWRY": settings.PAYMOB_FAWRY_INTEGRATION_ID,
        }
        integration_id = integration_ids[payment.method]
        if not settings.PAYMOB_API_KEY or not integration_id:
            raise PaymentProviderError("إعدادات وسيلة الدفع غير مكتملة")

        auth = self._request("auth/tokens", {"api_key": settings.PAYMOB_API_KEY})
        token = auth.get("token")
        if not token:
            raise PaymentProviderError("رفضت بوابة الدفع بيانات المصادقة")
        order = self._request(
            "ecommerce/orders",
            {
                "auth_token": token,
                "delivery_needed": False,
                "amount_cents": payment.amount * 100,
                "currency": payment.currency,
                "merchant_order_id": payment.provider_ref,
                "items": [],
            },
        )
        order_id = order.get("id")
        if not order_id:
            raise PaymentProviderError("لم تنشئ بوابة الدفع طلباً")
        payment.provider_order_id = str(order_id)
        payment.save(update_fields=["provider_order_id"])
        name_parts = (payment.consultation.client.name or "عميل مشوري").split(maxsplit=1)
        billing_data = {
            "apartment": "NA",
            "email": payment.consultation.client.email or "client@example.invalid",
            "floor": "NA",
            "first_name": name_parts[0],
            "last_name": name_parts[1] if len(name_parts) > 1 else "Client",
            "street": "NA",
            "building": "NA",
            "phone_number": payment.consultation.client.phone or "+201000000000",
            "shipping_method": "NA",
            "postal_code": "00000",
            "city": "Cairo",
            "country": "EG",
            "state": "Cairo",
        }
        key = self._request(
            "acceptance/payment_keys",
            {
                "auth_token": token,
                "amount_cents": payment.amount * 100,
                "expiration": 3600,
                "order_id": order_id,
                "billing_data": billing_data,
                "currency": payment.currency,
                "integration_id": int(integration_id),
            },
        )
        payment_token = key.get("token")
        if not payment_token:
            raise PaymentProviderError("تعذر تجهيز عملية الدفع")
        if payment.method == "CARD":
            if not settings.PAYMOB_CARD_IFRAME_ID:
                raise PaymentProviderError("معرف إطار دفع البطاقة غير مضبوط")
            return {
                "checkoutUrl": "https://accept.paymob.com/api/acceptance/iframes/"
                f"{settings.PAYMOB_CARD_IFRAME_ID}?payment_token={urllib.parse.quote(payment_token)}",
                "providerRef": payment.provider_ref,
            }
        source = (
            {"identifier": billing_data["phone_number"], "subtype": "WALLET"}
            if payment.method == "WALLET"
            else {"identifier": "AGGREGATOR", "subtype": "AGGREGATOR"}
        )
        result = self._request(
            "acceptance/payments/pay", {"source": source, "payment_token": payment_token}
        )
        if payment.method == "FAWRY":
            reference = result.get("data", {}).get("bill_reference") or result.get("bill_reference")
            if not reference:
                raise PaymentProviderError("لم تصدر بوابة الدفع رقم مرجع فوري")
            return {"fawryReference": str(reference), "providerRef": payment.provider_ref}
        redirect_url = result.get("redirect_url") or result.get("data", {}).get("redirect_url")
        if not redirect_url:
            raise PaymentProviderError("تعذر بدء الدفع بالمحفظة")
        return {"checkoutUrl": redirect_url, "providerRef": payment.provider_ref}

    def verify_signature(self, payload, signature):
        if not settings.PAYMOB_HMAC_SECRET:
            return False
        body = payload.get("obj", payload)
        value = "".join(_hmac_value(_nested(body, field)) for field in self.hmac_fields)
        expected = hmac.new(
            settings.PAYMOB_HMAC_SECRET.encode(), value.encode(), hashlib.sha512
        ).hexdigest()
        return hmac.compare_digest(expected, signature or "")

    def refund(self, payment):
        if not payment.provider_transaction_id:
            raise PaymentProviderError("لا يتوفر رقم معاملة بوابة الدفع للاسترداد")
        auth = self._request("auth/tokens", {"api_key": settings.PAYMOB_API_KEY})
        token = auth.get("token")
        if not token:
            raise PaymentProviderError("رفضت بوابة الدفع بيانات المصادقة")
        result = self._request(
            "acceptance/void_refund/",
            {
                "auth_token": token,
                "transaction_id": int(payment.provider_transaction_id),
                "amount_cents": payment.amount * 100,
            },
        )
        if result.get("success") is not True:
            raise PaymentProviderError("لم تؤكد بوابة الدفع الاسترداد")
        return result


def _nested(obj, path):
    for part in path.split("."):
        obj = obj.get(part, "") if isinstance(obj, dict) else ""
    return obj


def _hmac_value(value):
    if isinstance(value, bool):
        return "true" if value else "false"
    if value is None:
        return ""
    return str(value)


def provider():
    if settings.PAYMENT_PROVIDER == "mock":
        if not settings.DEBUG:
            raise PaymentProviderError("بوابة الدفع التجريبية معطلة خارج بيئة التطوير")
        return MockProvider()
    if settings.PAYMENT_PROVIDER == "paymob":
        return PaymobProvider()
    raise PaymentProviderError("مزود الدفع غير معروف")
