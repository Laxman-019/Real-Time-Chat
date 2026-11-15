from django.contrib.auth.models import User
from django.shortcuts import get_object_or_404
from rest_framework import generics, status
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Room
from .serializers import (
    CreateGroupSerializer,
    MessageSerializer,
    RoomSerializer,
)


def my_rooms(user):
    """Only rooms this user belongs to."""
    return Room.objects.filter(members=user).prefetch_related("members").distinct()


class MessagePagination(PageNumberPagination):
    page_size = 30
    page_size_query_param = "page_size"
    max_page_size = 100


class RoomListCreateView(APIView):
    def get(self, request):
        rooms = my_rooms(request.user)
        data = RoomSerializer(rooms, many=True, context={"request": request}).data
        return Response(data)

    def post(self, request):
        serializer = CreateGroupSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        room = Room.objects.create(
            name=serializer.validated_data["name"],
            is_group=True,
            created_by=request.user,
        )
        members = User.objects.filter(id__in=serializer.validated_data["member_ids"])
        room.members.add(request.user, *members)

        data = RoomSerializer(room, context={"request": request}).data
        return Response(data, status=status.HTTP_201_CREATED)


class PrivateRoomView(APIView):
    def post(self, request):
        try:
            user_id = int(request.data.get("user_id"))
        except (TypeError, ValueError):
            return Response({"detail": "A valid user_id is required."}, status=400)

        if user_id == request.user.id:
            return Response({"detail": "You cannot chat with yourself."}, status=400)

        other = get_object_or_404(User, id=user_id)

        room = (
            Room.objects.filter(is_group=False, members=request.user)
            .filter(members=other)
            .first()
        )
        created = False
        if room is None:
            room = Room.objects.create(is_group=False, created_by=request.user)
            room.members.add(request.user, other)
            created = True

        data = RoomSerializer(room, context={"request": request}).data
        return Response(data, status=201 if created else 200)


class RoomDetailView(generics.RetrieveAPIView):
    serializer_class = RoomSerializer

    def get_queryset(self):
        return my_rooms(self.request.user)


class MessageListView(generics.ListAPIView):
    serializer_class = MessageSerializer
    pagination_class = MessagePagination

    def get_queryset(self):
        room = get_object_or_404(my_rooms(self.request.user), id=self.kwargs["room_id"])

        return room.messages.select_related("sender").order_by("-timestamp", "-id")