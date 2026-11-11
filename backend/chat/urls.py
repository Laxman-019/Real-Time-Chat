from django.urls import path

from .views import (
    MessageListView,
    PrivateRoomView,
    RoomDetailView,
    RoomListCreateView,
)

urlpatterns = [
    path("rooms/", RoomListCreateView.as_view()),
    path("rooms/private/", PrivateRoomView.as_view()),
    path("rooms/<int:pk>/", RoomDetailView.as_view()),
    path("rooms/<int:room_id>/messages/", MessageListView.as_view()),
]