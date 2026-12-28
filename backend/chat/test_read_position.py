from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from users.models import Profile

from .models import Message, Room


class ReadPositionTests(APITestCase):
    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")
        self.room = Room.objects.create(is_group=False)
        self.room.members.add(self.a, self.b)
        self.m1 = Message.objects.create(room=self.room, sender=self.a, text="1")
        self.m2 = Message.objects.create(room=self.room, sender=self.a, text="2")

    def mark_read(self, user, message):
        self.client.force_authenticate(user)
        return self.client.post(
            f"/api/chat/rooms/{self.room.id}/read/", {"last_read_id": message.id}, format="json"
        )

    def room_data(self, user):
        self.client.force_authenticate(user)
        return self.client.get(f"/api/chat/rooms/{self.room.id}/").data

    def test_starts_at_zero_and_follows_mark_read(self):
        self.assertEqual(self.room_data(self.b)["my_last_read_id"], 0)
        self.mark_read(self.b, self.m1)
        self.assertEqual(self.room_data(self.b)["my_last_read_id"], self.m1.id)

    def test_it_is_per_user(self):
        self.mark_read(self.b, self.m2)
        self.assertEqual(self.room_data(self.b)["my_last_read_id"], self.m2.id)
        self.assertEqual(self.room_data(self.a)["my_last_read_id"], 0)

    def test_still_returned_when_read_receipts_are_off(self):
        Profile.objects.filter(user=self.b).update(send_receipts=False)
        self.mark_read(self.b, self.m2)

        data = self.room_data(self.b)
        self.assertEqual(data["my_last_read_id"], self.m2.id)
        self.assertNotIn(str(self.b.id), data["read_state"])   # receipts stay private

    def test_list_and_new_room_responses_include_it(self):
        self.client.force_authenticate(self.b)
        self.assertEqual(self.client.get("/api/chat/rooms/").data[0]["my_last_read_id"], 0)

        res = self.client.post("/api/chat/rooms/private/", {"user_id": self.c.id}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["my_last_read_id"], 0)