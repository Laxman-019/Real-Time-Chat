import shutil
import tempfile

from asgiref.sync import sync_to_async
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application
from users.models import Block, Profile

from .models import Message, Room

LOCAL_BACKENDS = dict(
    CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}},
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)
TEST_MEDIA = tempfile.mkdtemp()
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64
DM = "/api/chat/rooms/private/"


def private_room(*users):
    room = Room.objects.create(is_group=False)
    room.members.add(*users)
    return room


@override_settings(MEDIA_ROOT=TEST_MEDIA)
class BlockedMessagingApiTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TEST_MEDIA, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.room = private_room(self.a, self.b)

    def test_new_private_chat_is_refused_when_blocked_either_way(self):
        Block.objects.create(blocker=self.a, blocked=self.c)
        self.client.force_authenticate(self.a)
        self.assertEqual(self.client.post(DM, {"user_id": self.c.id}, format="json").status_code, 403)
        self.client.force_authenticate(self.c)
        self.assertEqual(self.client.post(DM, {"user_id": self.a.id}, format="json").status_code, 403)
        self.assertFalse(Room.objects.filter(members=self.c).exists())

    def test_existing_chat_stays_readable_and_only_the_blocker_sees_the_flag(self):
        Message.objects.create(room=self.room, sender=self.b, text="hi")
        Block.objects.create(blocker=self.a, blocked=self.b)

        self.client.force_authenticate(self.a)
        self.assertTrue(self.client.get("/api/chat/rooms/").data[0]["is_blocked"])
        history = self.client.get(f"/api/chat/rooms/{self.room.id}/messages/").data["results"]
        self.assertEqual(len(history), 1)

        self.client.force_authenticate(self.b)   # the blocked person is not told
        self.assertFalse(self.client.get("/api/chat/rooms/").data[0]["is_blocked"])
        res = self.client.post(DM, {"user_id": self.a.id}, format="json")
        self.assertEqual(res.status_code, 200)   # the existing chat is returned

    def test_groups_are_never_blocked(self):
        group = Room.objects.create(is_group=True, name="team", created_by=self.a)
        group.members.add(self.a, self.b, self.c)
        Block.objects.create(blocker=self.a, blocked=self.b)
        self.client.force_authenticate(self.a)
        self.assertFalse(self.client.get(f"/api/chat/rooms/{group.id}/").data["is_blocked"])

    def test_upload_is_refused_in_a_blocked_chat(self):
        Block.objects.create(blocker=self.a, blocked=self.b)
        url = f"/api/chat/rooms/{self.room.id}/upload/"

        self.client.force_authenticate(self.a)
        res = self.client.post(url, {"file": SimpleUploadedFile("cat.png", PNG)}, format="multipart")
        self.assertEqual(res.status_code, 403)
        self.assertIn("Unblock", res.data["detail"])

        self.client.force_authenticate(self.b)
        res = self.client.post(url, {"file": SimpleUploadedFile("cat.png", PNG)}, format="multipart")
        self.assertEqual(res.status_code, 403)
        self.assertNotIn("Unblock", res.data["detail"])
        self.assertEqual(Message.objects.count(), 0)

    def last_seen_of(self, viewer, member):
        self.client.force_authenticate(viewer)
        data = self.client.get(f"/api/chat/rooms/{self.room.id}/").data
        return next(m for m in data["members"] if m["id"] == member.id)["last_seen"]

    def test_last_seen_is_hidden_both_ways(self):
        Profile.objects.filter(user__in=[self.a, self.b]).update(last_seen=timezone.now())
        self.assertIsNotNone(self.last_seen_of(self.a, self.b))

        Block.objects.create(blocker=self.a, blocked=self.b)
        self.assertIsNone(self.last_seen_of(self.a, self.b))
        self.assertIsNone(self.last_seen_of(self.b, self.a))

    def test_forwarding_into_a_blocked_chat_is_refused(self):
        other = private_room(self.a, self.c)
        msg = Message.objects.create(room=self.room, sender=self.b, text="hello")
        Block.objects.create(blocker=self.a, blocked=self.c)

        self.client.force_authenticate(self.a)
        res = self.client.post(
            f"/api/chat/messages/{msg.id}/forward/", {"room_ids": [other.id]}, format="json"
        )
        self.assertEqual(res.status_code, 403)
        self.assertEqual(Message.objects.filter(room=other).count(), 0)


@override_settings(**LOCAL_BACKENDS)
class BlockedSocketTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.d = User.objects.create_user("d", password="Test@12345")   # shares no chat with anyone
        self.room = private_room(self.a, self.b)

    def chat_url(self, user, room=None):
        return f"/ws/chat/{(room or self.room).id}/?token={AccessToken.for_user(user)}"

    async def connect_user(self, user):
        comm = WebsocketCommunicator(application, f"/ws/user/?token={AccessToken.for_user(user)}")
        connected, _ = await comm.connect()
        self.assertTrue(connected)
        return comm

    async def test_blocked_chat_refuses_messages_with_the_right_error(self):
        await database_sync_to_async(Block.objects.create)(blocker=self.a, blocked=self.b)

        for user, expects_unblock_hint in ((self.a, True), (self.b, False)):
            comm = WebsocketCommunicator(application, self.chat_url(user))
            await comm.connect()
            await comm.send_json_to({"text": "hi"})
            event = await comm.receive_json_from()
            self.assertEqual(event["type"], "error")
            self.assertEqual("Unblock" in event["detail"], expects_unblock_hint)
            await comm.disconnect()

        count = await database_sync_to_async(Message.objects.count)()
        self.assertEqual(count, 0)

    async def test_group_chat_ignores_blocks(self):
        group = await database_sync_to_async(Room.objects.create)(
            is_group=True, name="team", created_by=self.a
        )
        await database_sync_to_async(group.members.add)(self.a, self.b, self.c)
        await database_sync_to_async(Block.objects.create)(blocker=self.a, blocked=self.b)

        comm = WebsocketCommunicator(application, self.chat_url(self.a, group))
        await comm.connect()
        await comm.send_json_to({"text": "hello team"})
        event = await comm.receive_json_from()
        self.assertEqual(event["type"], "message")
        await comm.disconnect()

    async def test_presence_is_hidden_both_ways(self):
        await database_sync_to_async(Block.objects.create)(blocker=self.a, blocked=self.b)

        ua = await self.connect_user(self.a)
        self.assertEqual((await ua.receive_json_from())["online_ids"], [])
        ub = await self.connect_user(self.b)
        self.assertEqual((await ub.receive_json_from())["online_ids"], [])   # a is online but hidden
        self.assertTrue(await ua.receive_nothing())                          # a isn't told b arrived

        await ua.disconnect()
        await ub.disconnect()

    async def test_block_event_reaches_both_people_and_nobody_else(self):
        ua = await self.connect_user(self.a)
        await ua.receive_json_from()
        ub = await self.connect_user(self.b)
        await ub.receive_json_from()
        await ua.receive_json_from()   # presence: b came online
        ud = await self.connect_user(self.d)
        await ud.receive_json_from()

        def block():
            client = APIClient()
            client.force_authenticate(self.a)
            return client.post("/api/auth/blocks/", {"user_id": self.b.id}, format="json")

        res = await sync_to_async(block)()
        self.assertEqual(res.status_code, 201)
        self.assertEqual(await ua.receive_json_from(), {"type": "block_changed"})
        self.assertEqual(await ub.receive_json_from(), {"type": "block_changed"})
        self.assertTrue(await ud.receive_nothing())

        for comm in (ua, ub, ud):
            await comm.disconnect()