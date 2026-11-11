from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from .models import Message, Room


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