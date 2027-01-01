import io
import logging
import uuid

import boto3
from botocore.config import Config
from django.conf import settings
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView

from consultations.models import Attachment
from core.models import AuditLog
from core.permissions import IsClientLawyerOrOffice, account_is_verified, can_access_consultation, require_verified_account
from core.pagination import DefaultCursorPagination
from accounts.models import User

from .serializers import (
    ConfirmUploadResponseSerializer,
    DownloadResponseSerializer,
    PresignResponseSerializer,
    PresignSerializer,
)

logger = logging.getLogger(__name__)


def s3(public=False):
    return boto3.client(
        "s3",
        endpoint_url=settings.AWS_S3_PUBLIC_ENDPOINT_URL
        if public
        else settings.AWS_S3_ENDPOINT_URL,
        aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
        aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
        region_name=settings.AWS_S3_REGION_NAME,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}),
    )


def ensure_bucket(client, *, configure_cors=True):
    try:
        client.head_bucket(Bucket=settings.AWS_STORAGE_BUCKET_NAME)
    except Exception:
        client.create_bucket(Bucket=settings.AWS_STORAGE_BUCKET_NAME)
    if configure_cors and settings.CORS_ALLOWED_ORIGINS:
        client.put_bucket_cors(
            Bucket=settings.AWS_STORAGE_BUCKET_NAME,
            CORSConfiguration={
                "CORSRules": [
                    {
                        "AllowedOrigins": settings.CORS_ALLOWED_ORIGINS,
                        "AllowedMethods": ["GET", "PUT", "HEAD"],
                        "AllowedHeaders": ["*"],
                        "ExposeHeaders": ["ETag"],
                        "MaxAgeSeconds": 300,
                    }
                ]
            },
        )


class PresignView(APIView):
    permission_classes = [IsClientLawyerOrOffice]

    @extend_schema(request=PresignSerializer, responses={201: PresignResponseSerializer})
    def post(self, request):
        if not account_is_verified(request.user) and request.data.get("purpose") != "VERIFICATION":
            require_verified_account(request.user)
        ser = PresignSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        key = f"{request.user.id}/{uuid.uuid4()}"
        attachment = Attachment.objects.create(
            uploader=request.user,
            kind=d["kind"],
            file_name=d["file_name"],
            mime_type=d["mime_type"],
            size_bytes=d["size_bytes"],
            storage_key=key,
        )
        client = s3()
        ensure_bucket(client)
        url = s3(public=True).generate_presigned_url(
            "put_object",
            Params={
                "Bucket": settings.AWS_STORAGE_BUCKET_NAME,
                "Key": key,
            },
            ExpiresIn=300,
        )
        return Response(
            {"attachmentId": attachment.id, "uploadUrl": url, "expiresIn": 300}, status=201
        )


class DirectUploadView(APIView):
    permission_classes = [IsClientLawyerOrOffice]

    def post(self, request):
        if not account_is_verified(request.user) and request.data.get("purpose") != "VERIFICATION":
            require_verified_account(request.user)
        upload = request.FILES.get("file")
        if not upload:
            return Response({"error": {"code": "FILE_REQUIRED", "message": "اختر ملفًا أولاً", "details": {}}}, status=400)
        if upload.size <= 0 or upload.size > 100 * 1024 * 1024:
            return Response({"error": {"code": "INVALID_UPLOAD", "message": "حجم الملف يجب ألا يتجاوز 100 ميجابايت", "details": {}}}, status=400)
        key = f"{request.user.id}/{uuid.uuid4()}"
        try:
            client = s3()
            ensure_bucket(client, configure_cors=False)
            client.put_object(
                Bucket=settings.AWS_STORAGE_BUCKET_NAME,
                Key=key,
                Body=upload,
                ContentType=upload.content_type or "application/octet-stream",
            )
        except Exception:
            logger.exception("Direct upload to object storage failed")
            return Response(
                {
                    "error": {
                        "code": "STORAGE_UNAVAILABLE",
                        "message": "خدمة تخزين الملفات غير متاحة. شغّل object-storage ثم حاول مرة أخرى.",
                        "details": {},
                    }
                },
                status=503,
            )
        kind = request.data.get("kind", "DOCUMENT")
        if kind not in {Attachment.Kind.DOCUMENT, Attachment.Kind.PDF, Attachment.Kind.IMAGE, Attachment.Kind.VOICE}:
            kind = Attachment.Kind.DOCUMENT
        attachment = Attachment.objects.create(
            uploader=request.user,
            kind=kind,
            file_name=upload.name[:255],
            mime_type=upload.content_type or "application/octet-stream",
            size_bytes=upload.size,
            storage_key=key,
            verified_at=timezone.now(),
        )
        return Response({"verified": True, "attachmentId": attachment.id}, status=201)


class ConfirmUpload(APIView):
    permission_classes = [IsClientLawyerOrOffice]

    @extend_schema(request=None, responses={200: ConfirmUploadResponseSerializer})
    def post(self, request, pk):
        a = get_object_or_404(Attachment, pk=pk, uploader=request.user)
        meta = s3().head_object(Bucket=settings.AWS_STORAGE_BUCKET_NAME, Key=a.storage_key)
        actual_size = int(meta.get("ContentLength", 0))
        response = s3().get_object(Bucket=settings.AWS_STORAGE_BUCKET_NAME, Key=a.storage_key)
        data = response["Body"].read(100 * 1024 * 1024 + 1)
        size_limit = 5 * 1024 * 1024 if a.kind == "VOICE" else 100 * 1024 * 1024
        real = None
        if data.startswith(b"%PDF-"):
            real = "application/pdf"
        elif data.startswith(b"\xff\xd8\xff"):
            real = "image/jpeg"
        elif data.startswith(b"\x89PNG\r\n\x1a\n"):
            real = "image/png"
        elif data.startswith(b"GIF87a") or data.startswith(b"GIF89a"):
            real = "image/gif"
        elif data.startswith(b"BM"):
            real = "image/bmp"
        elif len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
            real = "image/webp"
        elif data.startswith((b"II*\x00", b"MM\x00*")):
            real = "image/tiff"
        elif len(data) >= 12 and data[4:8] == b"ftyp" and data[8:12] in {b"heic", b"heix", b"hevc", b"mif1", b"msf1"}:
            real = "image/heic"
        elif len(data) >= 8 and data[4:8] == b"ftyp":
            real = "audio/mp4"
        elif data.startswith(b"\x1a\x45\xdf\xa3"):
            real = "audio/webm"
        elif (
            data.startswith(b"ADIF")
            or data[0:1] == b"\xff"
            and len(data) > 1
            and data[1] & 0xF6 == 0xF0
        ):
            real = "audio/aac"
        # Generic consultation files intentionally do not require a known extension
        # or magic signature. Storage size and complete-upload checks still apply.
        if a.kind != "DOCUMENT" and (
            real not in {a.mime_type, "audio/mp4" if a.mime_type == "audio/x-m4a" else a.mime_type, "image/jpeg" if a.mime_type == "image/jpg" else a.mime_type}
            or actual_size <= 0
            or actual_size > size_limit
            or len(data) != actual_size
        ):
            s3().delete_object(Bucket=settings.AWS_STORAGE_BUCKET_NAME, Key=a.storage_key)
            reason = "نوع الصورة الفعلي لا يطابق نوع الملف" if real not in {a.mime_type, "audio/mp4" if a.mime_type == "audio/x-m4a" else a.mime_type, "image/jpeg" if a.mime_type == "image/jpg" else a.mime_type} else "حجم الملف الفعلي فارغ أو يتجاوز الحد المسموح" if actual_size <= 0 or actual_size > size_limit else "تعذر قراءة الملف كاملًا من التخزين"
            return Response(
                {
                    "error": {
                        "code": "INVALID_UPLOAD",
                        "message": reason,
                        "details": {"detectedMimeType": real or "UNKNOWN", "declaredMimeType": a.mime_type, "actualSizeBytes": actual_size, "maxSizeBytes": size_limit},
                    }
                },
                status=400,
            )
        if a.size_bytes != actual_size:
            a.size_bytes = actual_size
        if a.kind == "VOICE":
            from mutagen import File as MutagenFile

            try:
                media = MutagenFile(io.BytesIO(data))
            except Exception:
                media = None
            duration = getattr(getattr(media, "info", None), "length", None)
            if duration is None or duration <= 0 or duration > 300:
                s3().delete_object(Bucket=settings.AWS_STORAGE_BUCKET_NAME, Key=a.storage_key)
                return Response(
                    {
                        "error": {
                            "code": "INVALID_VOICE_DURATION",
                            "message": "يجب ألا تتجاوز الملاحظة الصوتية خمس دقائق",
                            "details": {},
                        }
                    },
                    status=400,
                )
            a.duration_sec = round(duration)
        a.verified_at = timezone.now()
        a.save(update_fields=["verified_at", "size_bytes", "duration_sec"])
        return Response({"verified": True, "attachmentId": a.id})


class ProfessionalFileRecordsView(APIView):
    """List consultation files visible to the assigned lawyer or owning office."""

    permission_classes = [IsClientLawyerOrOffice]

    def get(self, request):
        if request.user.role not in (User.Role.LAWYER, User.Role.LAW_OFFICE):
            raise PermissionDenied("سجل ملفات القضايا متاح للمحامين والمكاتب فقط")
        if request.user.role == User.Role.LAWYER:
            scope = Q(consultation__lawyer=request.user)
        else:
            scope = Q(consultation__lawyer__lawyer_profile__office__owner=request.user)
        files = Attachment.objects.filter(
            scope,
            consultation__isnull=False,
            verified_at__isnull=False,
        ).select_related("consultation", "consultation__client", "consultation__lawyer").order_by("-created_at", "-id")
        paginator = DefaultCursorPagination()
        page = paginator.paginate_queryset(files, request, view=self)
        results = []
        for attachment in page:
            consultation = attachment.consultation
            client = consultation.client
            lawyer = consultation.lawyer
            results.append({
                "id": attachment.id,
                "fileName": attachment.file_name,
                "mimeType": attachment.mime_type,
                "sizeBytes": attachment.size_bytes,
                "createdAt": attachment.created_at,
                "consultation": {
                    "id": str(consultation.id),
                    "publicNumber": consultation.public_number,
                    "title": consultation.title,
                    "specialty": consultation.specialty,
                    "status": consultation.status,
                    "createdAt": consultation.created_at,
                },
                "owner": {
                    "id": str(client.id),
                    "name": client.name,
                    "phone": client.phone,
                    "email": client.email,
                },
                "assignedLawyer": {
                    "id": str(lawyer.id) if lawyer else None,
                    "name": lawyer.name if lawyer else None,
                },
            })
        return paginator.get_paginated_response(results)


class DownloadView(APIView):
    @extend_schema(responses={200: DownloadResponseSerializer})
    def get(self, request, pk):
        a = get_object_or_404(Attachment, pk=pk)
        actor = request.user
        if a.consultation_id and request.headers.get("X-Acting-Lawyer-Id"):
            from chat.views import acting_chat_user
            actor = acting_chat_user(request, a.consultation)
        authorized = bool(
            a.consultation_id and can_access_consultation(actor, a.consultation)
        )
        if not authorized and not a.consultation_id:
            from accounts.models import IdentityProfile, RegistrationDocument, User
            from lawyers.models import LawyerProfile

            authorized = (
                IdentityProfile.objects.filter(user=request.user)
                .filter(Q(id_front=a) | Q(id_back=a) | Q(selfie_front=a) | Q(selfie_left=a) | Q(selfie_right=a))
                .exists()
                or RegistrationDocument.objects.filter(user=request.user, attachment=a).exists()
                or User.objects.filter(pk=request.user.pk, profile_image=a).exists()
                or request.user.role in (User.Role.ADMIN, User.Role.MANAGER)
                or LawyerProfile.objects.filter(
                    office__owner=request.user,
                    bar_card_document__attachment=a,
                ).exists()
                or LawyerProfile.objects.filter(
                    profile_image=a,
                    is_active=True,
                    review_status=LawyerProfile.ReviewStatus.APPROVED,
                ).exists()
                or LawyerProfile.objects.filter(profile_image=a, user=request.user).exists()
            )
        if not authorized:
            raise PermissionDenied("لا تملك صلاحية تنزيل هذا الملف")
        if not a.verified_at:
            raise PermissionDenied("لم يتم التحقق من الملف بعد")
        AuditLog.objects.create(
            actor=request.user,
            action="file.download",
            object_type="Attachment",
            object_id=str(a.id),
        )
        url = s3(public=True).generate_presigned_url(
            "get_object",
            Params={"Bucket": settings.AWS_STORAGE_BUCKET_NAME, "Key": a.storage_key},
            ExpiresIn=120,
        )
        return Response({"downloadUrl": url, "expiresIn": 120})
