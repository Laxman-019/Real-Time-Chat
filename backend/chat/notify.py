import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

logger = logging.getLogger(__name__)


def _send(user_id, event):
    try:
        async_to_sync(get_channel_layer().group_send)(f"user_{user_id}", event)
    except Exception:
        logger.exception("Could not notify user %s", user_id)


def notify_room_created(room, creator):
    for user_id in room.members.exclude(id=creator.id).values_list("id", flat=True):
        _send(user_id, {"type": "room.created", "room_id": room.id})


def notify_room_read(user, room_id, unread_count):
    _send(user.id, {"type": "room.read", "room_id": room_id, "unread_count": unread_count})