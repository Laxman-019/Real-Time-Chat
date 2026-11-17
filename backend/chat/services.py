from .models import RoomRead


def unread_count_for(room, user):
    last_read = (
        RoomRead.objects.filter(room=room, user=user)
        .values_list("last_read_id", flat=True)
        .first()
        or 0
    )
    return room.messages.filter(id__gt=last_read).exclude(sender=user).count()