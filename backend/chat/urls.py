from django.urls import path
from .views_react import ReactView

from .views_groups import (
    GroupLeaveView, GroupMemberDetailView, GroupMembersView, GroupRenameView,
)

from .views_search import MessageSearchView

from .views_mute import RoomMuteView

from .views_forward import ForwardMessageView

from .views_pin import RoomPinView

from .views import (
    MessageListView,
    PrivateRoomView,
    RoomDetailView,
    RoomListCreateView,
    MarkReadView,
    MessageDeleteView,
    MessageUploadView,
)

urlpatterns = [
    path("rooms/", RoomListCreateView.as_view()),
    path("rooms/private/", PrivateRoomView.as_view()),
    path("rooms/<int:pk>/", RoomDetailView.as_view()),
    path("rooms/<int:room_id>/messages/", MessageListView.as_view()),
    path("rooms/<int:room_id>/read/", MarkReadView.as_view()),
    path("messages/<int:pk>/", MessageDeleteView.as_view()),
    path("rooms/<int:room_id>/upload/", MessageUploadView.as_view()),
    path("messages/<int:pk>/react/", ReactView.as_view()),
    path("rooms/<int:room_id>/rename/", GroupRenameView.as_view()),
    path("rooms/<int:room_id>/members/", GroupMembersView.as_view()),
    path("rooms/<int:room_id>/members/<int:user_id>/", GroupMemberDetailView.as_view()),
    path("rooms/<int:room_id>/leave/", GroupLeaveView.as_view()),
    path("rooms/<int:room_id>/search/", MessageSearchView.as_view()),
    path("rooms/<int:room_id>/mute/", RoomMuteView.as_view()),
    path("messages/<int:pk>/forward/", ForwardMessageView.as_view()),
    path("rooms/<int:room_id>/pin/", RoomPinView.as_view()),
]