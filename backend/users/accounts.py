import logging

from django.core.files.storage import default_storage
from django.db import transaction
from django.db.models import Q

from chat.models import Message, Room
from chat.notify import notify_account_deleted, notify_member_removed, notify_room_updated

from .models import Profile

logger = logging.getLogger(__name__)


def _delete_file(name):
    try:
        default_storage.delete(name)
    except Exception:
        logger.exception("Could not delete file %s", name)


def delete_account(user):
    """Permanently delete a user.

    - private chats are deleted for both people
    - groups lose me; the oldest remaining member becomes admin if I was the admin
    - groups nobody else is in are deleted
    - my messages, reactions, blocks and profile go with the user (database cascade)
    - uploaded files (mine, and those in deleted chats) and my avatar are removed from disk
    """
    user_id = user.id

    # Read the avatar from the database, not from user.profile, which can be a stale cached copy
    avatar_name = (
        Profile.objects.filter(user_id=user_id).values_list("avatar", flat=True).first() or None
    )

    with transaction.atomic():
        doomed = {}          # room id -> ids of the other people, who are told the chat is gone
        updated_groups = []  # groups that continue without me

        for room in list(user.chat_rooms.all()):
            others = list(
                room.members.exclude(id=user_id).order_by("id").values_list("id", flat=True)
            )
            if not room.is_group or not others:
                doomed[room.id] = others
                continue
            if room.created_by_id == user_id:
                room.created_by_id = others[0]
                room.save(update_fields=["created_by"])
            updated_groups.append(room.id)

        file_names = set(
            Message.objects.filter(Q(sender_id=user_id) | Q(room_id__in=list(doomed)))
            .exclude(attachment="")
            .exclude(attachment__isnull=True)
            .values_list("attachment", flat=True)
        )

        Room.objects.filter(id__in=list(doomed)).delete()
        user.delete()

    if avatar_name:
        file_names.add(avatar_name)
    for name in file_names:
        _delete_file(name)

    # Tell everyone who is affected
    notify_account_deleted(user_id)
    for room_id, others in doomed.items():
        for other_id in others:
            notify_member_removed(room_id, other_id)
    for room in Room.objects.filter(id__in=updated_groups):
        notify_room_updated(room)