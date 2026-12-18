from django.contrib import admin

from .models import AuditLog


@admin.register(AuditLog)
class AuditLogAdmin(admin.ModelAdmin):
    list_display = ("created_at", "actor", "action", "object_type", "object_id")
    list_filter = ("action", "object_type", "created_at")
    search_fields = ("actor__phone", "actor__email", "action", "object_type", "object_id")
    readonly_fields = ("actor", "action", "object_type", "object_id", "metadata", "created_at")
    date_hierarchy = "created_at"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.site_header = "مشوري | لوحة إدارة المنصة"
admin.site.site_title = "إدارة مشوري"
admin.site.index_title = "بيانات المنصة وقاعدة البيانات"
