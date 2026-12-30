import re

from django.contrib.auth.models import User

from .models import Message, RoomRead

# "@name" that isn't glued to a preceding word char, so emails like a@b.com are ignored
MENTION_RE = re.compile(r"(?<![\w@.+-])@([\w.@+-]+)")


def _last_read_id(room, user):
    return (
        RoomRead.objects.filter(room=room, user=user)
        .values_list("last_read_id", flat=True)
        .first()
        or 0
    )


def unread_count_for(room, user):
    return (
        room.messages.filter(
            id__gt=_last_read_id(room, user), deleted_at__isnull=True, is_system=False
        )
        .exclude(sender=user)
        .count()
    )


def has_unread_mention(room, user):
    return (
        room.messages.filter(
            id__gt=_last_read_id(room, user), deleted_at__isnull=True, mentions=user
        )
        .exclude(sender=user)
        .exists()
    )


def resolve_reply(room_id, raw_id):
    """Returns the message being replied to, only if it is in this room and not deleted."""
    if raw_id in (None, ""):
        return None
    try:
        reply_id = int(raw_id)
    except (TypeError, ValueError):
        return None
    return Message.objects.filter(
        id=reply_id, room_id=room_id, deleted_at__isnull=True, is_system=False
    ).first()


def summarize_reactions(reactions):
    grouped = {}
    for r in reactions:
        grouped.setdefault(r.emoji, []).append(r.user_id)
    return [
        {"emoji": emoji, "count": len(ids), "user_ids": ids}
        for emoji, ids in grouped.items()
    ]


def extract_mentions(room_id, text):
    """Room members named with @username in the text (case-insensitive)."""
    tokens = MENTION_RE.findall(text or "")
    if not tokens:
        return []
    members = {u.username.lower(): u for u in User.objects.filter(chat_rooms__id=room_id)}
    found = {}
    for token in tokens:
        # "@laxman." at the end of a sentence should still match "laxman"
        for candidate in (token, token.rstrip(".-+@")):
            user = members.get(candidate.lower())
            if user:
                found[user.id] = user
                break
    return list(found.values())


def save_mentions(message):
    message.mentions.set(extract_mentions(message.room_id, message.text))


def unarchive_for_new_message(message):
    """Brings an archived chat back for the people it should reappear for; returns their user ids.

    - the sender: they are clearly using the chat again
    - everyone else, unless they muted it (being mentioned overrides the mute)
    System messages (renames, joins, ...) never unarchive anything.
    """
    if message.is_system:
        return []

    archived = list(
        RoomRead.objects.filter(room_id=message.room_id, archived_at__isnull=False).values(
            "id", "user_id", "muted"
        )
    )
    if not archived:
        return []

    mentioned = {u.id for u in extract_mentions(message.room_id, message.text)}
    rows = [
        row
        for row in archived
        if row["user_id"] == message.sender_id or not row["muted"] or row["user_id"] in mentioned
    ]
    if rows:
        RoomRead.objects.filter(id__in=[row["id"] for row in rows]).update(archived_at=None)
    return [row["user_id"] for row in rows]