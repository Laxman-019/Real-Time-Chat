from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from users.blocks import BLOCK_MESSAGES, private_block_reason

from .models import Message, Room
from .notify import notify_message_created, notify_pins_changed
from .serializers import MessageSerializer

MAX_PINNED_MESSAGES = 3


def pinned_messages(room_id):
    """The chat's pinned messages, newest pin first. Deleted messages never count."""
    return list(
        Message.objects.filter(room_id=room_id, pinned_at__isnull=False, deleted_at__isnull=True)
        .select_related("sender__profile", "reply_to__sender")
        .prefetch_related("reactions", "mentions")
        .order_by("-pinned_at", "-id")[:MAX_PINNED_MESSAGES]
    )


def pin_message(message):
    """Pins a message. Pins beyond the limit (the oldest) and pins left on deleted messages are released."""
    with transaction.atomic():
        message.pinned_at = timezone.now()
        message.save(update_fields=["pinned_at"])

        keep = list(
            Message.objects.filter(
                room_id=message.room_id, pinned_at__isnull=False, deleted_at__isnull=True
            )
            .order_by("-pinned_at", "-id")
            .values_list("id", flat=True)[:MAX_PINNED_MESSAGES]
        )
        Message.objects.filter(room_id=message.room_id, pinned_at__isnull=False).exclude(
            id__in=keep
        ).update(pinned_at=None)


class RoomPinsView(APIView):
    """GET the pinned messages of a chat I belong to."""

    def get(self, request, room_id):
        room = get_object_or_404(Room.objects.filter(members=request.user), id=room_id)
        pins = MessageSerializer(pinned_messages(room.id), many=True).data
        return Response({"pins": pins})


class MessagePinView(APIView):
    """POST {"pinned": true|false}: pin or unpin a message for everyone in the chat."""

    def post(self, request, pk):
        message = get_object_or_404(
            Message.objects.filter(room__members=request.user).select_related("room"), pk=pk
        )
        if message.deleted_at is not None or message.is_system:
            return Response({"detail": "This message can't be pinned."}, status=400)

        pinned = request.data.get("pinned")
        if not isinstance(pinned, bool):
            return Response({"detail": "pinned must be true or false."}, status=400)

        reason = private_block_reason(message.room, request.user)
        if reason:
            return Response({"detail": BLOCK_MESSAGES[reason]}, status=403)

        changed = False
        if pinned and message.pinned_at is None:
            pin_message(message)
            changed = True
            notice = Message.objects.create(
                room=message.room,
                sender=request.user,
                text=f"{request.user.username} pinned a message",
                is_system=True,
            )
            notify_message_created(notice)
        elif not pinned and message.pinned_at is not None:
            message.pinned_at = None
            message.save(update_fields=["pinned_at"])
            changed = True

        pins = MessageSerializer(pinned_messages(message.room_id), many=True).data
        if changed:
            notify_pins_changed(message.room_id, pins)
        return Response({"pins": pins})