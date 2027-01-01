from drf_spectacular.utils import extend_schema
from django.utils import timezone
from rest_framework import serializers
from rest_framework.generics import ListAPIView
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import DeviceToken, Notification


class NotificationSchemaSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    title = serializers.CharField()
    body = serializers.CharField()
    data = serializers.DictField()
    readAt = serializers.DateTimeField(allow_null=True)
    createdAt = serializers.DateTimeField()


class DeviceRegistrationSerializer(serializers.Serializer):
    expo_push_token = serializers.CharField(max_length=500)
    platform = serializers.CharField(max_length=20, default="EXPO")


class DeviceRegistrationResponseSerializer(serializers.Serializer):
    registered = serializers.BooleanField()


class Notifications(ListAPIView):
    serializer_class = NotificationSchemaSerializer

    def get_queryset(self):
        return Notification.objects.filter(user=self.request.user).order_by("-created_at", "-id")

    def list(self, request, *a, **kw):
        page = self.paginate_queryset(self.get_queryset())
        results = [
            {
                "id": n.id,
                "title": n.title,
                "body": n.body,
                "data": n.data,
                "readAt": n.read_at,
                "createdAt": n.created_at,
            }
            for n in page
        ]
        return self.get_paginated_response(results)


class Device(APIView):
    @extend_schema(
        request=DeviceRegistrationSerializer,
        responses={201: DeviceRegistrationResponseSerializer},
    )
    def post(self, request):
        serializer = DeviceRegistrationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        token = serializer.validated_data["expo_push_token"]
        platform = serializer.validated_data["platform"]
        DeviceToken.objects.update_or_create(
            token=token, defaults={"user": request.user, "platform": platform}
        )
        return Response({"registered": True}, status=201)


class NotificationUnreadCount(APIView):
    def get(self, request):
        return Response({"count": Notification.objects.filter(user=request.user, read_at__isnull=True).count()})


class NotificationReadAll(APIView):
    def post(self, request):
        Notification.objects.filter(user=request.user, read_at__isnull=True).update(read_at=timezone.now())
        return Response({"marked": True})
