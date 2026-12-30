from asgiref.sync import sync_to_async
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.contrib.auth.models import User
from django.test import TransactionTestCase, override_settings
from rest_framework.test import APIClient, APITestCase
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application
from users.models import Block

from .models import Message, Room

LOCAL_BACKENDS = dict(
    CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}},
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)


class PinApiTests(APITestCase):
    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)
        self.pins_url = f"/api/chat/rooms/{self.room.id}/pins/"

    def make(self, text="m", **extra):
        return Message.objects.create(room=self.room, sender=self.b, text=text, **extra)

    def pin(self, user, message, pinned=True):
        self.client.force_authenticate(user)
        return self.client.post(
            f"/api/chat/messages/{message.id}/pin/", {"pinned": pinned}, format="json"
        )

    def pinned_ids(self, user):
        self.client.force_authenticate(user)
        return [m["id"] for m in self.client.get(self.pins_url).data["pins"]]

    def test_pinning_is_shared_by_everyone_in_the_chat(self):
        msg = self.make("lunch at 1")
        res = self.pin(self.a, msg)
        self.assertEqual(res.status_code, 200)
        self.assertEqual([m["id"] for m in res.data["pins"]], [msg.id])
        self.assertIsNotNone(res.data["pins"][0]["pinned_at"])

        self.assertEqual(self.pinned_ids(self.b), [msg.id])   # the other person sees it too

        res = self.pin(self.b, msg, False)                    # and anyone can unpin
        self.assertEqual(res.data["pins"], [])
        self.assertEqual(self.pinned_ids(self.a), [])

    def test_only_pinning_posts_a_system_message_and_repeats_are_harmless(self):
        msg = self.make()
        self.pin(self.a, msg)
        notices = Message.objects.filter(room=self.room, is_system=True)
        self.assertEqual([n.text for n in notices], ["a pinned a message"])

        self.pin(self.a, msg)               # pinning again changes nothing
        self.pin(self.a, msg, False)        # unpinning is silent
        self.pin(self.a, msg, False)
        self.assertEqual(Message.objects.filter(room=self.room, is_system=True).count(), 1)

    def test_a_fourth_pin_replaces_the_oldest(self):
        messages = [self.make(f"m{i}") for i in range(4)]
        for msg in messages:
            self.pin(self.a, msg)

        self.assertEqual(
            self.pinned_ids(self.a), [messages[3].id, messages[2].id, messages[1].id]
        )
        messages[0].refresh_from_db()
        self.assertIsNone(messages[0].pinned_at)

    def test_deleting_a_pinned_message_removes_its_pin_and_frees_the_slot(self):
        m1, m2, m3, m4 = (self.make(f"m{i}") for i in range(4))
        for msg in (m1, m2, m3):
            self.pin(self.a, msg)

        self.client.force_authenticate(self.b)   # b sent the messages
        self.assertEqual(self.client.delete(f"/api/chat/messages/{m1.id}/").status_code, 204)
        self.assertEqual(self.pinned_ids(self.a), [m3.id, m2.id])

        self.pin(self.a, m4)                      # three pins fit again: nothing is replaced
        self.assertEqual(self.pinned_ids(self.a), [m4.id, m3.id, m2.id])
        m2.refresh_from_db()
        self.assertIsNotNone(m2.pinned_at)

        listed = self.client.get(f"/api/chat/rooms/{self.room.id}/messages/").data["results"]
        deleted = next(m for m in listed if m["id"] == m1.id)
        self.assertIsNone(deleted["pinned_at"])

    def test_deleted_and_system_messages_cannot_be_pinned(self):
        system = self.make("a renamed the group", is_system=True)
        gone = self.make("oops", deleted_at="2026-12-20T10:00:00Z")
        self.assertEqual(self.pin(self.a, system).status_code, 400)
        self.assertEqual(self.pin(self.a, gone).status_code, 400)

    def test_validation_and_membership(self):
        msg = self.make()
        self.client.force_authenticate(self.a)
        res = self.client.post(f"/api/chat/messages/{msg.id}/pin/", {"pinned": "yes"}, format="json")
        self.assertEqual(res.status_code, 400)

        self.assertEqual(self.pin(self.c, msg).status_code, 404)       # not a member
        self.client.force_authenticate(self.c)
        self.assertEqual(self.client.get(self.pins_url).status_code, 404)

    def test_pinning_is_refused_in_a_blocked_chat(self):
        msg = self.make()
        Block.objects.create(blocker=self.a, blocked=self.b)
        res = self.pin(self.a, msg)
        self.assertEqual(res.status_code, 403)
        self.assertEqual(self.pin(self.b, msg).status_code, 403)
        msg.refresh_from_db()
        self.assertIsNone(msg.pinned_at)

    def test_messages_carry_their_pin_state(self):
        pinned, other = self.make("pinned"), self.make("not pinned")
        self.pin(self.a, pinned)
        results = self.client.get(f"/api/chat/rooms/{self.room.id}/messages/").data["results"]
        by_id = {m["id"]: m for m in results}
        self.assertIsNotNone(by_id[pinned.id]["pinned_at"])
        self.assertIsNone(by_id[other.id]["pinned_at"])


@override_settings(**LOCAL_BACKENDS)
class PinEventTests(TransactionTestCase):
    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)

    def chat_url(self, user):
        return f"/ws/chat/{self.room.id}/?token={AccessToken.for_user(user)}"

    async def test_pin_changes_reach_everyone_in_the_chat(self):
        msg = await database_sync_to_async(Message.objects.create)(
            room=self.room, sender=self.b, text="x"
        )
        ca = WebsocketCommunicator(application, self.chat_url(self.a))
        cb = WebsocketCommunicator(application, self.chat_url(self.b))
        self.assertTrue((await ca.connect())[0])
        self.assertTrue((await cb.connect())[0])

        def pin(pinned):
            client = APIClient()
            client.force_authenticate(self.a)
            return client.post(f"/api/chat/messages/{msg.id}/pin/", {"pinned": pinned}, format="json")

        self.assertEqual((await sync_to_async(pin)(True)).status_code, 200)

        for comm in (ca, cb):
            events = [await comm.receive_json_from(), await comm.receive_json_from()]
            self.assertEqual(
                sorted(e["type"] for e in events), ["message", "pins_changed"]
            )
            pins = next(e for e in events if e["type"] == "pins_changed")["pins"]
            self.assertEqual([p["id"] for p in pins], [msg.id])

        self.assertEqual((await sync_to_async(pin)(False)).status_code, 200)
        for comm in (ca, cb):
            event = await comm.receive_json_from()   # unpinning posts no system message
            self.assertEqual(event, {"type": "pins_changed", "pins": []})

        await ca.disconnect()
        await cb.disconnect()