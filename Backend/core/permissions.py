from rest_framework.permissions import BasePermission
from django.core.exceptions import ObjectDoesNotExist

from accounts.models import User
from rest_framework.exceptions import PermissionDenied


class IsRole(BasePermission):
    roles = ()

    def has_permission(self, request, view):
        return bool(
            request.user and request.user.is_authenticated and request.user.role in self.roles
        )


class IsClient(IsRole):
    roles = (User.Role.CLIENT,)


class IsLawyer(IsRole):
    roles = (User.Role.LAWYER,)


class IsLawOffice(IsRole):
    roles = (User.Role.LAW_OFFICE,)


class IsStaffRole(IsRole):
    roles = (User.Role.MANAGER, User.Role.ADMIN)


class IsAdmin(IsRole):
    roles = (User.Role.ADMIN,)


def account_is_verified(user):
    if not user or not user.is_authenticated:
        return False
    if user.role in (User.Role.ADMIN, User.Role.MANAGER):
        return True
    try:
        identity = user.identity_profile
        identity_verified = bool(
            identity.verified_at
            and identity.id_front_id
            and identity.id_back_id
            and identity.selfie_front_id
            and identity.selfie_left_id
            and identity.selfie_right_id
        )
    except ObjectDoesNotExist:
        return False
    if not (user.phone_verified_at and user.email_verified_at and identity_verified):
        return False
    if user.role == User.Role.LAWYER:
        try:
            profile = user.lawyer_profile
            return bool(
                profile.is_active
                and profile.review_status == "APPROVED"
                and profile.bar_card_document_id
                and profile.bar_card_document.attachment.verified_at
            )
        except ObjectDoesNotExist:
            return False
    if user.role == User.Role.LAW_OFFICE:
        try:
            office = user.law_office
            return bool(
                office.is_active
                and office.is_approved
                and office.license_document_id
                and office.license_document.attachment.verified_at
            )
        except ObjectDoesNotExist:
            return False
    return True


def require_verified_account(user):
    if not account_is_verified(user):
        raise PermissionDenied("أكمل توثيق الهوية والبريد الإلكتروني لتفعيل الإجراءات. يمكنك تصفح الاستشارات والخدمات حتى ذلك الحين.")


class IsClientOrLawyer(IsRole):
    roles = (User.Role.CLIENT, User.Role.LAWYER)


class IsClientLawyerOrOffice(IsRole):
    roles = (User.Role.CLIENT, User.Role.LAWYER, User.Role.LAW_OFFICE)


class IsVerifiedRole(IsRole):
    def has_permission(self, request, view):
        return super().has_permission(request, view) and account_is_verified(request.user)


class IsVerifiedAccount(BasePermission):
    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and account_is_verified(request.user))


class IsVerifiedClient(IsVerifiedRole):
    roles = (User.Role.CLIENT,)


class IsVerifiedLawyer(IsVerifiedRole):
    roles = (User.Role.LAWYER,)


class IsVerifiedLawOffice(IsVerifiedRole):
    roles = (User.Role.LAW_OFFICE,)


class IsConsultationParticipant(BasePermission):
    def has_object_permission(self, request, view, obj):
        return (
            request.user.role in (User.Role.ADMIN, User.Role.MANAGER)
            or obj.client_id == request.user.id
            or obj.lawyer_id == request.user.id
        )


def can_access_consultation(user, consultation):
    if not user.is_authenticated:
        return False
    if user.role in (User.Role.ADMIN, User.Role.MANAGER):
        return True
    if consultation.client_id == user.id:
        return True
    if consultation.lawyer_id == user.id:
        return consultation.lawyer_hidden_at is None
    if user.role == User.Role.LAWYER and consultation.status == "AVAILABLE":
        from lawyers.models import LawyerProfile

        return LawyerProfile.objects.filter(
            user=user,
            is_active=True,
            specialties__contains=[consultation.specialty],
        ).exists()
    return False
