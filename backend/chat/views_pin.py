from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Room, RoomRead
from .notify import notify_room_pinned

MAX_PINNED = 3   # keep in sync with MAX_PINNED in src/pages/Chat.jsx


class RoomPinView(APIView):
    """POST {"pinned": true|false}: pin or unpin a chat for me only."""

    def post(self, request, room_id):
        room = get_object_or_404(Room.objects.filter(members=request.user), id=room_id)
        pinned = request.data.get("pinned")
        if not isinstance(pinned, bool):
            return Response({"detail": "pinned must be true or false."}, status=400)

        read, _ = RoomRead.objects.get_or_create(user=request.user, room=room)

        if pinned and read.archived_at is not None:
            return Response({"detail": "Unarchive this chat before pinning it."}, status=400)

        if pinned and read.pinned_at is None:
            count = RoomRead.objects.filter(
                user=request.user, pinned_at__isnull=False, room__members=request.user
            ).count()
            if count >= MAX_PINNED:
                return Response(
                    {"detail": f"You can pin at most {MAX_PINNED} chats."}, status=400
                )
            read.pinned_at = timezone.now()
            read.save(update_fields=["pinned_at"])
        elif not pinned and read.pinned_at is not None:
            read.pinned_at = None
            read.save(update_fields=["pinned_at"])

        value = read.pinned_at.isoformat() if read.pinned_at else None
        notify_room_pinned(request.user, room.id, value)
        return Response({"room_id": room.id, "pinned_at": value})