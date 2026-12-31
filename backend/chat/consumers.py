import json
import time
from collections import deque

from asgiref.sync import sync_to_async
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.contrib.auth.models import User
from django.core.cache import cache
from django.utils import timezone

from users.blocks import BLOCK_MESSAGES, blocked_either_way_ids, private_block_reason
from users.models import Profile

from .models import Message, Room
from .notify import serialize_message
from .services import resolve_reply, save_mentions, unarchive_for_new_message

MAX_LENGTH = 2000
TYPING_MIN_INTERVAL = 1.0
SNAPSHOT_MIN_INTERVAL = 1.0
MAX_MESSAGES = 10      # per RATE_WINDOW seconds, per connection
RATE_WINDOW = 10.0
PRESENCE_TTL = 90


def presence_key(user_id):
    return f"presence:{user_id}"


class ChatConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.user = self.scope["user"]
        self.room_id = self.scope["url_route"]["kwargs"]["room_id"]
        self.group_name = f"chat_{self.room_id}"
        self.last_typing = float("-inf")
        self.sent_times = deque()

        if not self.user.is_authenticated or not await self.is_member():
            await self.close()
            return

        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

    async def message_edited(self, event):
        await self.send(text_data=json.dumps({
            "type": "message_edited",
            "message": event["message"],
        }))

    async def disconnect(self, close_code):
        if hasattr(self, "group_name"):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        try:
            data = json.loads(text_data)
        except (TypeError, json.JSONDecodeError):
            return await self.send_error("Invalid JSON.")

        if not isinstance(data, dict):
            return await self.send_error("Invalid message.")

        if data.get("type") == "typing":
            return await self.handle_typing()

        text = data.get("text", "")
        text = text.strip() if isinstance(text, str) else ""
        reply_to = data.get("reply_to")

        if not text:
            return await self.send_error("Message cannot be empty.")
        if len(text) > MAX_LENGTH:
            return await self.send_error(f"Message too long (max {MAX_LENGTH} characters).")
        if self.rate_limited():
            return await self.send_error("You're sending messages too fast. Please slow down.")
        if not await self.is_member():
            return await self.close()

        reason = await self.block_reason()
        if reason:
            return await self.send_error(BLOCK_MESSAGES[reason])

        message, member_ids, unarchived = await self.save_message(text, reply_to)

        await self.channel_layer.group_send(
            self.group_name, {"type": "chat.message", "message": message}
        )

        for member_id in member_ids:
            await self.channel_layer.group_send(
                f"user_{member_id}", {"type": "room.update", "message": message}
            )

        for user_id in unarchived:
            await self.channel_layer.group_send(
                f"user_{user_id}",
                {"type": "room.archived", "room_id": self.room_id, "archived_at": None},
            )

    def rate_limited(self):
        now = time.monotonic()
        while self.sent_times and now - self.sent_times[0] > RATE_WINDOW:
            self.sent_times.popleft()
        if len(self.sent_times) >= MAX_MESSAGES:
            return True
        self.sent_times.append(now)
        return False

    async def handle_typing(self):
        now = time.monotonic()
        if now - self.last_typing < TYPING_MIN_INTERVAL:
            return
        self.last_typing = now

        await self.channel_layer.group_send(
            self.group_name,
            {
                "type": "chat.typing",
                "user": {"id": self.user.id, "username": self.user.username},
            },
        )

    async def chat_message(self, event):
        await self.send(text_data=json.dumps({"type": "message", "message": event["message"]}))

    async def chat_typing(self, event):
        if event["user"]["id"] == self.user.id:
            return
        await self.send(text_data=json.dumps({"type": "typing", "user": event["user"]}))

    async def message_deleted(self, event):
        await self.send(text_data=json.dumps({
            "type": "message_deleted",
            "room": event["room"],
            "message_id": event["message_id"],
        }))

    async def message_reacted(self, event):
        await self.send(text_data=json.dumps({
            "type": "message_reacted",
            "message_id": event["message_id"],
            "reactions": event["reactions"],
        }))

    async def pins_changed(self, event):
        await self.send(text_data=json.dumps({"type": "pins_changed", "pins": event["pins"]}))

    async def member_removed(self, event):
        if event["user_id"] == self.user.id:
            await self.close()

    async def read_receipt(self, event):
        await self.send(text_data=json.dumps({
            "type": "read_receipt",
            "room": event["room"],
            "user_id": event["user_id"],
            "last_read_id": event["last_read_id"],
        }))

    async def send_error(self, detail):
        await self.send(text_data=json.dumps({"type": "error", "detail": detail}))

    @database_sync_to_async
    def is_member(self):
        return Room.objects.filter(id=self.room_id, members=self.user).exists()

    @database_sync_to_async
    def block_reason(self):
        room = Room.objects.filter(id=self.room_id).first()
        return private_block_reason(room, self.user) if room else None

    @database_sync_to_async
    def save_message(self, text, reply_to=None):
        msg = Message.objects.create(
            room_id=self.room_id,
            sender=self.user,
            text=text,
            reply_to=resolve_reply(self.room_id, reply_to),
        )
        save_mentions(msg)
        unarchived = unarchive_for_new_message(msg)
        member_ids = list(
            User.objects.filter(chat_rooms__id=self.room_id).values_list("id", flat=True)
        )
        return serialize_message(msg), member_ids, unarchived


class UserConsumer(AsyncWebsocketConsumer):
    """One connection per browser tab for as long as the chat page is open."""

    async def connect(self):
        self.user = self.scope["user"]
        if not self.user.is_authenticated:
            await self.close()
            return

        self.group_name = f"user_{self.user.id}"
        self.last_snapshot = float("-inf")

        await self.channel_layer.group_add(self.group_name, self.channel_name)
        await self.accept()

        went_online = await self.mark_online()
        self.counted = True

        await self.send_snapshot()
        if went_online:
            await self.broadcast_presence(True)

    async def disconnect(self, close_code):
        if hasattr(self, "group_name"):
            await self.channel_layer.group_discard(self.group_name, self.channel_name)
        if getattr(self, "counted", False):
            if await self.mark_offline():
                await self.touch_last_seen()
                await self.broadcast_presence(False)

    async def receive(self, text_data=None, bytes_data=None):
        try:
            data = json.loads(text_data)
        except (TypeError, json.JSONDecodeError):
            return
        if not isinstance(data, dict):
            return

        kind = data.get("type")
        if kind == "ping":
            await self.refresh_presence()
            await self.send(text_data=json.dumps({"type": "pong"}))
        elif kind == "snapshot":
            now = time.monotonic()
            if now - self.last_snapshot >= SNAPSHOT_MIN_INTERVAL:
                self.last_snapshot = now
                await self.send_snapshot()

    async def presence_update(self, event):
        await self.send(
            text_data=json.dumps(
                {"type": "presence", "user_id": event["user_id"], "online": event["online"]}
            )
        )

    async def room_update(self, event):
        await self.send(text_data=json.dumps({"type": "room_message", "message": event["message"]}))

    async def room_created(self, event):
        await self.send(text_data=json.dumps({"type": "room_created", "room_id": event["room_id"]}))

    async def room_read(self, event):
        await self.send(text_data=json.dumps({
            "type": "room_read",
            "room_id": event["room_id"],
            "unread_count": event["unread_count"],
        }))

    async def room_message_deleted(self, event):
        await self.send(text_data=json.dumps({
            "type": "room_message_deleted",
            "room_id": event["room"],
            "message_id": event["message_id"],
        }))

    async def room_message_edited(self, event):
        await self.send(text_data=json.dumps({
            "type": "room_message_edited",
            "message": event["message"],
        }))

    async def room_updated(self, event):
        await self.send(text_data=json.dumps({"type": "room_updated", "room_id": event["room_id"]}))

    async def room_removed(self, event):
        await self.send(text_data=json.dumps({"type": "room_removed", "room_id": event["room_id"]}))

    async def room_muted(self, event):
        await self.send(text_data=json.dumps({
            "type": "room_muted",
            "room_id": event["room_id"],
            "is_muted": event["is_muted"],
        }))

    async def room_pinned(self, event):
        await self.send(text_data=json.dumps({
            "type": "room_pinned",
            "room_id": event["room_id"],
            "pinned_at": event["pinned_at"],
        }))

    async def room_archived(self, event):
        await self.send(text_data=json.dumps({
            "type": "room_archived",
            "room_id": event["room_id"],
            "archived_at": event["archived_at"],
        }))

    async def star_changed(self, event):
        await self.send(text_data=json.dumps({
            "type": "star_changed",
            "message_id": event["message_id"],
            "starred": event["starred"],
        }))

    async def profile_updated(self, event):
        await self.send(text_data=json.dumps({
            "type": "profile_updated",
            "user_id": event["user_id"],
        }))

    async def block_changed(self, event):
        await self.send(text_data=json.dumps({"type": "block_changed"}))

    async def account_deleted(self, event):
        await self.send(text_data=json.dumps({"type": "account_deleted"}))
        await self.close()

    async def send_snapshot(self):
        ids = await self.get_contact_ids()
        online = await self.online_among(ids)
        await self.send(text_data=json.dumps({"type": "presence_snapshot", "online_ids": online}))

    async def broadcast_presence(self, online):
        for contact_id in await self.get_contact_ids():
            await self.channel_layer.group_send(
                f"user_{contact_id}",
                {"type": "presence.update", "user_id": self.user.id, "online": online},
            )

    @database_sync_to_async
    def touch_last_seen(self):
        # update() never creates a row, so closing the socket of a deleted account is harmless
        Profile.objects.filter(user_id=self.user.id).update(last_seen=timezone.now())

    @database_sync_to_async
    def get_contact_ids(self):
        """Everyone who shares a room with me, minus anyone blocked either way (presence is hidden)."""
        ids = set(
            User.objects.filter(chat_rooms__in=self.user.chat_rooms.all())
            .exclude(id=self.user.id)
            .values_list("id", flat=True)
        )
        return list(ids - blocked_either_way_ids(self.user))

    @sync_to_async
    def mark_online(self):
        key = presence_key(self.user.id)
        try:
            count = cache.incr(key)
        except ValueError:
            cache.add(key, 0, PRESENCE_TTL)
            count = cache.incr(key)
        cache.touch(key, PRESENCE_TTL)
        return count == 1

    @sync_to_async
    def mark_offline(self):
        key = presence_key(self.user.id)
        try:
            count = cache.decr(key)
        except ValueError:
            return True
        if count <= 0:
            cache.delete(key)
            return True
        return False

    @sync_to_async
    def refresh_presence(self):
        key = presence_key(self.user.id)
        if not cache.touch(key, PRESENCE_TTL):
            cache.set(key, 1, PRESENCE_TTL)

    @sync_to_async
    def online_among(self, ids):
        found = cache.get_many([presence_key(i) for i in ids])
        return [i for i in ids if found.get(presence_key(i), 0) > 0]