import hashlib
import hmac
import io
import re

from django.conf import settings
from django.db import IntegrityError, transaction
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from django.utils import timezone

from consultations.models import Attachment
from core.exceptions import Conflict
from core.models import AuditLog
from lawyers.models import LawOffice, LawyerProfile

from .models import IdentityProfile, RegistrationDocument, User
from .serializers import AccountRegistrationSerializer


def _digest(value):
    normalized = value.strip().casefold().encode()
    return hmac.new(settings.SECRET_KEY.encode(), normalized, hashlib.sha256).hexdigest()


def _verified_attachment(user, attachment_id, *, image_only=False):
    attachment = Attachment.objects.filter(
        pk=attachment_id,
        uploader=user,
        consultation__isnull=True,
        verified_at__isnull=False,
    ).first()
    allowed = {"image/jpeg", "image/png"} if image_only else {
        "image/jpeg",
        "image/png",
        "application/pdf",
    }
    if not attachment or attachment.mime_type not in allowed:
        raise ValidationError({"attachmentId": "الملف غير موجود أو لم يتم التحقق منه"})
    return attachment


def _save_registration_document(user, kind, attachment):
    document, _ = RegistrationDocument.objects.update_or_create(
        user=user, kind=kind, defaults={"attachment": attachment}
    )
    return document


class AccountRegistrationView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = AccountRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user = request.user
        if user.role != User.Role.CLIENT:
            raise Conflict("هذا الحساب مسجل بالفعل")

        account_type = data["account_type"]
        if account_type == "LAW_OFFICE" and hasattr(user, "law_office"):
            raise Conflict("تم إرسال طلب تسجيل المكتب من قبل")
        if account_type == "LAWYER" and hasattr(user, "lawyer_profile"):
            raise Conflict("تم إرسال طلب تسجيل المحامي من قبل")

        try:
            with transaction.atomic():
                if account_type in {"CLIENT", "LAWYER", "LAW_OFFICE"}:
                    national_id_hash = _digest(data["national_id"])
                    if IdentityProfile.objects.filter(national_id_hash=national_id_hash).exclude(
                        user=user
                    ).exists():
                        raise Conflict("الرقم القومي مرتبط بحساب آخر")
                    front = _verified_attachment(
                        user, data["identity_front_attachment_id"], image_only=True
                    )
                    back_id = data.get("identity_back_attachment_id")
                    back = _verified_attachment(user, back_id, image_only=True) if back_id else None
                    IdentityProfile.objects.update_or_create(
                        user=user,
                        defaults={
                            "national_id": data["national_id"],
                            "national_id_hash": national_id_hash,
                            "address": data["address"],
                            "id_front": front,
                            "id_back": back,
                            "consented_at": timezone.now(),
                        },
                    )
                    user.name = data["name"].strip()

                if account_type == "CLIENT":
                    user.save(update_fields=["name"])
                    status = "COMPLETED"
                    message = "تم إنشاء حسابك بنجاح"

                elif account_type == "LAWYER":
                    bar_hash = _digest(data["bar_number"])
                    if LawyerProfile.objects.filter(bar_number_hash=bar_hash).exists():
                        raise Conflict("رقم كارنيه المحاماة مسجل بالفعل")
                    bar_attachment = _verified_attachment(
                        user, data["bar_card_attachment_id"]
                    )
                    bar_document = _save_registration_document(
                        user, RegistrationDocument.Kind.LAWYER_BAR_CARD, bar_attachment
                    )
                    office = None
                    if not data.get("is_freelance", True):
                        office_hash = _digest(data["office_registration_number"])
                        office = LawOffice.objects.filter(
                            registration_number_hash=office_hash,
                            is_active=True,
                            is_approved=True,
                        ).first()
                        if not office:
                            raise ValidationError(
                                {"officeRegistrationNumber": "المكتب غير موجود أو غير مفعل"}
                            )
                    user.role = User.Role.LAWYER
                    user.save(update_fields=["name", "role"])
                    LawyerProfile.objects.create(
                        user=user,
                        specialties=data["specialties"],
                        bar_number=data["bar_number"].strip(),
                        bar_number_hash=bar_hash,
                        bar_card_document=bar_document,
                        office=office,
                        is_active=False,
                        review_status=LawyerProfile.ReviewStatus.PENDING,
                    )
                    status = "PENDING_OFFICE_APPROVAL" if office else "PENDING_ADMIN_APPROVAL"
                    message = "تم إرسال طلبك للمراجعة، ولن يظهر حسابك قبل اعتماده"

                else:
                    registration_hash = _digest(data["registration_number"])
                    if LawOffice.objects.filter(
                        registration_number_hash=registration_hash
                    ).exists():
                        raise Conflict("رقم تسجيل المكتب مستخدم بالفعل")
                    license_attachment = _verified_attachment(
                        user, data["office_license_attachment_id"]
                    )
                    license_document = _save_registration_document(
                        user, RegistrationDocument.Kind.OFFICE_LICENSE, license_attachment
                    )
                    user.role = User.Role.LAW_OFFICE
                    user.name = data["name"].strip()
                    user.save(update_fields=["name", "role"])
                    LawOffice.objects.create(
                        owner=user,
                        legal_name=data["legal_name"].strip(),
                        registration_number=data["registration_number"].strip(),
                        registration_number_hash=registration_hash,
                        address=data["office_address"].strip(),
                        phone=data["office_phone"],
                        license_document=license_document,
                        is_approved=False,
                        is_active=False,
                    )
                    status = "PENDING_ADMIN_APPROVAL"
                    message = "تم إرسال طلب تسجيل المكتب للمراجعة"

                AuditLog.objects.create(
                    actor=user,
                    action="account.registration.submitted",
                    object_type=account_type,
                    object_id=str(user.pk),
                )
        except IntegrityError as exc:
            raise Conflict("تعذر حفظ التسجيل بسبب تكرار بيانات موثقة") from exc

        return Response({"status": status, "message": message}, status=201)


class LawOfficeLawyersView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        if request.user.role != User.Role.LAW_OFFICE:
            raise PermissionDenied("هذه الخدمة متاحة لمكاتب المحاماة فقط")
        office = getattr(request.user, "law_office", None)
        if not office:
            raise PermissionDenied("بيانات المكتب غير مكتملة")
        lawyers = LawyerProfile.objects.filter(office=office).select_related("user")
        results = [
            {
                "id": str(profile.user_id),
                "name": profile.user.name,
                "phone": profile.user.phone,
                "barNumber": profile.bar_number,
                "barCardAttachmentId": (
                    profile.bar_card_document.attachment_id if profile.bar_card_document else None
                ),
                "reviewStatus": profile.review_status,
            }
            for profile in lawyers
        ]
        return Response(
            {
                "isApproved": office.is_approved,
                "isActive": office.is_active,
                "results": results,
            }
        )


class LawOfficeActivateLawyerView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        if request.user.role != User.Role.LAW_OFFICE:
            raise PermissionDenied("هذه الخدمة متاحة لمكاتب المحاماة فقط")
        office = getattr(request.user, "law_office", None)
        if not office or not office.is_active or not office.is_approved:
            raise PermissionDenied("يجب اعتماد المكتب قبل تفعيل المحامين")
        profile = LawyerProfile.objects.filter(user_id=pk, office=office).first()
        if not profile:
            raise Conflict("المحامي غير تابع لهذا المكتب")
        profile.is_active = True
        profile.review_status = LawyerProfile.ReviewStatus.APPROVED
        profile.save(update_fields=["is_active", "review_status"])
        AuditLog.objects.create(
            actor=request.user,
            action="law_office.lawyer.activate",
            object_type="LawyerProfile",
            object_id=str(profile.user_id),
        )
        return Response({"id": str(profile.user_id), "isActive": True})


class RegistrationOCRView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        attachment_id = request.data.get("attachment_id")
        if not str(attachment_id or "").isdigit():
            raise ValidationError({"attachmentId": "أرسل رقم ملف صحيحاً"})
        attachment = _verified_attachment(request.user, int(attachment_id), image_only=True)
        from uploads.views import s3

        response = s3().get_object(
            Bucket=settings.AWS_STORAGE_BUCKET_NAME, Key=attachment.storage_key
        )
        image_bytes = response["Body"].read(10 * 1024 * 1024 + 1)
        if len(image_bytes) > 10 * 1024 * 1024:
            raise ValidationError({"attachmentId": "حجم الصورة أكبر من المسموح"})
        try:
            from PIL import Image
            import pytesseract

            text = pytesseract.image_to_string(
                Image.open(io.BytesIO(image_bytes)), lang="ara+eng", config="--psm 6"
            )
        except ImportError as exc:
            raise self.OCRUnavailable() from exc
        except Exception:
            text = ""

        normalized = text.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
        national_id_match = re.search(r"(?<!\d)(?:\d[ -]?){14}(?!\d)", normalized)
        lines = [re.sub(r"\s+", " ", line).strip(" :：-") for line in normalized.splitlines()]

        def value_after(labels):
            for index, line in enumerate(lines):
                if any(label in line for label in labels):
                    value = re.sub(r".*?(?:" + "|".join(labels) + r")\s*[:：-]?\s*", "", line)
                    if value and value != line:
                        return value[:250]
                    if index + 1 < len(lines):
                        return lines[index + 1][:250]
            return ""

        return Response(
            {
                "name": value_after(("الاسم", "اسم المواطن")),
                "address": value_after(("العنوان",)),
                "nationalId": re.sub(r"\D", "", national_id_match.group(0))
                if national_id_match
                else "",
                "reviewRequired": True,
            }
        )

    class OCRUnavailable(APIException):
        status_code = 503
        default_code = "OCR_UNAVAILABLE"
        default_detail = "خدمة قراءة البطاقة غير متاحة حالياً، يمكنك إدخال البيانات يدوياً"
