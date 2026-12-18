from rest_framework.permissions import BasePermission

from accounts.models import User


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


class IsStaffRole(IsRole):
    roles = (User.Role.MANAGER, User.Role.ADMIN)


class IsAdmin(IsRole):
    roles = (User.Role.ADMIN,)


class IsClientOrLawyer(IsRole):
    roles = (User.Role.CLIENT, User.Role.LAWYER)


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
    if consultation.client_id == user.id or consultation.lawyer_id == user.id:
        return True
    if user.role == User.Role.LAWYER and consultation.status == "AVAILABLE":
        from lawyers.models import LawyerProfile

        return LawyerProfile.objects.filter(
            user=user,
            is_active=True,
            specialties__contains=[consultation.specialty],
        ).exists()
    return False
