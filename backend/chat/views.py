import os

from django.contrib.auth.models import User
from django.db.models import (
    BooleanField, Count, DateTimeField, Exists, IntegerField, Max, OuterRef, Subquery, Value,
)
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from users.blocks import BLOCK_MESSAGES, blocked_either_way_ids, private_block_reason

from .models import Message, Room, RoomRead
from .notify import (
    notify_message_created, notify_message_deleted, notify_message_edited,
    notify_read_receipt, notify_room_created, notify_room_read,
)
from .serializers import CreateGroupSerializer, MessageSerializer, RoomSerializer
from .services import has_unread_mention, resolve_reply, save_mentions, unread_count_for
from .uploads import parse_duration, validate_attachment


def my_rooms(user):
    """Only this user's rooms, each annotated with unread_count, has_mention, is_muted."""
    read_row = RoomRead.objects.filter(room=OuterRef("pk"), user=user)
    last_read = read_row.values("last_read_id")[:1]
    muted = read_row.values("muted")[:1]
    pinned = read_row.values("pinned_at")[:1]

    unread = (
        Message.objects.filter(
            room=OuterRef("pk"),
            id__gt=OuterRef("last_read"),
            deleted_at__isnull=True,
            is_system=False,
        )
        .exclude(sender=user)
        .order_by()
        .values("room")
        .annotate(c=Count("id"))
        .values("c")
    )

    mention = Message.objects.filter(
        room=OuterRef("pk"),
        id__gt=OuterRef("last_read"),
        deleted_at__isnull=True,
        mentions=user,
    ).exclude(sender=user)

    return (
        Room.objects.filter(members=user)
        .annotate(last_read=Coalesce(Subquery(last_read), 0, output_field=IntegerField()))
        .annotate(
            is_muted=Coalesce(
                Subquery(muted, output_field=BooleanField()),
                Value(False),
                output_field=BooleanField(),
            )
        )
        .annotate(pinned_at=Subquery(pinned, output_field=DateTimeField()))
        .annotate(unread_count=Coalesce(Subquery(unread), 0, output_field=IntegerField()))
        .annotate(has_mention=Exists(mention))
        .prefetch_related("members__profile", "reads__user__profile")
    )

class MessagePagination(PageNumberPagination):
    page_size = 30
    page_size_query_param = "page_size"
    max_page_size = 100


class RoomListCreateView(APIView):
    def get(self, request):
        rooms = my_rooms(request.user)
        return Response(RoomSerializer(rooms, many=True, context={"request": request}).data)

    def post(self, request):
        serializer = CreateGroupSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        room = Room.objects.create(
            name=serializer.validated_data["name"],
            is_group=True,
            created_by=request.user,
        )
        members = User.objects.filter(id__in=serializer.validated_data["member_ids"])
        room.members.add(request.user, *members)
        notify_room_created(room, request.user)

        data = RoomSerializer(room, context={"request": request}).data
        return Response(data, status=status.HTTP_201_CREATED)


class PrivateRoomView(APIView):
    def post(self, request):
        try:
            user_id = int(request.data.get("user_id"))
        except (TypeError, ValueError):
            return Response({"detail": "A valid user_id is required."}, status=400)

        if user_id == request.user.id:
            return Response({"detail": "You cannot chat with yourself."}, status=400)

        other = get_object_or_404(User, id=user_id)

        room = (
            Room.objects.filter(is_group=False, members=request.user)
            .filter(members=other)
            .first()
        )
        created = False
        if room is None:
            if other.id in blocked_either_way_ids(request.user):
                return Response({"detail": "You can't message this person."}, status=403)
            room = Room.objects.create(is_group=False, created_by=request.user)
            room.members.add(request.user, other)
            notify_room_created(room, request.user)
            created = True

        data = RoomSerializer(room, context={"request": request}).data
        return Response(data, status=201 if created else 200)


class RoomDetailView(generics.RetrieveAPIView):
    serializer_class = RoomSerializer

    def get_queryset(self):
        return my_rooms(self.request.user)


class MessageListView(generics.ListAPIView):
    serializer_class = MessageSerializer
    pagination_class = MessagePagination

    def get_queryset(self):
        room = get_object_or_404(my_rooms(self.request.user), id=self.kwargs["room_id"])
        return (
            room.messages.select_related("sender__profile", "reply_to__sender")
            .prefetch_related("reactions", "mentions")
            .order_by("-timestamp", "-id")
        )


class MarkReadView(APIView):
    """POST {"last_read_id": N}: 'I have seen everything up to message N'."""

    def post(self, request, room_id):
        room = get_object_or_404(Room.objects.filter(members=request.user), id=room_id)
        latest = room.messages.aggregate(m=Max("id"))["m"] or 0

        try:
            target = int(request.data.get("last_read_id", latest))
        except (TypeError, ValueError):
            return Response({"detail": "last_read_id must be an integer."}, status=400)
        target = max(0, min(target, latest))   # clamp: can't "read" messages that don't exist

        obj, _ = RoomRead.objects.get_or_create(user=request.user, room=room)
        # Only ever move forward, so a late/out-of-order request can't un-read anything
        moved = RoomRead.objects.filter(pk=obj.pk, last_read_id__lt=target).update(
            last_read_id=target
        )

        unread = unread_count_for(room, request.user)
        notify_room_read(request.user, room.id, unread)   # sync my other tabs
        profile = getattr(request.user, "profile", None)
        if moved and (profile is None or profile.send_receipts):
            notify_read_receipt(request.user, room.id, target)   # tell the room
        return Response({
            "room_id": room.id,
            "unread_count": unread,
            "has_mention": has_unread_mention(room, request.user),
        })


class MessageDeleteView(APIView):
    def delete(self, request, pk):

        message = get_object_or_404(
            Message.objects.filter(room__members=request.user).select_related("room"),
            pk=pk,
        )
        if message.sender_id != request.user.id:
            return Response({"detail": "You can only delete your own messages."}, status=403)

        if message.deleted_at is None:
            if message.attachment:
                message.attachment.delete(save=False)   # removes the file from disk
            message.attachment_name = ""
            message.attachment_type = ""
            message.attachment_size = None
            message.deleted_at = timezone.now()
            message.text = ""
            message.save(update_fields=[
                "deleted_at", "text", "attachment",
                "attachment_name", "attachment_type", "attachment_size",
                "attachment_duration",
            ])
            notify_message_deleted(message)

        return Response(status=204)

    def patch(self, request, pk):
        message = get_object_or_404(
            Message.objects.filter(room__members=request.user).select_related("room"),
            pk=pk,
        )
        if message.sender_id != request.user.id:
            return Response({"detail": "You can only edit your own messages."}, status=403)
        if message.deleted_at is not None:
            return Response({"detail": "Deleted messages can't be edited."}, status=400)

        text = request.data.get("text")
        text = text.strip() if isinstance(text, str) else ""
        if not text:
            return Response({"detail": "Message cannot be empty."}, status=400)
        if len(text) > 2000:
            return Response({"detail": "Message too long (max 2000 characters)."}, status=400)

        if text != message.text:
            message.text = text
            message.edited_at = timezone.now()
            message.save(update_fields=["text", "edited_at"])
            save_mentions(message)
            notify_message_edited(message)

        return Response(MessageSerializer(message).data)


class MessageUploadView(APIView):
    """POST multipart: file (required) + text (optional caption)."""
    parser_classes = [MultiPartParser, FormParser]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "upload"

    def post(self, request, room_id):
        room = get_object_or_404(Room.objects.filter(members=request.user), id=room_id)

        reason = private_block_reason(room, request.user)
        if reason:
            return Response({"detail": BLOCK_MESSAGES[reason]}, status=403)

        upload = request.FILES.get("file")
        if upload is None:
            return Response({"detail": "No file was sent."}, status=400)

        content_type, error = validate_attachment(upload)
        if error:
            return Response({"detail": error}, status=400)

        caption = request.data.get("text", "")
        caption = caption.strip() if isinstance(caption, str) else ""
        if len(caption) > 2000:
            return Response({"detail": "Caption too long (max 2000 characters)."}, status=400)

        message = Message.objects.create(
            room=room,
            sender=request.user,
            text=caption,
            attachment=upload,
            attachment_name=os.path.basename(upload.name)[:255],
            attachment_type=content_type,
            attachment_size=upload.size,
            attachment_duration=(
                parse_duration(request.data.get("duration"))
                if content_type.startswith("audio/")
                else None
            ),
            reply_to=resolve_reply(room.id, request.data.get("reply_to")),
        )
        save_mentions(message)
        notify_message_created(message)
        return Response(MessageSerializer(message).data, status=201)