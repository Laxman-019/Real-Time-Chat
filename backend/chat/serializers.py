from django.contrib.auth.models import User
from rest_framework import serializers

from users.blocks import block_sets_for_request
from users.serializers import MemberSerializer, UserSerializer

from .models import Message, Room, RoomRead
from .services import summarize_reactions, unread_count_for


class MessageSerializer(serializers.ModelSerializer):
    sender = UserSerializer(read_only=True)
    is_deleted = serializers.SerializerMethodField()
    attachment_url = serializers.SerializerMethodField()
    reply_to = serializers.SerializerMethodField()
    reactions = serializers.SerializerMethodField()
    mentions = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = (
            "id", "room", "sender", "text", "timestamp", "edited_at", "is_deleted",
            "attachment_url", "attachment_name", "attachment_type", "attachment_size",
            "attachment_duration", "reply_to", "reactions", "is_system", "mentions",
            "is_forwarded", "pinned_at",
        )
        read_only_fields = fields

    def get_is_deleted(self, obj):
        return obj.deleted_at is not None

    def get_attachment_url(self, obj):
        if obj.deleted_at is not None or not obj.attachment:
            return None
        return obj.attachment.url

    def get_reply_to(self, obj):
        original = obj.reply_to
        if original is None:
            return None
        deleted = original.deleted_at is not None
        return {
            "id": original.id,
            "sender": {"id": original.sender_id, "username": original.sender.username},
            "text": "" if deleted else original.text[:120],
            "is_deleted": deleted,
            "attachment_name": "" if deleted else original.attachment_name,
            "attachment_type": "" if deleted else original.attachment_type,
        }

    def get_reactions(self, obj):
        if obj.deleted_at is not None:
            return []
        return summarize_reactions(obj.reactions.all())

    def get_mentions(self, obj):
        if obj.deleted_at is not None:
            return []
        return [{"id": u.id, "username": u.username} for u in obj.mentions.all()]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.deleted_at is not None:
            data["text"] = ""
            data["attachment_name"] = ""
            data["attachment_type"] = ""
            data["attachment_size"] = None
            data["attachment_duration"] = None
            data["pinned_at"] = None
        return data


class RoomSerializer(serializers.ModelSerializer):
    members = MemberSerializer(many=True, read_only=True)
    display_name = serializers.SerializerMethodField()
    last_message = serializers.SerializerMethodField()
    unread_count = serializers.SerializerMethodField()
    has_mention = serializers.SerializerMethodField()
    is_muted = serializers.SerializerMethodField()
    is_blocked = serializers.SerializerMethodField()
    pinned_at = serializers.SerializerMethodField()
    archived_at = serializers.SerializerMethodField()
    read_state = serializers.SerializerMethodField()
    my_last_read_id = serializers.SerializerMethodField()

    class Meta:
        model = Room
        fields = (
            "id", "name", "is_group", "members",
            "display_name", "last_message", "unread_count",
            "has_mention", "is_muted", "is_blocked", "pinned_at", "archived_at",
            "read_state", "my_last_read_id", "created_by", "created_at",
        )

    def get_display_name(self, obj):
        if obj.is_group:
            return obj.name
        request = self.context.get("request")
        if request:
            for member in obj.members.all():
                if member.id != request.user.id:
                    profile = getattr(member, "profile", None)
                    return (profile.display_name if profile else "") or member.username
        return obj.name or "Private chat"

    def get_last_message(self, obj):
        msg = (
            obj.messages
            .filter(deleted_at__isnull=True)
            .select_related("sender__profile", "reply_to__sender")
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

    def get_has_mention(self, obj):
        return bool(getattr(obj, "has_mention", False))

    def get_is_muted(self, obj):
        annotated = getattr(obj, "is_muted", None)
        if annotated is not None:
            return bool(annotated)
        request = self.context.get("request")
        if not request:
            return False
        return RoomRead.objects.filter(room=obj, user=request.user, muted=True).exists()

    def get_is_blocked(self, obj):
        if obj.is_group:
            return False
        request = self.context.get("request")
        if request is None:
            return False
        mine, _ = block_sets_for_request(request)
        return any(m.id in mine for m in obj.members.all() if m.id != request.user.id)

    def get_pinned_at(self, obj):
        if "pinned_at" in obj.__dict__:   # annotated by my_rooms
            value = obj.pinned_at
        else:
            request = self.context.get("request")
            value = (
                RoomRead.objects.filter(room=obj, user=request.user)
                .values_list("pinned_at", flat=True)
                .first()
                if request
                else None
            )
        return value.isoformat() if value else None

    def get_archived_at(self, obj):
        request = self.context.get("request")
        if request is None:
            return None
        for read in obj.reads.all():   # prefetched by my_rooms, so this costs no extra query
            if read.user_id == request.user.id:
                return read.archived_at.isoformat() if read.archived_at else None
        return None

    def get_read_state(self, obj):
        state = {}
        for r in obj.reads.all():
            profile = getattr(r.user, "profile", None)
            if profile is None or profile.send_receipts:
                state[str(r.user_id)] = r.last_read_id
        return state

    def get_my_last_read_id(self, obj):
        """My own read position. Unlike read_state, it never depends on the receipts setting."""
        annotated = getattr(obj, "last_read", None)
        if annotated is not None:
            return annotated
        request = self.context.get("request")
        if not request:
            return 0
        return (
            RoomRead.objects.filter(room=obj, user=request.user)
            .values_list("last_read_id", flat=True)
            .first()
            or 0
        )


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