import os
import shutil
import tempfile

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from users.models import Profile
from .models import Message, Room
from channels.db import database_sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import TransactionTestCase
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application

from django.core.cache import cache
from django.test import TransactionTestCase, override_settings

from asgiref.sync import sync_to_async
from .notify import notify_profile_updated, notify_room_created, notify_room_read
from .services import save_mentions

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
        
    
    def _room_with(self, *users):
        room = Room.objects.create(is_group=len(users) > 2)
        room.members.add(*users)
        return room

    def test_unread_mention_flag_and_mark_read_clears_it(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="hi @b")
        save_mentions(msg)

        self.client.force_authenticate(self.b)
        self.assertTrue(self.client.get("/api/chat/rooms/").data[0]["has_mention"])
        res = self.client.post(
            f"/api/chat/rooms/{room.id}/read/", {"last_read_id": msg.id}, format="json"
        )
        self.assertFalse(res.data["has_mention"])
        self.assertFalse(self.client.get("/api/chat/rooms/").data[0]["has_mention"])

        self.client.force_authenticate(self.a)   # the sender is never flagged
        self.assertFalse(self.client.get("/api/chat/rooms/").data[0]["has_mention"])

    def test_editing_a_message_updates_its_mentions(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="hi @b")
        save_mentions(msg)
        self.client.force_authenticate(self.a)
        res = self.client.patch(f"/api/chat/messages/{msg.id}/", {"text": "hi there"}, format="json")
        self.assertEqual(res.data["mentions"], [])
        res = self.client.patch(f"/api/chat/messages/{msg.id}/", {"text": "again @b"}, format="json")
        self.assertEqual([m["username"] for m in res.data["mentions"]], ["b"])

    def test_unread_counts_exclude_own_messages(self):
        room = self._room_with(self.a, self.b)
        Message.objects.create(room=room, sender=self.a, text="1")
        Message.objects.create(room=room, sender=self.a, text="2")
        Message.objects.create(room=room, sender=self.b, text="3")

        self.client.force_authenticate(self.b)
        self.assertEqual(self.client.get("/api/chat/rooms/").data[0]["unread_count"], 2)
        self.client.force_authenticate(self.a)
        self.assertEqual(self.client.get("/api/chat/rooms/").data[0]["unread_count"], 1)

    def test_mark_read_clears_and_never_goes_backwards(self):
        room = self._room_with(self.a, self.b)
        m1 = Message.objects.create(room=room, sender=self.a, text="1")
        Message.objects.create(room=room, sender=self.a, text="2")
        self.client.force_authenticate(self.b)
        url = f"/api/chat/rooms/{room.id}/read/"

        res = self.client.post(url, {"last_read_id": m1.id})
        self.assertEqual(res.data["unread_count"], 1)

        res = self.client.post(url, {"last_read_id": 99999})   
        self.assertEqual(res.data["unread_count"], 0)

        res = self.client.post(url, {"last_read_id": m1.id})   
        self.assertEqual(res.data["unread_count"], 0)

        self.assertEqual(self.client.post(url, {"last_read_id": "abc"}).status_code, 400)

        Message.objects.create(room=room, sender=self.a, text="3")
        self.assertEqual(self.client.get("/api/chat/rooms/").data[0]["unread_count"], 1)

    def test_mark_read_requires_membership(self):
        room = self._room_with(self.a, self.b)
        self.client.force_authenticate(self.c)
        res = self.client.post(f"/api/chat/rooms/{room.id}/read/")
        self.assertEqual(res.status_code, 404)

    def test_sender_can_delete_and_text_is_wiped(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="secret")
        self.client.force_authenticate(self.a)
        url = f"/api/chat/messages/{msg.id}/"

        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.client.delete(url).status_code, 204)   

        msg.refresh_from_db()
        self.assertEqual(msg.text, "")
        self.assertIsNotNone(msg.deleted_at)

        self.client.force_authenticate(self.b)
        item = self.client.get(f"/api/chat/rooms/{room.id}/messages/").data["results"][0]
        self.assertTrue(item["is_deleted"])
        self.assertEqual(item["text"], "")

    def test_other_member_cannot_delete(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="mine")
        self.client.force_authenticate(self.b)
        self.assertEqual(self.client.delete(f"/api/chat/messages/{msg.id}/").status_code, 403)
        msg.refresh_from_db()
        self.assertEqual(msg.text, "mine")

    def test_non_member_gets_404_on_delete(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="x")
        self.client.force_authenticate(self.c)
        self.assertEqual(self.client.delete(f"/api/chat/messages/{msg.id}/").status_code, 404)

    def test_deleted_message_is_not_unread(self):
        room = self._room_with(self.a, self.b)
        m1 = Message.objects.create(room=room, sender=self.a, text="1")
        Message.objects.create(room=room, sender=self.a, text="2")

        self.client.force_authenticate(self.b)
        self.assertEqual(self.client.get("/api/chat/rooms/").data[0]["unread_count"], 2)

        self.client.force_authenticate(self.a)
        self.client.delete(f"/api/chat/messages/{m1.id}/")

        self.client.force_authenticate(self.b)
        self.assertEqual(self.client.get("/api/chat/rooms/").data[0]["unread_count"], 1)
        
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
        
        
    def test_sender_can_edit_message(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="helo")
        self.client.force_authenticate(self.a)
        res = self.client.patch(f"/api/chat/messages/{msg.id}/", {"text": "hello"}, format="json")
        self.assertEqual(res.status_code, 200)
        msg.refresh_from_db()
        self.assertEqual(msg.text, "hello")
        self.assertIsNotNone(msg.edited_at)

    def test_other_member_cannot_edit(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="mine")
        self.client.force_authenticate(self.b)
        res = self.client.patch(f"/api/chat/messages/{msg.id}/", {"text": "hacked"}, format="json")
        self.assertEqual(res.status_code, 403)
        msg.refresh_from_db()
        self.assertEqual(msg.text, "mine")

    def test_cannot_edit_deleted_or_empty(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="x")
        self.client.force_authenticate(self.a)
        url = f"/api/chat/messages/{msg.id}/"
        self.assertEqual(self.client.patch(url, {"text": "  "}, format="json").status_code, 400)
        self.client.delete(url)
        self.assertEqual(self.client.patch(url, {"text": "new"}, format="json").status_code, 400)
        
    def test_room_exposes_read_state(self):
        room = self._room_with(self.a, self.b)
        m1 = Message.objects.create(room=room, sender=self.a, text="1")

        self.client.force_authenticate(self.b)
        self.client.post(f"/api/chat/rooms/{room.id}/read/", {"last_read_id": m1.id}, format="json")

        self.client.force_authenticate(self.a)
        data = self.client.get(f"/api/chat/rooms/{room.id}/").data
        self.assertEqual(data["read_state"][str(self.b.id)], m1.id)

    def test_room_members_include_last_seen(self):
        room = self._room_with(self.a, self.b)
        Profile.objects.filter(user=self.b).update(last_seen=timezone.now())
        self.client.force_authenticate(self.a)
        data = self.client.get(f"/api/chat/rooms/{room.id}/").data
        other = next(m for m in data["members"] if m["id"] == self.b.id)
        self.assertIsNotNone(other["last_seen"])

    def test_receipts_toggle_hides_read_state(self):
        room = self._room_with(self.a, self.b)
        m1 = Message.objects.create(room=room, sender=self.a, text="1")

        self.client.force_authenticate(self.b)
        self.assertEqual(self.client.get("/api/auth/settings/").data, {"send_receipts": True})
        bad = self.client.patch("/api/auth/settings/", {"send_receipts": "no"}, format="json")
        self.assertEqual(bad.status_code, 400)
        ok = self.client.patch("/api/auth/settings/", {"send_receipts": False}, format="json")
        self.assertFalse(ok.data["send_receipts"])

        self.client.post(f"/api/chat/rooms/{room.id}/read/", {"last_read_id": m1.id}, format="json")

        self.client.force_authenticate(self.a)
        data = self.client.get(f"/api/chat/rooms/{room.id}/").data
        self.assertNotIn(str(self.b.id), data["read_state"])

    def test_reaction_toggle_and_replace(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.a, text="hi")
        url = f"/api/chat/messages/{msg.id}/react/"

        self.client.force_authenticate(self.b)
        res = self.client.post(url, {"emoji": "👍"}, format="json")
        self.assertEqual(res.data["reactions"], [{"emoji": "👍", "count": 1, "user_ids": [self.b.id]}])

        res = self.client.post(url, {"emoji": "😂"}, format="json")
        self.assertEqual([r["emoji"] for r in res.data["reactions"]], ["😂"])

        res = self.client.post(url, {"emoji": "😂"}, format="json")
        self.assertEqual(res.data["reactions"], [])

        self.assertEqual(self.client.post(url, {"emoji": "nope"}, format="json").status_code, 400)

        self.client.force_authenticate(self.c)
        self.assertEqual(self.client.post(url, {"emoji": "👍"}, format="json").status_code, 404)

    def _group(self):
        room = Room.objects.create(is_group=True, name="team", created_by=self.a)
        room.members.add(self.a, self.b)
        return room

    def test_admin_can_rename_and_add_members(self):
        room = self._group()
        self.client.force_authenticate(self.a)
        res = self.client.patch(f"/api/chat/rooms/{room.id}/rename/", {"name": "crew"}, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["display_name"], "crew")

        res = self.client.post(
            f"/api/chat/rooms/{room.id}/members/", {"user_ids": [self.c.id]}, format="json"
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(len(res.data["members"]), 3)
        self.assertEqual(Message.objects.filter(room=room, is_system=True).count(), 2)

    def test_non_admin_cannot_manage_group(self):
        room = self._group()
        self.client.force_authenticate(self.b)
        res = self.client.patch(f"/api/chat/rooms/{room.id}/rename/", {"name": "x"}, format="json")
        self.assertEqual(res.status_code, 403)
        res = self.client.post(
            f"/api/chat/rooms/{room.id}/members/", {"user_ids": [self.c.id]}, format="json"
        )
        self.assertEqual(res.status_code, 403)

    def test_admin_can_remove_member(self):
        room = self._group()
        self.client.force_authenticate(self.a)
        res = self.client.delete(f"/api/chat/rooms/{room.id}/members/{self.b.id}/")
        self.assertEqual(res.status_code, 200)
        self.assertFalse(room.members.filter(id=self.b.id).exists())
        self.assertEqual(
            self.client.delete(f"/api/chat/rooms/{room.id}/members/{self.a.id}/").status_code, 400
        )

    def test_leaving_transfers_admin(self):
        room = self._group()
        self.client.force_authenticate(self.a)
        self.assertEqual(self.client.post(f"/api/chat/rooms/{room.id}/leave/").status_code, 204)
        room.refresh_from_db()
        self.assertEqual(room.created_by_id, self.b.id)
        self.assertFalse(room.members.filter(id=self.a.id).exists())

    def test_system_messages_are_not_unread(self):
        room = self._group()
        self.client.force_authenticate(self.a)
        self.client.patch(f"/api/chat/rooms/{room.id}/rename/", {"name": "crew"}, format="json")
        self.client.force_authenticate(self.b)
        self.assertEqual(self.client.get("/api/chat/rooms/").data[0]["unread_count"], 0)

    def test_search_finds_only_visible_matching_messages(self):
        room = self._room_with(self.a, self.b)
        Message.objects.create(room=room, sender=self.a, text="Pizza tonight?")
        gone = Message.objects.create(room=room, sender=self.a, text="pizza deleted")
        Message.objects.create(room=room, sender=self.b, text="hello")
        self.client.force_authenticate(self.a)
        self.client.delete(f"/api/chat/messages/{gone.id}/")

        url = f"/api/chat/rooms/{room.id}/search/"
        res = self.client.get(url, {"q": "PIZZA"})
        self.assertEqual([m["text"] for m in res.data["results"]], ["Pizza tonight?"])
        self.assertEqual(self.client.get(url, {"q": "p"}).data["results"], [])

        self.client.force_authenticate(self.c)
        self.assertEqual(self.client.get(url, {"q": "pizza"}).status_code, 404)

    def test_mute_is_per_user_and_survives_mark_read(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.b, text="hi")
        url = f"/api/chat/rooms/{room.id}/mute/"

        self.client.force_authenticate(self.a)
        self.assertEqual(self.client.post(url, {"muted": True}, format="json").status_code, 200)
        self.assertTrue(self.client.get("/api/chat/rooms/").data[0]["is_muted"])

        self.client.post(f"/api/chat/rooms/{room.id}/read/", {"last_read_id": msg.id}, format="json")
        self.assertTrue(self.client.get("/api/chat/rooms/").data[0]["is_muted"])

        self.client.force_authenticate(self.b)   # the other member is unaffected
        self.assertFalse(self.client.get("/api/chat/rooms/").data[0]["is_muted"])

        self.client.force_authenticate(self.a)
        self.client.post(url, {"muted": False}, format="json")
        self.assertFalse(self.client.get("/api/chat/rooms/").data[0]["is_muted"])

    def test_mute_validates_input_and_membership(self):
        room = self._room_with(self.a, self.b)
        url = f"/api/chat/rooms/{room.id}/mute/"
        self.client.force_authenticate(self.a)
        self.assertEqual(self.client.post(url, {"muted": "yes"}, format="json").status_code, 400)
        self.client.force_authenticate(self.c)
        self.assertEqual(self.client.post(url, {"muted": True}, format="json").status_code, 404)

    def test_forward_copies_text_to_other_rooms(self):
        r1 = self._room_with(self.a, self.b)
        r2 = self._room_with(self.a, self.c)
        msg = Message.objects.create(room=r1, sender=self.b, text="hello")

        self.client.force_authenticate(self.a)
        res = self.client.post(
            f"/api/chat/messages/{msg.id}/forward/", {"room_ids": [r2.id]}, format="json"
        )
        self.assertEqual(res.status_code, 201)
        copy = Message.objects.get(room=r2)
        self.assertEqual((copy.text, copy.sender_id, copy.is_forwarded), ("hello", self.a.id, True))
        self.assertEqual(Message.objects.filter(room=r1).count(), 1)

    def test_forward_rules(self):
        r1 = self._room_with(self.a, self.b)
        r2 = self._room_with(self.b, self.c)   # a is not a member here
        msg = Message.objects.create(room=r1, sender=self.b, text="x")
        url = f"/api/chat/messages/{msg.id}/forward/"

        self.client.force_authenticate(self.a)
        self.assertEqual(self.client.post(url, {"room_ids": [r2.id]}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"room_ids": []}, format="json").status_code, 400)

        self.client.force_authenticate(self.c)   # c can't even see the original message
        self.assertEqual(self.client.post(url, {"room_ids": [r2.id]}, format="json").status_code, 404)

        self.client.force_authenticate(self.b)
        self.client.delete(f"/api/chat/messages/{msg.id}/")
        self.client.force_authenticate(self.a)
        self.assertEqual(self.client.post(url, {"room_ids": [r1.id]}, format="json").status_code, 400)

    def test_pin_limit_unpin_and_per_user(self):
        rooms = [self._room_with(self.a, self.b) for _ in range(4)]
        pin = lambda room, value=True: self.client.post(
            f"/api/chat/rooms/{room.id}/pin/", {"pinned": value}, format="json"
        )

        self.client.force_authenticate(self.a)
        for room in rooms[:3]:
            res = pin(room)
            self.assertEqual(res.status_code, 200)
            self.assertIsNotNone(res.data["pinned_at"])

        self.assertEqual(pin(rooms[3]).status_code, 400)            # over the limit
        self.assertEqual(pin(rooms[0]).status_code, 200)            # re-pinning is harmless
        listed = self.client.get("/api/chat/rooms/").data
        self.assertEqual(sum(1 for r in listed if r["pinned_at"]), 3)

        self.assertIsNone(pin(rooms[0], False).data["pinned_at"])   # unpin frees a slot
        self.assertEqual(pin(rooms[3]).status_code, 200)

        self.client.force_authenticate(self.b)                      # pins are private
        self.assertTrue(all(r["pinned_at"] is None for r in self.client.get("/api/chat/rooms/").data))

    def test_pin_survives_mark_read_and_validates_input(self):
        room = self._room_with(self.a, self.b)
        msg = Message.objects.create(room=room, sender=self.b, text="hi")
        url = f"/api/chat/rooms/{room.id}/pin/"

        self.client.force_authenticate(self.a)
        self.client.post(url, {"pinned": True}, format="json")
        self.client.post(f"/api/chat/rooms/{room.id}/read/", {"last_read_id": msg.id}, format="json")
        self.assertIsNotNone(self.client.get("/api/chat/rooms/").data[0]["pinned_at"])

        self.assertEqual(self.client.post(url, {"pinned": "yes"}, format="json").status_code, 400)
        self.client.force_authenticate(self.c)
        self.assertEqual(self.client.post(url, {"pinned": True}, format="json").status_code, 404)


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

    async def test_delete_is_broadcast_to_room_and_user_sockets(self):
        msg = await database_sync_to_async(Message.objects.create)(
            room=self.room, sender=self.a, text="oops"
        )
        chat_b = WebsocketCommunicator(application, self.url(self.b))
        await chat_b.connect()
        user_b = WebsocketCommunicator(
            application, f"/ws/user/?token={AccessToken.for_user(self.b)}"
        )
        await user_b.connect()
        await user_b.receive_json_from()   

        def delete_as_a():
            client = APIClient()
            client.force_authenticate(self.a)
            return client.delete(f"/api/chat/messages/{msg.id}/")

        res = await sync_to_async(delete_as_a)()
        self.assertEqual(res.status_code, 204)

        self.assertEqual(
            await chat_b.receive_json_from(),
            {"type": "message_deleted", "room": self.room.id, "message_id": msg.id},
        )
        self.assertEqual(
            await user_b.receive_json_from(),
            {"type": "room_message_deleted", "room_id": self.room.id, "message_id": msg.id},
        )
        await chat_b.disconnect()
        await user_b.disconnect()
        
    async def test_read_receipt_is_broadcast_to_room(self):
        msg = await database_sync_to_async(Message.objects.create)(
            room=self.room, sender=self.a, text="hi"
        )
        chat_a = WebsocketCommunicator(application, self.url(self.a))
        await chat_a.connect()

        def read_as_b():
            client = APIClient()
            client.force_authenticate(self.b)
            return client.post(
                f"/api/chat/rooms/{self.room.id}/read/",
                {"last_read_id": msg.id},
                format="json",
            )

        res = await sync_to_async(read_as_b)()
        self.assertEqual(res.status_code, 200)
        self.assertEqual(
            await chat_a.receive_json_from(),
            {
                "type": "read_receipt",
                "room": self.room.id,
                "user_id": self.b.id,
                "last_read_id": msg.id,
            },
        )
        await chat_a.disconnect()

    async def test_message_rate_limit(self):
        ca = WebsocketCommunicator(application, self.url(self.a))
        await ca.connect()
        for i in range(11):
            await ca.send_json_to({"text": f"m{i}"})

        events = []
        while not await ca.receive_nothing():
            events.append(await ca.receive_json_from())

        errors = [e for e in events if e["type"] == "error"]
        self.assertEqual(len(errors), 1)
        self.assertIn("too fast", errors[0]["detail"])
        count = await database_sync_to_async(Message.objects.count)()
        self.assertEqual(count, 10)
        await ca.disconnect()

    async def test_reply_is_saved_and_serialized(self):
        original = await database_sync_to_async(Message.objects.create)(
            room=self.room, sender=self.b, text="original message"
        )
        ca = WebsocketCommunicator(application, self.url(self.a))
        await ca.connect()
        await ca.send_json_to({"text": "answer", "reply_to": original.id})
        event = await ca.receive_json_from()
        self.assertEqual(event["message"]["reply_to"]["id"], original.id)
        self.assertEqual(event["message"]["reply_to"]["sender"]["username"], "b")
        await ca.disconnect()

    async def test_reply_to_other_room_is_ignored(self):
        other_room = await database_sync_to_async(Room.objects.create)(is_group=False)
        foreign = await database_sync_to_async(Message.objects.create)(
            room=other_room, sender=self.b, text="private"
        )
        ca = WebsocketCommunicator(application, self.url(self.a))
        await ca.connect()
        await ca.send_json_to({"text": "sneaky", "reply_to": foreign.id})
        event = await ca.receive_json_from()
        self.assertIsNone(event["message"]["reply_to"])
        await ca.disconnect()

    async def test_mentions_are_saved_for_room_members_only(self):
        ca = WebsocketCommunicator(application, self.url(self.a))
        await ca.connect()
        await ca.send_json_to({"text": "hey @b and @c and @nobody, mail a@b.com"})
        event = await ca.receive_json_from()
        self.assertEqual([m["username"] for m in event["message"]["mentions"]], ["b"])
        await ca.disconnect()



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
        
    async def test_message_updates_every_members_user_socket(self):
        ca = await self.connect_user(self.a)
        await ca.receive_json_from()                 
        cb = await self.connect_user(self.b)
        await cb.receive_json_from()                
        await ca.receive_json_from()                
        cc = await self.connect_user(self.c)        
        await cc.receive_json_from()                

        chat = WebsocketCommunicator(
            application, f"/ws/chat/{self.room.id}/?token={AccessToken.for_user(self.a)}"
        )
        self.assertTrue((await chat.connect())[0])
        await chat.send_json_to({"text": "hello"})

        for comm in (ca, cb):
            event = await comm.receive_json_from()
            self.assertEqual(event["type"], "room_message")
            self.assertEqual(event["message"]["text"], "hello")
            self.assertEqual(event["message"]["room"], self.room.id)
        self.assertTrue(await cc.receive_nothing())

        for comm in (chat, ca, cb, cc):
            await comm.disconnect()

    async def test_room_created_notifies_only_the_other_members(self):
        ca = await self.connect_user(self.a)
        await ca.receive_json_from()
        cb = await self.connect_user(self.b)
        await cb.receive_json_from()
        await ca.receive_json_from()

        await sync_to_async(notify_room_created)(self.room, self.a)

        self.assertEqual(
            await cb.receive_json_from(),
            {"type": "room_created", "room_id": self.room.id},
        )
        self.assertTrue(await ca.receive_nothing())
        await ca.disconnect()
        await cb.disconnect()

    async def test_read_state_syncs_to_my_other_tabs(self):
        tab = await self.connect_user(self.b)
        await tab.receive_json_from()

        await sync_to_async(notify_room_read)(self.b, self.room.id, 0)

        self.assertEqual(
            await tab.receive_json_from(),
            {"type": "room_read", "room_id": self.room.id, "unread_count": 0},
        )
        await tab.disconnect()

    async def test_last_seen_saved_when_last_connection_closes(self):
        get_seen = database_sync_to_async(lambda: Profile.objects.get(user=self.a).last_seen)
        ca = await self.connect_user(self.a)
        await ca.receive_json_from()
        self.assertIsNone(await get_seen())
        await ca.disconnect()
        self.assertIsNotNone(await get_seen())
        
    async def test_profile_update_notifies_contacts_and_my_other_tabs(self):
        ca = await self.connect_user(self.a)
        await ca.receive_json_from()
        cb = await self.connect_user(self.b)
        await cb.receive_json_from()
        await ca.receive_json_from()          
        cc = await self.connect_user(self.c)  
        await cc.receive_json_from()

        await sync_to_async(notify_profile_updated)(self.b)

        expected = {"type": "profile_updated", "user_id": self.b.id}
        self.assertEqual(await ca.receive_json_from(), expected)
        self.assertEqual(await cb.receive_json_from(), expected)
        self.assertTrue(await cc.receive_nothing())

        for comm in (ca, cb, cc):
            await comm.disconnect()


TEST_MEDIA = tempfile.mkdtemp()
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64
WEBM = b"\x1a\x45\xdf\xa3" + b"0" * 64


@override_settings(MEDIA_ROOT=TEST_MEDIA)
class UploadTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TEST_MEDIA, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)
        self.url = f"/api/chat/rooms/{self.room.id}/upload/"
        self.client.force_authenticate(self.a)

    def test_upload_image_with_caption(self):
        f = SimpleUploadedFile("cat.png", PNG, content_type="image/png")
        res = self.client.post(self.url, {"file": f, "text": " look "}, format="multipart")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["text"], "look")
        self.assertEqual(res.data["attachment_name"], "cat.png")
        self.assertEqual(res.data["attachment_type"], "image/png")
        self.assertTrue(res.data["attachment_url"].startswith("/media/chat/"))

    def test_rejects_bad_files(self):
        exe = SimpleUploadedFile("run.exe", b"MZ" + b"0" * 20)
        self.assertEqual(self.client.post(self.url, {"file": exe}, format="multipart").status_code, 400)

        fake = SimpleUploadedFile("fake.png", b"this is not a png at all")
        self.assertEqual(self.client.post(self.url, {"file": fake}, format="multipart").status_code, 400)

        empty = SimpleUploadedFile("empty.png", b"")
        self.assertEqual(self.client.post(self.url, {"file": empty}, format="multipart").status_code, 400)

        big = SimpleUploadedFile("big.png", PNG + b"0" * (5 * 1024 * 1024))
        self.assertEqual(self.client.post(self.url, {"file": big}, format="multipart").status_code, 400)

        self.assertEqual(self.client.post(self.url, {}, format="multipart").status_code, 400)
        self.assertEqual(Message.objects.count(), 0)

    def test_non_member_cannot_upload(self):
        self.client.force_authenticate(self.c)
        f = SimpleUploadedFile("cat.png", PNG)
        self.assertEqual(self.client.post(self.url, {"file": f}, format="multipart").status_code, 404)

    def test_deleting_message_removes_file(self):
        f = SimpleUploadedFile("cat.png", PNG)
        res = self.client.post(self.url, {"file": f}, format="multipart")
        msg = Message.objects.get(id=res.data["id"])
        path = msg.attachment.path
        self.assertTrue(os.path.exists(path))

        self.assertEqual(self.client.delete(f"/api/chat/messages/{msg.id}/").status_code, 204)
        self.assertFalse(os.path.exists(path))

        item = self.client.get(f"/api/chat/rooms/{self.room.id}/messages/").data["results"][0]
        self.assertTrue(item["is_deleted"])
        self.assertIsNone(item["attachment_url"])
        self.assertEqual(item["attachment_name"], "")

    def test_upload_voice_message_with_duration(self):
        f = SimpleUploadedFile("voice.webm", WEBM, content_type="audio/webm;codecs=opus")
        res = self.client.post(self.url, {"file": f, "duration": "12"}, format="multipart")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["attachment_type"], "audio/webm")
        self.assertEqual(res.data["attachment_duration"], 12)

    def test_voice_duration_out_of_range_is_ignored_and_content_is_checked(self):
        ok = SimpleUploadedFile("v.webm", WEBM)
        res = self.client.post(self.url, {"file": ok, "duration": "99999"}, format="multipart")
        self.assertEqual(res.status_code, 201)
        self.assertIsNone(res.data["attachment_duration"])

        fake = SimpleUploadedFile("fake.webm", b"this is plain text, not audio")
        self.assertEqual(self.client.post(self.url, {"file": fake}, format="multipart").status_code, 400)

    def test_deleting_voice_message_clears_duration(self):
        f = SimpleUploadedFile("voice.webm", WEBM)
        res = self.client.post(self.url, {"file": f, "duration": "5"}, format="multipart")
        self.client.delete(f"/api/chat/messages/{res.data['id']}/")
        item = self.client.get(f"/api/chat/rooms/{self.room.id}/messages/").data["results"][0]
        self.assertIsNone(item["attachment_duration"])

    def test_forwarded_attachment_survives_deleting_the_original(self):
        other = Room.objects.create(is_group=False)
        other.members.add(self.a, self.c)
        f = SimpleUploadedFile("cat.png", PNG)
        res = self.client.post(self.url, {"file": f}, format="multipart")
        original = Message.objects.get(id=res.data["id"])

        fwd = self.client.post(
            f"/api/chat/messages/{original.id}/forward/", {"room_ids": [other.id]}, format="json"
        )
        self.assertEqual(fwd.status_code, 201)
        copy = Message.objects.get(room=other)
        self.assertNotEqual(copy.attachment.name, original.attachment.name)

        self.client.delete(f"/api/chat/messages/{original.id}/")
        self.assertTrue(os.path.exists(copy.attachment.path))


class HealthTests(APITestCase):
    def test_health_endpoint(self):
        res = self.client.get("/api/health/")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json(), {"status": "ok"})