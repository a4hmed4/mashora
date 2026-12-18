import logging
from pathlib import Path

from django.http import JsonResponse
from rest_framework import status
from rest_framework.exceptions import APIException
from rest_framework.views import exception_handler as drf_exception_handler

logger = logging.getLogger("mashora")
MESSAGES = {
    400: "البيانات المرسلة غير صالحة",
    401: "يلزم تسجيل الدخول",
    403: "غير مسموح بهذا الإجراء",
    404: "المورد غير موجود",
    405: "طريقة الطلب غير مدعومة",
    409: "تعذر تنفيذ الطلب بسبب تعارض",
    429: "طلبات كثيرة، حاول مرة أخرى لاحقاً",
}


def arabic_details(value):
    if isinstance(value, dict):
        return {key: arabic_details(item) for key, item in value.items()}
    if isinstance(value, list):
        return [arabic_details(item) for item in value]
    if isinstance(value, str) and not any("\u0600" <= char <= "\u06ff" for char in value):
        return "قيمة غير صالحة"
    return value


def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if response is None:
        tb = exc.__traceback__
        while tb is not None and tb.tb_next is not None:
            tb = tb.tb_next
        origin = (
            f"{Path(tb.tb_frame.f_code.co_filename).name}:"
            f"{tb.tb_lineno}:{tb.tb_frame.f_code.co_name}"
            if tb is not None
            else "unknown"
        )
        # Log only the source location and exception class; never log request data.
        logger.error("Unhandled API exception (%s) at %s", type(exc).__name__, origin)
        response_status = 500
        code = "INTERNAL_ERROR"
        message = "حدث خطأ داخلي"
        details = {}
    else:
        response_status = response.status_code
        detail_code = getattr(getattr(exc, "detail", None), "code", None)
        code = (
            detail_code
            or getattr(exc, "default_code", None)
            or {
                400: "VALIDATION_ERROR",
                401: "AUTHENTICATION_REQUIRED",
                403: "PERMISSION_DENIED",
                404: "NOT_FOUND",
                409: "CONFLICT",
                429: "THROTTLED",
            }.get(response_status, "REQUEST_ERROR")
        )
        message = getattr(exc, "detail", None)
        if not isinstance(message, str) or not any("\u0600" <= c <= "\u06ff" for c in message):
            message = MESSAGES.get(response_status, "تعذر تنفيذ الطلب")
        details = arabic_details(
            response.data if isinstance(response.data, dict) else {"items": response.data}
        )
    from rest_framework.response import Response

    return Response(
        {"error": {"code": str(code).upper(), "message": str(message), "details": details}},
        status=response_status,
    )


class Conflict(APIException):
    status_code = status.HTTP_409_CONFLICT
    default_code = "CONFLICT"
    default_detail = "تعذر تنفيذ الطلب بسبب تعارض"


def django_error_view(
    request, exception=None, status_code=500, code="INTERNAL_ERROR", message="حدث خطأ داخلي"
):
    return JsonResponse(
        {"error": {"code": code, "message": message, "details": {}}}, status=status_code
    )


def not_found(request, exception=None):
    return django_error_view(
        request, exception, status.HTTP_404_NOT_FOUND, "NOT_FOUND", "المورد غير موجود"
    )


def forbidden(request, exception=None):
    return django_error_view(
        request, exception, status.HTTP_403_FORBIDDEN, "PERMISSION_DENIED", "غير مسموح بهذا الإجراء"
    )


def bad_request(request, exception=None):
    return django_error_view(
        request, exception, status.HTTP_400_BAD_REQUEST, "BAD_REQUEST", "الطلب غير صالح"
    )


def server_error(request):
    return django_error_view(request, status_code=status.HTTP_500_INTERNAL_SERVER_ERROR)
