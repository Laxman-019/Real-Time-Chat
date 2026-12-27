import os

from django.core.files.base import ContentFile
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from users.blocks import BLOCK_MESSAGES, private_block_reason

from .models import Message, Room
from .notify import notify_message_created

MAX_TARGETS = 5   # keep in sync with src/components/ForwardModal.jsx


class ForwardMessageView(APIView):
    """POST {"room_ids": [1, 2]}: copy a message into other chats I belong to."""

    def post(self, request, pk):
        source = get_object_or_404(Message.objects.filter(room__members=request.user), pk=pk)
        if source.deleted_at is not None or source.is_system:
            return Response({"detail": "This message can't be forwarded."}, status=400)

        ids = request.data.get("room_ids")
        if not isinstance(ids, list) or not ids or not all(isinstance(i, int) for i in ids):
            return Response({"detail": "room_ids must be a list of chat ids."}, status=400)
        ids = list(dict.fromkeys(ids))   # drop duplicates, keep order
        if len(ids) > MAX_TARGETS:
            return Response(
                {"detail": f"You can forward to at most {MAX_TARGETS} chats at once."}, status=400
            )

        rooms = list(Room.objects.filter(members=request.user, id__in=ids))
        if len(rooms) != len(ids):
            return Response({"detail": "You can only forward to chats you belong to."}, status=400)

        for room in rooms:
            reason = private_block_reason(room, request.user)
            if reason:
                return Response({"detail": BLOCK_MESSAGES[reason]}, status=403)

        try:
            with transaction.atomic():
                created = [self._copy(source, room, request.user) for room in rooms]
        except FileNotFoundError:
            return Response({"detail": "The original file is no longer available."}, status=400)

        for message in created:   # notify only after everything was saved
            notify_message_created(message)
        return Response({"forwarded_to": [m.room_id for m in created]}, status=201)

    @staticmethod
    def _copy(source, room, user):
        copy = Message(
            room=room,
            sender=user,
            text=source.text,
            is_forwarded=True,
            attachment_name=source.attachment_name,
            attachment_type=source.attachment_type,
            attachment_size=source.attachment_size,
            attachment_duration=source.attachment_duration,
        )
        if source.attachment:
            with source.attachment.open("rb") as handle:
                copy.attachment.save(
                    os.path.basename(source.attachment.name),
                    ContentFile(handle.read()),
                    save=False,
                )
        copy.save()
        return copy