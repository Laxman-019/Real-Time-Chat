import json

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer

from .models import Message, Room

MAX_LENGTH = 2000


class ChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope["user"]
        self.room_id = self.scope["url_route"]["kwargs"]["room_id"]
        self.group_name = f"chat_{self.room_id}"

        # Reject strangers and non-members (the handshake fails with HTTP 403)
        if not self.user.is_authenticated or not await self.is_member():
            await self.close()
            return

        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def disconnect(self, close_code):
        if hasattr(self, "group_name"):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)

    # Client -> server
    async def receive(self, text_data=None, bytes_data=None):
        try:
            data = json.loads(text_data)
        except (TypeError, json.JSONDecodeError):
            return await self.send_error("Invalid JSON.")

        text = data.get("text", "") if isinstance(data, dict) else ""
        text = text.strip() if isinstance(text, str) else ""

        if not text:
            return await self.send_error("Message cannot be empty.")
        if len(text) > MAX_LENGTH:
            return await self.send_error(f"Message too long (max {MAX_LENGTH} characters).")

        message = await self.save_message(text)

        await self.channel_layer.group_send(
            self.group_name,
            {"type": "chat.message", "message": message},
        )

    # Group -> this client. "chat.message" maps to this method name.
    async def chat_message(self, event):
        await self.send(text_data=json.dumps({"type": "message", "message": event["message"]}))

    async def send_error(self, detail):
        await self.send(text_data=json.dumps({"type": "error", "detail": detail}))

    # Database helpers
    @database_sync_to_async
    def is_member(self):
        return Room.objects.filter(id=self.room_id, members=self.user).exists()

    @database_sync_to_async
    def save_message(self, text):
        msg = Message.objects.create(room_id=self.room_id, sender=self.user, text=text)
        return {
            "id": msg.id,
            "room": msg.room_id,
            "sender": {
                "id": self.user.id,
                "username": self.user.username,
                "email": self.user.email,
            },
            "text": msg.text,
            "timestamp": msg.timestamp.isoformat(),
        }