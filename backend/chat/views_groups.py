from django.contrib.auth.models import User
from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Message, Room
from .notify import notify_member_removed, notify_message_created, notify_room_updated
from .serializers import RoomSerializer
from .views import my_rooms


def get_group(request, room_id):
    return get_object_or_404(
        Room.objects.filter(members=request.user, is_group=True), id=room_id
    )


def serialize_room(request, room_id):
    room = my_rooms(request.user).get(id=room_id)
    return RoomSerializer(room, context={"request": request}).data


def post_system_message(room, actor, text):
    message = Message.objects.create(room=room, sender=actor, text=text, is_system=True)
    notify_message_created(message)


def admin_only(room, user):
    if room.created_by_id != user.id:
        return Response({"detail": "Only the group admin can do that."}, status=403)
    return None


class GroupRenameView(APIView):
    def patch(self, request, room_id):
        room = get_group(request, room_id)
        denied = admin_only(room, request.user)
        if denied:
            return denied

        name = request.data.get("name")
        name = name.strip() if isinstance(name, str) else ""
        if not name or len(name) > 100:
            return Response({"detail": "Name must be 1 to 100 characters."}, status=400)

        if name != room.name:
            room.name = name
            room.save(update_fields=["name"])
            post_system_message(
                room, request.user, f'{request.user.username} renamed the group to "{name}"'
            )
            notify_room_updated(room)
        return Response(serialize_room(request, room.id))


class GroupMembersView(APIView):
    """POST {"user_ids": [1, 2]}: add members."""

    def post(self, request, room_id):
        room = get_group(request, room_id)
        denied = admin_only(room, request.user)
        if denied:
            return denied

        ids = request.data.get("user_ids")
        if not isinstance(ids, list) or not ids or not all(isinstance(i, int) for i in ids):
            return Response({"detail": "user_ids must be a list of user ids."}, status=400)

        new_users = list(User.objects.filter(id__in=set(ids)).exclude(chat_rooms=room))
        if not new_users:
            return Response({"detail": "No new members to add."}, status=400)

        room.members.add(*new_users)
        names = ", ".join(u.username for u in new_users)
        post_system_message(room, request.user, f"{request.user.username} added {names}")
        notify_room_updated(room)
        return Response(serialize_room(request, room.id))


class GroupMemberDetailView(APIView):
    def delete(self, request, room_id, user_id):
        room = get_group(request, room_id)
        denied = admin_only(room, request.user)
        if denied:
            return denied
        if user_id == request.user.id:
            return Response({"detail": "Use 'leave' to leave the group."}, status=400)

        target = room.members.filter(id=user_id).first()
        if target is None:
            return Response({"detail": "That user is not in this group."}, status=404)

        post_system_message(room, request.user, f"{request.user.username} removed {target.username}")
        room.members.remove(target)
        notify_member_removed(room.id, target.id)
        notify_room_updated(room)
        return Response(serialize_room(request, room.id))


class GroupLeaveView(APIView):
    def post(self, request, room_id):
        room = get_group(request, room_id)
        room_id = room.id   # delete() clears the pk, so keep it

        post_system_message(room, request.user, f"{request.user.username} left")
        room.members.remove(request.user)

        if not room.members.exists():
            room.delete()
        elif room.created_by_id == request.user.id:
            room.created_by = room.members.order_by("id").first()
            room.save(update_fields=["created_by"])

        notify_member_removed(room_id, request.user.id)
        if Room.objects.filter(id=room_id).exists():
            notify_room_updated(room)
        return Response(status=204)