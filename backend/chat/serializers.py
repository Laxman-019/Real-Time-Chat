from rest_framework import serializers
from django.contrib.auth.models import User

from users.serializers import UserSerializer
from .models import Room, Message
from .services import unread_count_for


class MessageSerializer(serializers.ModelSerializer):
    sender = UserSerializer(read_only=True)
    is_deleted = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = ("id", "room", "sender", "text", "timestamp", "edited_at", "is_deleted")
        read_only_fields = ("id", "sender", "timestamp", "edited_at")

    def get_is_deleted(self, obj):
        return obj.deleted_at is not None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.deleted_at is not None:
            data["text"] = ""  
        return data


class RoomSerializer(serializers.ModelSerializer):
    members = UserSerializer(many=True, read_only=True)
    display_name = serializers.SerializerMethodField()
    last_message = serializers.SerializerMethodField()
    unread_count = serializers.SerializerMethodField()
    read_state = serializers.SerializerMethodField()

    class Meta:
        model = Room
        fields = (
            "id", "name", "is_group", "members",
            "display_name", "last_message", "unread_count",
            "read_state", "created_at",
        )

    def get_display_name(self, obj):
        if obj.is_group:
            return obj.name
        request = self.context.get("request")
        if request:
            for member in obj.members.all():
                if member.id != request.user.id:
                    return member.username
        return obj.name or "Private chat"

    def get_last_message(self, obj):
        msg = (
            obj.messages
            .filter(deleted_at__isnull=True)   
            .order_by("-timestamp")
            .first()
        )
        return MessageSerializer(msg).data if msg else None

    def get_unread_count(self, obj):
        annotated = getattr(obj, "unread_count", None)
        if annotated is not None:
            return annotated
        request = self.context.get("request")
        return unread_count_for(obj, request.user) if request else 0
    
    def get_read_state(self, obj):
        return {str(r.user_id): r.last_read_id for r in obj.reads.all()}


class CreateGroupSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100)
    member_ids = serializers.ListField(
        child=serializers.IntegerField(), allow_empty=False
    )

    def validate_member_ids(self, ids):
        ids = set(ids)
        if User.objects.filter(id__in=ids).count() != len(ids):
            raise serializers.ValidationError("One or more users do not exist.")
        return list(ids)
    

