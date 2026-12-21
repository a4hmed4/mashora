from django.contrib import admin

from .models import PlatformWithdrawal


@admin.register(PlatformWithdrawal)
class PlatformWithdrawalAdmin(admin.ModelAdmin):
    list_display = ("id", "amount", "method", "status", "created_by", "created_at", "paid_at")
    list_filter = ("status", "method", "created_at")
    search_fields = ("created_by__name",)
    readonly_fields = ("created_at", "paid_at", "paid_by")
