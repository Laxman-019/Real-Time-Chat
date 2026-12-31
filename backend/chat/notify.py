import json
import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer
from django.contrib.auth.models import User
from rest_framework.renderers import JSONRenderer

from .serializers import MessageSerializer
from .services import unarchive_for_new_message

logger = logging.getLogger(__name__)


def serialize_message(message):
    return json.loads(JSONRenderer().render(MessageSerializer(message).data))


def _send_group(group, event):
    try:
        async_to_sync(get_channel_layer().group_send)(group, event)
    except Exception:
        logger.exception("Could not send %s to %s", event.get("type"), group)


def notify_room_created(room, creator):
    for user_id in room.members.exclude(id=creator.id).values_list("id", flat=True):
        _send_group(f"user_{user_id}", {"type": "room.created", "room_id": room.id})


def notify_room_read(user, room_id, unread_count):
    _send_group(
        f"user_{user.id}",
        {"type": "room.read", "room_id": room_id, "unread_count": unread_count},
    )


def notify_message_deleted(message):
    payload = {"room": message.room_id, "message_id": message.id}
    _send_group(f"chat_{message.room_id}", {"type": "message.deleted", **payload})
    for user_id in message.room.members.values_list("id", flat=True):
        _send_group(f"user_{user_id}", {"type": "room.message_deleted", **payload})


def notify_message_edited(message):
    data = serialize_message(message)
    _send_group(f"chat_{message.room_id}", {"type": "message.edited", "message": data})
    for user_id in message.room.members.values_list("id", flat=True):
        _send_group(f"user_{user_id}", {"type": "room.message_edited", "message": data})


def notify_read_receipt(user, room_id, last_read_id):
    _send_group(
        f"chat_{room_id}",
        {
            "type": "read.receipt",
            "room": room_id,
            "user_id": user.id,
            "last_read_id": last_read_id,
        },
    )


def notify_message_created(message):
    """Sends a new message to the room and to every member's sidebar.

    Every message created over REST (uploads, forwards, system messages) passes through here,
    so this is also where an archived chat reappears for the people it should reappear for.
    """
    unarchived = unarchive_for_new_message(message)
    data = serialize_message(message)
    _send_group(f"chat_{message.room_id}", {"type": "chat.message", "message": data})
    for user_id in message.room.members.values_list("id", flat=True):
        _send_group(f"user_{user_id}", {"type": "room.update", "message": data})
    for user_id in unarchived:
        _send_group(
            f"user_{user_id}",
            {"type": "room.archived", "room_id": message.room_id, "archived_at": None},
        )


def notify_message_reacted(message):
    data = serialize_message(message)
    _send_group(
        f"chat_{message.room_id}",
        {"type": "message.reacted", "message_id": message.id, "reactions": data["reactions"]},
    )


def notify_pins_changed(room_id, pins):
    """Sends the room's current pinned messages (already serialized) to everyone in the chat."""
    data = json.loads(JSONRenderer().render(pins))
    _send_group(f"chat_{room_id}", {"type": "pins.changed", "pins": data})


def notify_star_changed(user, message_id, starred):
    """Stars are private: only this person's own tabs hear about it."""
    _send_group(
        f"user_{user.id}",
        {"type": "star.changed", "message_id": message_id, "starred": starred},
    )


def notify_room_updated(room):
    """Tell every current member's client to re-fetch this room (rename, members changed)."""
    for user_id in room.members.values_list("id", flat=True):
        _send_group(f"user_{user_id}", {"type": "room.updated", "room_id": room.id})


def notify_member_removed(room_id, user_id):
    _send_group(f"user_{user_id}", {"type": "room.removed", "room_id": room_id})
    _send_group(f"chat_{room_id}", {"type": "member.removed", "user_id": user_id})


def notify_room_muted(user, room_id, muted):
    _send_group(
        f"user_{user.id}",
        {"type": "room.muted", "room_id": room_id, "is_muted": muted},
    )


def notify_room_pinned(user, room_id, pinned_at):
    _send_group(
        f"user_{user.id}",
        {"type": "room.pinned", "room_id": room_id, "pinned_at": pinned_at},
    )


def notify_room_archived(user, room_id, archived_at):
    _send_group(
        f"user_{user.id}",
        {"type": "room.archived", "room_id": room_id, "archived_at": archived_at},
    )


def notify_profile_updated(user):
    """Tell me (other tabs) and everyone I share a chat with to refresh my name and photo."""
    ids = set(
        User.objects.filter(chat_rooms__in=user.chat_rooms.all()).values_list("id", flat=True)
    )
    ids.add(user.id)
    for user_id in ids:
        _send_group(f"user_{user_id}", {"type": "profile.updated", "user_id": user.id})


def notify_block_changed(user_ids):
    """Both people refresh their chats and presence. The event doesn't say who blocked whom."""
    for user_id in set(user_ids):
        _send_group(f"user_{user_id}", {"type": "block.changed"})


def notify_account_deleted(user_id):
    """Signs the person out in every open tab."""
    _send_group(f"user_{user_id}", {"type": "account.deleted"})