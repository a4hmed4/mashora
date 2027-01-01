import hashlib
import hmac
import io
import re

from django.conf import settings
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from django.utils import timezone

from consultations.models import Attachment
from core.exceptions import Conflict
from core.models import AuditLog
from core.permissions import require_verified_account
from lawyers.models import LawOffice, LawyerProfile

from .models import IdentityProfile, RegistrationDocument, User
from .serializers import AccountRegistrationSerializer, VerificationSubmissionSerializer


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
        account_type = data["account_type"]
        expected_role = {
            "CLIENT": User.Role.CLIENT,
            "LAWYER": User.Role.LAWYER,
        }[account_type]
        # A freshly verified OTP starts as CLIENT for backward compatibility; allow
        # that incomplete bootstrap account to become the role selected in the form.
        if user.role not in (User.Role.CLIENT, expected_role) or IdentityProfile.objects.filter(user=user).exists():
            raise Conflict("رقم الهاتف مستخدم بالفعل وله حساب مسجل. سجّل الدخول إلى الحساب الحالي.", code="PHONE_ALREADY_USED")

        if account_type == "LAWYER" and hasattr(user, "lawyer_profile"):
            raise Conflict("تم إرسال طلب تسجيل المحامي من قبل")

        try:
            with transaction.atomic():
                if account_type in {"CLIENT", "LAWYER"}:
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
                    selfie_front = _verified_attachment(user, data["selfie_front_attachment_id"], image_only=True)
                    selfie_left = _verified_attachment(user, data["selfie_left_attachment_id"], image_only=True)
                    selfie_right = _verified_attachment(user, data["selfie_right_attachment_id"], image_only=True)
                    IdentityProfile.objects.update_or_create(
                        user=user,
                        defaults={
                            "national_id": data["national_id"],
                            "national_id_hash": national_id_hash,
                            "address": data["address"],
                            "id_front": front,
                            "id_back": back,
                            "selfie_front": selfie_front,
                            "selfie_left": selfie_left,
                            "selfie_right": selfie_right,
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
                        if data.get("office_name", "").strip().casefold() != office.legal_name.strip().casefold():
                            raise ValidationError({"officeName": "اسم المكتب لا يطابق رقم المكتب"})
                    user.role = User.Role.LAWYER
                    user.save(update_fields=["name", "role"])
                    LawyerProfile.objects.create(
                        user=user,
                        specialties=data["specialties"],
                        years_experience=data["years_experience"],
                        practice_address=data["practice_address"].strip(),
                        bar_number=data["bar_number"].strip(),
                        bar_registration_date=data["bar_registration_date"],
                        bar_number_hash=bar_hash,
                        bar_card_document=bar_document,
                        office=office,
                        is_active=False,
                        review_status=LawyerProfile.ReviewStatus.PENDING,
                    )
                    status = "PENDING_OFFICE_APPROVAL" if office else "PENDING_ADMIN_APPROVAL"
                    message = "تم إرسال طلبك للمراجعة، ولن يظهر حسابك قبل اعتماده"

                else:
                    raise ValidationError({"accountType": "نوع الحساب يجب أن يكون عميلًا أو محاميًا."})

                AuditLog.objects.create(
                    actor=user,
                    action="account.registration.submitted",
                    object_type=account_type,
                    object_id=str(user.pk),
                )
        except IntegrityError as exc:
            raise Conflict("تعذر حفظ التسجيل بسبب تكرار بيانات موثقة") from exc

        return Response({"status": status, "message": message}, status=201)


class VerificationSubmissionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = VerificationSubmissionSerializer(data=request.data, context={"user": request.user})
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        national_id_hash = _digest(data["national_id"])
        if IdentityProfile.objects.filter(national_id_hash=national_id_hash).exclude(user=request.user).exists():
            raise Conflict("الرقم القومي مرتبط بحساب آخر")
        attachments = {
            key: _verified_attachment(request.user, data[key], image_only=True)
            for key in ("identity_front_attachment_id", "identity_back_attachment_id", "selfie_front_attachment_id", "selfie_left_attachment_id", "selfie_right_attachment_id")
        }
        with transaction.atomic():
            identity = IdentityProfile.objects.select_for_update().filter(user=request.user).first()
            if identity is None:
                identity = IdentityProfile(user=request.user, consented_at=timezone.now())
            old_ids = {
                "identityFrontAttachmentId": identity.id_front_id,
                "identityBackAttachmentId": identity.id_back_id,
                "selfieFrontAttachmentId": identity.selfie_front_id,
                "selfieLeftAttachmentId": identity.selfie_left_id,
                "selfieRightAttachmentId": identity.selfie_right_id,
            }
            request.user.name = data["name"].strip()
            request.user.needs_data_review = False
            request.user.deactivated_at = None
            request.user.deactivation_reason = ""
            request.user.is_active = True
            request.user.save(update_fields=("name", "needs_data_review", "deactivated_at", "deactivation_reason", "is_active"))
            identity.national_id = data["national_id"]
            identity.national_id_hash = national_id_hash
            identity.address = data["address"].strip()
            identity.id_front = attachments["identity_front_attachment_id"]
            identity.id_back = attachments["identity_back_attachment_id"]
            identity.selfie_front = attachments["selfie_front_attachment_id"]
            identity.selfie_left = attachments["selfie_left_attachment_id"]
            identity.selfie_right = attachments["selfie_right_attachment_id"]
            identity.verified_at = None
            identity.verified_by = None
            next_ids = {"identityFrontAttachmentId": attachments["identity_front_attachment_id"].pk, "identityBackAttachmentId": attachments["identity_back_attachment_id"].pk, "selfieFrontAttachmentId": attachments["selfie_front_attachment_id"].pk, "selfieLeftAttachmentId": attachments["selfie_left_attachment_id"].pk, "selfieRightAttachmentId": attachments["selfie_right_attachment_id"].pk}
            remaining_issues = dict(identity.verification_issues or {})
            for field, previous_id in old_ids.items():
                if field in remaining_issues and previous_id != next_ids[field]:
                    remaining_issues.pop(field, None)
            identity.verification_issues = remaining_issues
            identity.save()
            replaced_ids = [old_id for field, old_id in old_ids.items() if old_id and old_id != next_ids[field] and field in dict(data)]
            if replaced_ids:
                old_files = list(Attachment.objects.filter(pk__in=replaced_ids))
                from uploads.views import s3
                for old_file in old_files:
                    try:
                        s3().delete_object(Bucket=settings.AWS_STORAGE_BUCKET_NAME, Key=old_file.storage_key)
                    except Exception:
                        pass
                Attachment.objects.filter(pk__in=replaced_ids).delete()
            if request.user.role == User.Role.LAWYER:
                bar_attachment = _verified_attachment(request.user, data["bar_card_attachment_id"])
                profile = LawyerProfile.objects.select_for_update().get(user=request.user)
                profile.practice_address = data["practice_address"].strip()
                profile.bar_registration_date = data["bar_registration_date"]
                profile.latitude = data.get("latitude")
                profile.longitude = data.get("longitude")
                document = _save_registration_document(request.user, RegistrationDocument.Kind.LAWYER_BAR_CARD, bar_attachment)
                profile.bar_card_document = document
                profile.is_active = False
                profile.review_status = LawyerProfile.ReviewStatus.PENDING
                profile.save(update_fields=("bar_card_document", "practice_address", "bar_registration_date", "latitude", "longitude", "is_active", "review_status"))
            elif request.user.role == User.Role.LAW_OFFICE:
                office = LawOffice.objects.select_for_update().get(owner=request.user)
                registration_hash = _digest(data["registration_number"])
                if LawOffice.objects.filter(registration_number_hash=registration_hash).exclude(owner=request.user).exists():
                    raise Conflict("رقم تسجيل المكتب مستخدم بالفعل")
                license_attachment = _verified_attachment(request.user, data["office_license_attachment_id"])
                license_document = _save_registration_document(request.user, RegistrationDocument.Kind.OFFICE_LICENSE, license_attachment)
                office.legal_name = data["legal_name"].strip()
                office.registration_number = data["registration_number"].strip()
                office.registration_number_hash = registration_hash
                office.phone = data["office_phone"]
                office.address = data["office_address"].strip()
                office.license_document = license_document
                office.is_active = False
                office.is_approved = False
                office.save(update_fields=("legal_name", "registration_number", "registration_number_hash", "phone", "address", "license_document", "is_active", "is_approved"))
                LawyerProfile.objects.filter(office=office).update(is_active=False, review_status=LawyerProfile.ReviewStatus.PENDING)
        AuditLog.objects.create(actor=request.user, action="account.verification.submitted", object_type="IdentityProfile", object_id=str(request.user.pk))
        return Response({"status": "PENDING", "message": "تم إرسال المستندات للمراجعة، وسيبقى الحساب غير موثق حتى اعتمادها."}, status=202)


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
                "isActive": profile.is_active,
                "identityVerified": bool(
                    getattr(profile.user, "identity_profile", None)
                    and profile.user.identity_profile.verified_at
                ),
                "phoneVerified": bool(profile.user.phone_verified_at),
                "emailVerified": bool(profile.user.email_verified_at),
                "barCardVerified": bool(
                    profile.bar_card_document_id
                    and profile.bar_card_document.attachment.verified_at
                ),
                "verificationStatus": (
                    "VERIFIED" if profile.is_active and profile.review_status == LawyerProfile.ReviewStatus.APPROVED
                    else "REJECTED" if profile.review_status == LawyerProfile.ReviewStatus.REJECTED
                    else "PENDING_ADMIN_APPROVAL" if (
                        profile.user.phone_verified_at and profile.user.email_verified_at
                        and profile.bar_card_document_id
                        and profile.bar_card_document.attachment.verified_at
                        and getattr(profile.user, "identity_profile", None)
                        and profile.user.identity_profile.verified_at
                    ) else "PENDING_DATA"
                ),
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

    def post(self, request):
        require_verified_account(request.user)
        if request.user.role != User.Role.LAW_OFFICE:
            raise PermissionDenied("هذه الخدمة متاحة لمكاتب المحاماة فقط")
        office = getattr(request.user, "law_office", None)
        if not office or not office.is_active or not office.is_approved:
            raise PermissionDenied("يجب اعتماد المكتب قبل إضافة محامين")
        name = str(request.data.get("name", "")).strip()
        phone = str(request.data.get("phone", "")).strip().translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))
        phone = re.sub(r"[\s()-]", "", phone)
        if phone.startswith("+20"):
            phone = "0" + phone[3:]
        elif phone.startswith("0020"):
            phone = "0" + phone[4:]
        # The configured camel-case parser normalizes barNumber to bar_number.
        bar_number = str(request.data.get("bar_number", request.data.get("barNumber", ""))).strip()
        errors = {}
        existing_requested = bool(request.data.get("existing", request.data.get("registered", False)))
        if not existing_requested and len(name) < 2:
            errors["name"] = "أدخل اسم المحامي من حرفين على الأقل"
        if not re.fullmatch(r"01\d{9}", phone):
            errors["phone"] = "رقم الهاتف يجب أن يكون مصريًا ويبدأ بـ 01 ويتكون من 11 رقمًا"
        if not existing_requested and len(bar_number) < 3:
            errors["barNumber"] = "أدخل رقم كارنيه صحيحًا"
        if errors:
            raise ValidationError(errors)
        bar_hash = _digest(bar_number)
        existing = User.objects.filter(phone=phone).first()
        if existing_requested and not existing:
            raise ValidationError({"phone": "لا يوجد حساب محامٍ مسجل بهذا الرقم"})
        if existing:
            existing_profile = LawyerProfile.objects.filter(user=existing).first()
            if existing.role == User.Role.LAWYER and existing_profile and existing_profile.office_id is None:
                existing_profile.office = office
                existing_profile.is_active = False
                existing_profile.review_status = LawyerProfile.ReviewStatus.PENDING
                existing_profile.save(update_fields=("office", "is_active", "review_status"))
                AuditLog.objects.create(actor=request.user, action="law_office.lawyer.attached", object_type="LawyerProfile", object_id=str(existing.pk))
                return Response({"id": str(existing.pk), "name": existing.name, "phone": existing.phone, "reviewStatus": existing_profile.review_status, "isActive": existing_profile.is_active, "pendingAdminApproval": True}, status=202)
            raise Conflict("رقم الهاتف مستخدم بالفعل في حساب آخر", code="PHONE_ALREADY_USED")
        if LawyerProfile.objects.filter(bar_number_hash=bar_hash).exists():
            raise Conflict("رقم كارنيه المحاماة مستخدم بالفعل", code="BAR_NUMBER_ALREADY_USED")
        with transaction.atomic():
            lawyer = User.objects.create_user(phone=phone, name=name, role=User.Role.LAWYER)
            LawyerProfile.objects.create(user=lawyer, office=office, bar_number=bar_number, bar_number_hash=bar_hash, review_status=LawyerProfile.ReviewStatus.PENDING, is_active=False)
            AuditLog.objects.create(actor=request.user, action="law_office.lawyer.invited", object_type="LawyerProfile", object_id=str(lawyer.pk))
        return Response({"id": str(lawyer.pk), "name": lawyer.name, "phone": lawyer.phone, "reviewStatus": "PENDING", "isActive": False}, status=201)


class LawOfficeRemoveLawyerView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request, lawyer_id):
        if request.user.role != User.Role.LAW_OFFICE:
            raise PermissionDenied("هذه الخدمة متاحة لمكاتب المحاماة فقط")
        office = get_object_or_404(LawOffice, owner=request.user)
        profile = get_object_or_404(LawyerProfile, user_id=lawyer_id, office=office)
        profile.office = None
        profile.save(update_fields=("office",))
        AuditLog.objects.create(actor=request.user, action="law_office.lawyer.removed", object_type="LawyerProfile", object_id=str(lawyer_id))
        return Response(status=204)


class LawOfficeActivateLawyerView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        raise PermissionDenied("اعتماد المحامي وتوثيقه من اختصاص إدارة المنصة فقط. يمكن للمكتب متابعة حالة الطلب من تبويب الفريق.")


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
