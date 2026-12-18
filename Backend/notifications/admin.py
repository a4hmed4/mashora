from django.contrib import admin

from .models import DeviceToken, Notification


@admin.register(Notification)
class NotificationAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "title", "read_at", "created_at", "dedupe_key")
    list_filter = ("read_at", "created_at")
    search_fields = ("user__phone", "user__email", "title", "dedupe_key")
    readonly_fields = ("created_at",)
    autocomplete_fields = ("user",)
    date_hierarchy = "created_at"


@admin.register(DeviceToken)
class DeviceTokenAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "platform", "token_preview", "created_at")
    list_filter = ("platform", "created_at")
    search_fields = ("user__phone", "user__email", "token")
    readonly_fields = ("token", "created_at")
    autocomplete_fields = ("user",)

    @admin.display(description="رمز الجهاز")
    def token_preview(self, obj):
        return f"{obj.token[:12]}…"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False
