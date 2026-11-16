from django.urls import path

from .consumers import ChatConsumer, UserConsumer

websocket_urlpatterns = [
    path("ws/chat/<int:room_id>/", ChatConsumer.as_asgi()),
    path("ws/user/", UserConsumer.as_asgi()),
]