from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Room, RoomRead
from .notify import notify_room_muted


class RoomMuteView(APIView):
    """POST {"muted": true|false}: mute or unmute a chat for me only."""

    def post(self, request, room_id):
        room = get_object_or_404(Room.objects.filter(members=request.user), id=room_id)
        muted = request.data.get("muted")
        if not isinstance(muted, bool):
            return Response({"detail": "muted must be true or false."}, status=400)

        read, _ = RoomRead.objects.get_or_create(user=request.user, room=room)
        if read.muted != muted:
            read.muted = muted
            read.save(update_fields=["muted"])
        notify_room_muted(request.user, room.id, muted)
        return Response({"room_id": room.id, "is_muted": muted})