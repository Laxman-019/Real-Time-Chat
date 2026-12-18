from .models import Message, RoomRead


def unread_count_for(room, user):
    last_read = (
        RoomRead.objects.filter(room=room, user=user)
        .values_list("last_read_id", flat=True)
        .first()
        or 0
    )
    return (
        room.messages.filter(id__gt=last_read, deleted_at__isnull=True, is_system=False)
        .exclude(sender=user)
        .count()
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