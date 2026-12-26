from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Message, Reaction
from .notify import notify_message_reacted
from .serializers import MessageSerializer

# Must match frontend/src/utils/reactions.js exactly
ALLOWED_REACTIONS = {"👍", "\u2764\ufe0f", "😂", "😮", "😢", "🙏"}


class ReactView(APIView):
    """POST {"emoji": "👍"}: toggles or replaces my reaction on a message."""

    def post(self, request, pk):
        message = get_object_or_404(Message.objects.filter(room__members=request.user), pk=pk)
        if message.deleted_at is not None:
            return Response({"detail": "You can't react to a deleted message."}, status=400)

        emoji = request.data.get("emoji")
        if not isinstance(emoji, str) or emoji not in ALLOWED_REACTIONS:
            return Response({"detail": "Unsupported reaction."}, status=400)

        existing = Reaction.objects.filter(message=message, user=request.user).first()
        if existing and existing.emoji == emoji:
            existing.delete()
        elif existing:
            existing.emoji = emoji
            existing.save(update_fields=["emoji"])
        else:
            Reaction.objects.create(message=message, user=request.user, emoji=emoji)

        fresh = (
            Message.objects.select_related("sender__profile", "reply_to__sender")
            .prefetch_related("reactions", "mentions")
            .get(pk=pk)
        )
        notify_message_reacted(fresh)
        return Response(MessageSerializer(fresh).data)