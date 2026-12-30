from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Room, RoomRead
from .notify import notify_room_archived, notify_room_pinned


class RoomArchiveView(APIView):
    """POST {"archived": true|false}: archive or unarchive a chat for me only."""

    def post(self, request, room_id):
        room = get_object_or_404(Room.objects.filter(members=request.user), id=room_id)
        archived = request.data.get("archived")
        if not isinstance(archived, bool):
            return Response({"detail": "archived must be true or false."}, status=400)

        read, _ = RoomRead.objects.get_or_create(user=request.user, room=room)
        changed = []
        unpinned = False

        if archived and read.archived_at is None:
            read.archived_at = timezone.now()
            changed.append("archived_at")
            if read.pinned_at is not None:   # an archived chat can't stay pinned
                read.pinned_at = None
                changed.append("pinned_at")
                unpinned = True
        elif not archived and read.archived_at is not None:
            read.archived_at = None
            changed.append("archived_at")

        if changed:
            read.save(update_fields=changed)
        if unpinned:
            notify_room_pinned(request.user, room.id, None)

        value = read.archived_at.isoformat() if read.archived_at else None
        notify_room_archived(request.user, room.id, value)
        return Response({"room_id": room.id, "archived_at": value})