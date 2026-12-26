from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Room
from .serializers import MessageSerializer


class MessageSearchView(APIView):
    """GET ?q=text: newest 30 matching messages in a room I belong to."""

    def get(self, request, room_id):
        room = get_object_or_404(Room.objects.filter(members=request.user), id=room_id)
        q = request.query_params.get("q", "").strip()
        if len(q) < 2:
            return Response({"results": []})

        matches = (
            room.messages.filter(deleted_at__isnull=True, is_system=False, text__icontains=q)
            .select_related("sender__profile", "reply_to__sender")
            .prefetch_related("reactions")
            .order_by("-timestamp", "-id")[:30]
            .prefetch_related("reactions", "mentions")
        )
        return Response({"results": MessageSerializer(matches, many=True).data})