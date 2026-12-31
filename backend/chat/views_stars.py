from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Message, Star
from .notify import notify_star_changed
from .serializers import MessageSerializer

MAX_STARS = 200   # keep in sync with MAX_STARS in src/pages/Chat.jsx


def visible_stars(user):
    """My stars on messages that still exist, in chats I still belong to."""
    return Star.objects.filter(
        user=user, message__deleted_at__isnull=True, message__room__members=user
    )


class StarListView(APIView):
    """GET my starred messages, newest star first."""

    def get(self, request):
        stars = list(
            visible_stars(request.user)
            .select_related("message__sender__profile", "message__reply_to__sender")
            .prefetch_related("message__reactions", "message__mentions")
            .order_by("-created_at", "-id")[:MAX_STARS]
        )
        return Response({
            "stars": [
                {
                    "starred_at": star.created_at.isoformat(),
                    "message": MessageSerializer(star.message).data,
                }
                for star in stars
            ]
        })


class MessageStarView(APIView):
    """POST {"starred": true|false}: star or unstar a message for me only."""

    def post(self, request, pk):
        message = get_object_or_404(Message.objects.filter(room__members=request.user), pk=pk)

        starred = request.data.get("starred")
        if not isinstance(starred, bool):
            return Response({"detail": "starred must be true or false."}, status=400)

        existing = Star.objects.filter(user=request.user, message=message).first()
        changed = False

        if starred:
            if message.deleted_at is not None or message.is_system:
                return Response({"detail": "This message can't be starred."}, status=400)
            if existing is None:
                if visible_stars(request.user).count() >= MAX_STARS:
                    return Response(
                        {"detail": f"You can star at most {MAX_STARS} messages."}, status=400
                    )
                existing, changed = Star.objects.get_or_create(user=request.user, message=message)
        elif existing is not None:
            existing.delete()
            existing = None
            changed = True

        if changed:
            notify_star_changed(request.user, message.id, starred)

        return Response({
            "message_id": message.id,
            "starred": existing is not None,
            "starred_at": existing.created_at.isoformat() if existing else None,
        })