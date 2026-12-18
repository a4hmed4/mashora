from django.contrib import admin

from .models import Message


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ("id", "consultation", "sender", "kind", "message_preview", "attachment", "created_at")
    list_filter = ("kind", "created_at")
    search_fields = ("consultation__public_number", "sender__phone", "sender__email")
    autocomplete_fields = ("consultation", "sender", "attachment")
    readonly_fields = ("created_at",)
    date_hierarchy = "created_at"
    list_select_related = ("consultation", "sender", "attachment")

    @admin.display(description="محتوى الرسالة")
    def message_preview(self, obj):
        return obj.text[:100]
