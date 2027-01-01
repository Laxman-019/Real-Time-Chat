from django.db.models import Q
from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Message, Room
from .serializers import MessageSerializer

MIN_QUERY = 2          # keep in sync with MIN_QUERY in src/components/MessageSearchResults.jsx
GLOBAL_LIMIT = 40      # newest matches returned across all chats


class MessageSearchView(APIView):
    """GET ?q=text: newest 30 matching messages in a room I belong to."""

    def get(self, request, room_id):
        room = get_object_or_404(Room.objects.filter(members=request.user), id=room_id)
        q = request.query_params.get("q", "").strip()
        if len(q) < MIN_QUERY:
            return Response({"results": []})

        matches = (
            room.messages.filter(deleted_at__isnull=True, is_system=False, text__icontains=q)
            .select_related("sender__profile", "reply_to__sender")
            .prefetch_related("reactions", "mentions")
            .order_by("-timestamp", "-id")[:30]
        )
        return Response({"results": MessageSerializer(matches, many=True).data})


class GlobalSearchView(APIView):
    """GET ?q=text: newest matching messages across every chat I belong to."""

    def get(self, request):
        q = request.query_params.get("q", "").strip()
        if len(q) < MIN_QUERY:
            return Response({"results": [], "has_more": False})

        # Text always counts. A file name counts too, except for voice messages, whose
        # generated names ("voice-1766....webm") would make searches like "webm" match all of them.
        by_name = Q(attachment_name__icontains=q) & ~Q(attachment_type__startswith="audio/")

        rows = list(
            Message.objects.filter(
                room__members=request.user, deleted_at__isnull=True, is_system=False
            )
            .filter(Q(text__icontains=q) | by_name)
            .select_related("sender__profile", "reply_to__sender")
            .prefetch_related("reactions", "mentions")
            .order_by("-timestamp", "-id")[: GLOBAL_LIMIT + 1]   # one extra row says "there is more"
        )
        return Response({
            "results": MessageSerializer(rows[:GLOBAL_LIMIT], many=True).data,
            "has_more": len(rows) > GLOBAL_LIMIT,
        })