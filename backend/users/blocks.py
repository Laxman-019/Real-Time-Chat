from django.db.models import Q

from .models import Block

BLOCK_MESSAGES = {
    "blocked_by_me": "You blocked this person. Unblock them to send messages.",
    "blocked_by_them": "You can't send messages to this person.",
}


def blocked_either_way_ids(user):
    """Ids of everyone I blocked or who blocked me. Presence is hidden in both directions."""
    rows = Block.objects.filter(Q(blocker=user) | Q(blocked=user)).values_list(
        "blocker_id", "blocked_id"
    )
    return {blocked if blocker == user.id else blocker for blocker, blocked in rows}


def block_sets_for_request(request):
    """(people I blocked, people who blocked me), computed once per request."""
    cached = getattr(request, "_block_sets", None)
    if cached is None:
        me = request.user.id
        rows = list(
            Block.objects.filter(Q(blocker=request.user) | Q(blocked=request.user)).values_list(
                "blocker_id", "blocked_id"
            )
        )
        cached = (
            {blocked for blocker, blocked in rows if blocker == me},
            {blocker for blocker, blocked in rows if blocked == me},
        )
        request._block_sets = cached
    return cached


def private_block_reason(room, user):
    """'blocked_by_me', 'blocked_by_them' or None. Groups are never blocked."""
    if room.is_group:
        return None
    other = room.members.exclude(id=user.id).first()
    if other is None:
        return None
    blockers = set(
        Block.objects.filter(
            Q(blocker=user, blocked=other) | Q(blocker=other, blocked=user)
        ).values_list("blocker_id", flat=True)
    )
    if user.id in blockers:
        return "blocked_by_me"
    if other.id in blockers:
        return "blocked_by_them"
    return None