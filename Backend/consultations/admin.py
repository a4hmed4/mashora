from django.contrib import admin

from .models import Attachment, Consultation, Rating


class ReadOnlyAdmin(admin.ModelAdmin):
    def get_readonly_fields(self, request, obj=None):
        return tuple(field.name for field in self.model._meta.fields)

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Consultation)
class ConsultationAdmin(ReadOnlyAdmin):
    list_display = (
        "public_number",
        "status",
        "specialty",
        "title",
        "client",
        "lawyer",
        "price",
        "currency",
        "created_at",
    )
    list_filter = ("status", "specialty", "currency", "created_at")
    search_fields = (
        "public_number",
        "title",
        "client__phone",
        "client__email",
        "lawyer__phone",
        "lawyer__email",
    )
    date_hierarchy = "created_at"
    list_select_related = ("client", "lawyer")


@admin.register(Attachment)
class AttachmentAdmin(ReadOnlyAdmin):
    list_display = (
        "id",
        "file_name",
        "kind",
        "mime_type",
        "size_bytes",
        "uploader",
        "consultation",
        "verified_at",
        "created_at",
    )
    list_filter = ("kind", "mime_type", "verified_at", "created_at")
    search_fields = ("file_name", "storage_key", "uploader__phone", "uploader__email", "consultation__public_number")
    autocomplete_fields = ("consultation", "message", "uploader")
    date_hierarchy = "created_at"
    list_select_related = ("uploader", "consultation")


@admin.register(Rating)
class RatingAdmin(ReadOnlyAdmin):
    list_display = (
        "consultation",
        "lawyer",
        "stars",
        "comment",
        "office",
        "office_stars",
        "office_comment",
        "created_at",
    )
    list_filter = ("stars", "created_at")
    search_fields = ("consultation__public_number", "lawyer__phone", "office__legal_name", "comment", "office_comment")
    list_select_related = ("consultation", "lawyer", "office")
    date_hierarchy = "created_at"
