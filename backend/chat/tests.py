from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from .models import Message, Room
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import TransactionTestCase
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application


class ChatAPITests(APITestCase):
    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")

    def test_private_room_is_reused(self):
        self.client.force_authenticate(self.a)
        r1 = self.client.post("/api/chat/rooms/private/", {"user_id": self.b.id})
        r2 = self.client.post("/api/chat/rooms/private/", {"user_id": self.b.id})
        self.assertEqual(r1.status_code, 201)
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(r1.data["id"], r2.data["id"])

    def test_cannot_chat_with_self(self):
        self.client.force_authenticate(self.a)
        res = self.client.post("/api/chat/rooms/private/", {"user_id": self.a.id})
        self.assertEqual(res.status_code, 400)

    def test_non_member_cannot_read_messages(self):
        room = Room.objects.create(is_group=False)
        room.members.add(self.a, self.b)
        Message.objects.create(room=room, sender=self.a, text="hi")

        self.client.force_authenticate(self.c)
        res = self.client.get(f"/api/chat/rooms/{room.id}/messages/")
        self.assertEqual(res.status_code, 404)

    def test_member_gets_newest_message_first(self):
        room = Room.objects.create(is_group=False)
        room.members.add(self.a, self.b)
        Message.objects.create(room=room, sender=self.a, text="first")
        Message.objects.create(room=room, sender=self.b, text="second")

        self.client.force_authenticate(self.a)
        res = self.client.get(f"/api/chat/rooms/{room.id}/messages/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["results"][0]["text"], "second")
        
        
class ChatConsumerTests(TransactionTestCase):
    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)

    def url(self, user):
        return f"/ws/chat/{self.room.id}/?token={AccessToken.for_user(user)}"

    async def test_message_is_broadcast_and_saved(self):
        ca = WebsocketCommunicator(application, self.url(self.a))
        cb = WebsocketCommunicator(application, self.url(self.b))
        self.assertTrue((await ca.connect())[0])
        self.assertTrue((await cb.connect())[0])

        await ca.send_json_to({"text": "hi b"})
        self.assertEqual((await cb.receive_json_from())["message"]["text"], "hi b")
        self.assertEqual((await ca.receive_json_from())["message"]["sender"]["username"], "a")

        count = await database_sync_to_async(Message.objects.count)()
        self.assertEqual(count, 1)

        await ca.disconnect()
        await cb.disconnect()

    async def test_non_member_rejected(self):
        comm = WebsocketCommunicator(application, self.url(self.c))
        self.assertFalse((await comm.connect())[0])

    async def test_invalid_token_rejected(self):
        comm = WebsocketCommunicator(application, f"/ws/chat/{self.room.id}/?token=garbage")
        self.assertFalse((await comm.connect())[0])

    async def test_empty_message_returns_error(self):
        comm = WebsocketCommunicator(application, self.url(self.a))
        await comm.connect()
        await comm.send_json_to({"text": "   "})
        self.assertEqual((await comm.receive_json_from())["type"], "error")
        await comm.disconnect()
        

def test_pagination_has_no_overlap(self):
    room = Room.objects.create(is_group=False)
    room.members.add(self.a, self.b)
    Message.objects.bulk_create(
        [Message(room=room, sender=self.a, text=f"m{i}") for i in range(45)]
    )
    self.client.force_authenticate(self.a)
    p1 = self.client.get(f"/api/chat/rooms/{room.id}/messages/?page=1").data
    p2 = self.client.get(f"/api/chat/rooms/{room.id}/messages/?page=2").data
    ids1 = {m["id"] for m in p1["results"]}
    ids2 = {m["id"] for m in p2["results"]}
    self.assertEqual(len(ids1), 30)
    self.assertEqual(len(ids2), 15)
    self.assertTrue(ids1.isdisjoint(ids2))
    self.assertIsNone(p2["next"])