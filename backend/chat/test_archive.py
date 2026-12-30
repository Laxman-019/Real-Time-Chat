from asgiref.sync import sync_to_async
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application

from .models import Message, Room, RoomRead
from .notify import notify_message_created

LOCAL_BACKENDS = dict(
    CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}},
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)


def archive_url(room):
    return f"/api/chat/rooms/{room.id}/archive/"


class ArchiveApiTests(APITestCase):
    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)

    def archive(self, user, archived=True):
        self.client.force_authenticate(user)
        return self.client.post(archive_url(self.room), {"archived": archived}, format="json")

    def listed(self, user):
        self.client.force_authenticate(user)
        return self.client.get("/api/chat/rooms/").data[0]

    def test_archive_and_unarchive_are_per_user(self):
        res = self.archive(self.a)
        self.assertEqual(res.status_code, 200)
        self.assertIsNotNone(res.data["archived_at"])

        self.assertIsNotNone(self.listed(self.a)["archived_at"])
        self.assertIsNone(self.listed(self.b)["archived_at"])   # the other person is unaffected

        self.assertIsNone(self.archive(self.a, False).data["archived_at"])
        self.assertIsNone(self.listed(self.a)["archived_at"])

    def test_repeating_a_request_is_harmless(self):
        first = self.archive(self.a).data["archived_at"]
        self.assertEqual(self.archive(self.a).data["archived_at"], first)
        self.archive(self.a, False)
        self.assertEqual(self.archive(self.a, False).status_code, 200)

    def test_validation_and_membership(self):
        self.client.force_authenticate(self.a)
        res = self.client.post(archive_url(self.room), {"archived": "yes"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(self.archive(self.c).status_code, 404)

    def test_archiving_unpins_and_an_archived_chat_cannot_be_pinned(self):
        pin_url = f"/api/chat/rooms/{self.room.id}/pin/"
        self.client.force_authenticate(self.a)
        self.assertEqual(self.client.post(pin_url, {"pinned": True}, format="json").status_code, 200)
        self.assertIsNotNone(self.listed(self.a)["pinned_at"])

        self.archive(self.a)
        item = self.listed(self.a)
        self.assertIsNone(item["pinned_at"])
        self.assertIsNotNone(item["archived_at"])

        res = self.client.post(pin_url, {"pinned": True}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertIn("Unarchive", res.data["detail"])

        self.archive(self.a, False)
        self.assertEqual(self.client.post(pin_url, {"pinned": True}, format="json").status_code, 200)

    def test_reading_the_chat_keeps_it_archived(self):
        msg = Message.objects.create(room=self.room, sender=self.b, text="hi")
        self.archive(self.a)
        self.client.post(
            f"/api/chat/rooms/{self.room.id}/read/", {"last_read_id": msg.id}, format="json"
        )
        self.assertIsNotNone(self.listed(self.a)["archived_at"])

    def test_archived_chats_still_appear_in_the_list_with_their_unread_count(self):
        Message.objects.create(room=self.room, sender=self.b, text="hi")
        self.archive(self.a)
        item = self.listed(self.a)
        self.assertEqual(item["unread_count"], 1)


class UnarchiveRulesTests(APITestCase):
    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)

    def archive_for(self, user, muted=False):
        RoomRead.objects.update_or_create(
            user=user, room=self.room,
            defaults={"archived_at": timezone.now(), "muted": muted},
        )

    def archived(self, user):
        return RoomRead.objects.get(user=user, room=self.room).archived_at is not None

    def post(self, sender, text="hello", **extra):
        message = Message.objects.create(room=self.room, sender=sender, text=text, **extra)
        notify_message_created(message)
        return message

    def test_a_new_message_brings_the_chat_back(self):
        self.archive_for(self.a)
        self.post(self.b)
        self.assertFalse(self.archived(self.a))

    def test_a_muted_chat_stays_archived_unless_the_person_is_mentioned(self):
        self.archive_for(self.a, muted=True)
        self.post(self.b, "just chatting")
        self.assertTrue(self.archived(self.a))

        self.post(self.b, "hey @a, look")
        self.assertFalse(self.archived(self.a))

    def test_my_own_message_brings_it_back_even_when_muted(self):
        self.archive_for(self.a, muted=True)
        self.post(self.a)
        self.assertFalse(self.archived(self.a))

    def test_system_messages_never_unarchive(self):
        self.archive_for(self.a)
        self.post(self.b, "b renamed the group", is_system=True)
        self.assertTrue(self.archived(self.a))

    def test_only_people_who_archived_are_affected(self):
        self.archive_for(self.a)
        self.post(self.a)
        self.assertFalse(RoomRead.objects.filter(user=self.b).exists())   # no rows are invented


@override_settings(**LOCAL_BACKENDS)
class ArchiveSocketTests(TransactionTestCase):
    def setUp(self):
        cache.clear()
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)

    async def connect_user(self, user):
        comm = WebsocketCommunicator(application, f"/ws/user/?token={AccessToken.for_user(user)}")
        connected, _ = await comm.connect()
        self.assertTrue(connected)
        return comm

    async def test_a_message_over_the_socket_unarchives_and_announces_it(self):
        await database_sync_to_async(RoomRead.objects.create)(
            user=self.b, room=self.room, archived_at=timezone.now()
        )
        ub = await self.connect_user(self.b)
        await ub.receive_json_from()   # presence snapshot

        chat = WebsocketCommunicator(
            application, f"/ws/chat/{self.room.id}/?token={AccessToken.for_user(self.a)}"
        )
        self.assertTrue((await chat.connect())[0])
        await chat.send_json_to({"text": "hello"})

        events = [await ub.receive_json_from(), await ub.receive_json_from()]
        self.assertEqual({e["type"] for e in events}, {"room_message", "room_archived"})
        archived = next(e for e in events if e["type"] == "room_archived")
        self.assertEqual(archived["room_id"], self.room.id)
        self.assertIsNone(archived["archived_at"])

        row = await database_sync_to_async(RoomRead.objects.get)(user=self.b, room=self.room)
        self.assertIsNone(row.archived_at)

        await chat.disconnect()
        await ub.disconnect()

    async def test_archiving_syncs_my_other_tabs(self):
        ua = await self.connect_user(self.a)
        await ua.receive_json_from()

        def archive():
            client = APIClient()
            client.force_authenticate(self.a)
            return client.post(archive_url(self.room), {"archived": True}, format="json")

        res = await sync_to_async(archive)()
        self.assertEqual(res.status_code, 200)

        event = await ua.receive_json_from()
        self.assertEqual(event["type"], "room_archived")
        self.assertEqual(event["room_id"], self.room.id)
        self.assertIsNotNone(event["archived_at"])
        await ua.disconnect()