from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from .models import Message, Room
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import TransactionTestCase
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application

from django.core.cache import cache
from django.test import TransactionTestCase, override_settings

LOCAL_BACKENDS = dict(
    CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}},
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)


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
        
    async def test_typing_reaches_others_not_sender(self):
        ca = WebsocketCommunicator(application, self.url(self.a))
        cb = WebsocketCommunicator(application, self.url(self.b))
        await ca.connect()
        await cb.connect()

        await ca.send_json_to({"type": "typing"})
        event = await cb.receive_json_from()
        self.assertEqual(event["type"], "typing")
        self.assertEqual(event["user"]["username"], "a")
        self.assertTrue(await ca.receive_nothing())  

        await ca.disconnect()
        await cb.disconnect()

    async def test_typing_is_throttled(self):
        ca = WebsocketCommunicator(application, self.url(self.a))
        cb = WebsocketCommunicator(application, self.url(self.b))
        await ca.connect()
        await cb.connect()

        await ca.send_json_to({"type": "typing"})
        await ca.send_json_to({"type": "typing"})
        await cb.receive_json_from()
        self.assertTrue(await cb.receive_nothing())

        await ca.disconnect()
        await cb.disconnect()
        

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
    

@override_settings(**LOCAL_BACKENDS)
class PresenceTests(TransactionTestCase):
    def setUp(self):
        cache.clear()  
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b) 
    async def connect_user(self, user):
        url = f"/ws/user/?token={AccessToken.for_user(user)}"
        comm = WebsocketCommunicator(application, url)
        connected, _ = await comm.connect()
        self.assertTrue(connected)
        return comm

    async def test_snapshot_and_online_broadcast(self):
        ca = await self.connect_user(self.a)
        self.assertEqual((await ca.receive_json_from())["online_ids"], [])

        cb = await self.connect_user(self.b)
        snap = await cb.receive_json_from()
        self.assertEqual(snap["type"], "presence_snapshot")
        self.assertEqual(snap["online_ids"], [self.a.id])

        update = await ca.receive_json_from()
        self.assertEqual(update, {"type": "presence", "user_id": self.b.id, "online": True})

        await ca.disconnect()
        await cb.disconnect()

    async def test_offline_only_after_last_connection_closes(self):
        ca = await self.connect_user(self.a)
        await ca.receive_json_from()

        cb1 = await self.connect_user(self.b)
        await cb1.receive_json_from()
        await ca.receive_json_from()  

        cb2 = await self.connect_user(self.b)  
        await cb2.receive_json_from()
        self.assertTrue(await ca.receive_nothing()) 

        await cb1.disconnect()
        self.assertTrue(await ca.receive_nothing()) 

        await cb2.disconnect()
        update = await ca.receive_json_from()
        self.assertEqual(update, {"type": "presence", "user_id": self.b.id, "online": False})

        await ca.disconnect()

    async def test_non_contact_is_not_notified(self):
        cc = await self.connect_user(self.c)
        await cc.receive_json_from()
        ca = await self.connect_user(self.a)
        await ca.receive_json_from()
        self.assertTrue(await cc.receive_nothing())
        await cc.disconnect()
        await ca.disconnect()

    async def test_anonymous_rejected(self):
        comm = WebsocketCommunicator(application, "/ws/user/")
        connected, _ = await comm.connect()
        self.assertFalse(connected)