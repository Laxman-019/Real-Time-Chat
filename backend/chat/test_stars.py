from unittest.mock import patch

from asgiref.sync import sync_to_async
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application

from .models import Message, Room, Star

LOCAL_BACKENDS = dict(
    CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}},
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)


class StarApiTests(APITestCase):
    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)

    def make(self, text="m", **extra):
        return Message.objects.create(room=self.room, sender=self.b, text=text, **extra)

    def star(self, user, message, starred=True):
        self.client.force_authenticate(user)
        return self.client.post(
            f"/api/chat/messages/{message.id}/star/", {"starred": starred}, format="json"
        )

    def listed(self, user):
        self.client.force_authenticate(user)
        return [s["message"]["id"] for s in self.client.get("/api/chat/stars/").data["stars"]]

    def test_stars_are_private_and_can_be_removed(self):
        msg = self.make("keep this")
        res = self.star(self.a, msg)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["starred"])
        self.assertIsNotNone(res.data["starred_at"])

        self.assertEqual(self.listed(self.a), [msg.id])
        self.assertEqual(self.listed(self.b), [])   # nobody else sees it, not even the sender

        self.star(self.a, msg)                      # starring twice is harmless
        self.assertEqual(Star.objects.count(), 1)

        res = self.star(self.a, msg, False)
        self.assertFalse(res.data["starred"])
        self.assertIsNone(res.data["starred_at"])
        self.assertEqual(self.listed(self.a), [])
        self.assertEqual(self.star(self.a, msg, False).status_code, 200)   # so is unstarring twice

    def test_list_is_newest_star_first_and_carries_the_full_message(self):
        first, second = self.make("first"), self.make("second")
        self.star(self.a, first)
        self.star(self.a, second)

        self.client.force_authenticate(self.a)
        stars = self.client.get("/api/chat/stars/").data["stars"]
        self.assertEqual([s["message"]["id"] for s in stars], [second.id, first.id])
        self.assertEqual(stars[0]["message"]["text"], "second")
        self.assertEqual(stars[0]["message"]["sender"]["username"], "b")
        self.assertIn("starred_at", stars[0])

    def test_validation_and_what_can_be_starred(self):
        msg = self.make()
        self.client.force_authenticate(self.a)
        res = self.client.post(f"/api/chat/messages/{msg.id}/star/", {"starred": "yes"}, format="json")
        self.assertEqual(res.status_code, 400)

        system = self.make("a renamed the group", is_system=True)
        gone = self.make("oops", deleted_at="2026-12-20T10:00:00Z")
        self.assertEqual(self.star(self.a, system).status_code, 400)
        self.assertEqual(self.star(self.a, gone).status_code, 400)
        self.assertEqual(self.star(self.c, msg).status_code, 404)   # not a member
        self.assertEqual(Star.objects.count(), 0)

    def test_deleted_messages_and_chats_i_left_disappear_from_the_list(self):
        keep, doomed = self.make("keep"), self.make("doomed")
        self.star(self.a, keep)
        self.star(self.a, doomed)

        self.client.force_authenticate(self.b)   # b sent them, so b can delete
        self.assertEqual(self.client.delete(f"/api/chat/messages/{doomed.id}/").status_code, 204)
        self.assertEqual(self.listed(self.a), [keep.id])

        self.room.members.remove(self.a)          # a leaves the chat: its stars are hidden
        self.assertEqual(self.listed(self.a), [])
        self.room.members.add(self.a)             # and come back if a returns
        self.assertEqual(self.listed(self.a), [keep.id])

    @patch("chat.views_stars.MAX_STARS", 2)
    def test_there_is_a_limit_and_it_ignores_hidden_stars(self):
        m1, m2, m3 = self.make("1"), self.make("2"), self.make("3")
        self.assertEqual(self.star(self.a, m1).status_code, 200)
        self.assertEqual(self.star(self.a, m2).status_code, 200)

        res = self.star(self.a, m3)
        self.assertEqual(res.status_code, 400)
        self.assertIn("at most 2", res.data["detail"])
        self.assertEqual(self.star(self.a, m1).status_code, 200)   # re-starring at the limit is fine

        self.star(self.a, m2, False)
        self.assertEqual(self.star(self.a, m3).status_code, 200)   # a slot is free again

    def test_stars_never_appear_in_shared_message_payloads(self):
        msg = self.make()
        self.star(self.a, msg)
        self.client.force_authenticate(self.b)
        item = self.client.get(f"/api/chat/rooms/{self.room.id}/messages/").data["results"][0]
        self.assertNotIn("is_starred", item)
        self.assertNotIn("starred", item)

    def test_login_required(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/chat/stars/").status_code, 401)


@override_settings(**LOCAL_BACKENDS)
class StarEventTests(TransactionTestCase):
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

    async def test_only_my_own_tabs_hear_about_my_stars(self):
        msg = await database_sync_to_async(Message.objects.create)(
            room=self.room, sender=self.b, text="x"
        )
        ua = await self.connect_user(self.a)
        await ua.receive_json_from()   # presence snapshot
        ub = await self.connect_user(self.b)
        await ub.receive_json_from()
        await ua.receive_json_from()   # b came online

        def star(starred):
            client = APIClient()
            client.force_authenticate(self.a)
            return client.post(f"/api/chat/messages/{msg.id}/star/", {"starred": starred}, format="json")

        self.assertEqual((await sync_to_async(star)(True)).status_code, 200)
        self.assertEqual(
            await ua.receive_json_from(),
            {"type": "star_changed", "message_id": msg.id, "starred": True},
        )
        self.assertTrue(await ub.receive_nothing())

        await sync_to_async(star)(False)
        self.assertEqual(
            await ua.receive_json_from(),
            {"type": "star_changed", "message_id": msg.id, "starred": False},
        )

        await ua.disconnect()
        await ub.disconnect()