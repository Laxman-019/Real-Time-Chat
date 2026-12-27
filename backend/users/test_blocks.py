from django.contrib.auth.models import User
from rest_framework.test import APITestCase

from users.models import Block


class BlockApiTests(APITestCase):
    def setUp(self):
        self.a = User.objects.create_user("anna", password="Test@12345")
        self.b = User.objects.create_user("ben", password="Test@12345")
        self.client.force_authenticate(self.a)

    def test_block_list_and_unblock(self):
        res = self.client.post("/api/auth/blocks/", {"user_id": self.b.id}, format="json")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["username"], "ben")
        self.assertEqual([u["id"] for u in self.client.get("/api/auth/blocks/").data], [self.b.id])

        again = self.client.post("/api/auth/blocks/", {"user_id": self.b.id}, format="json")
        self.assertEqual(again.status_code, 200)   # blocking twice is harmless
        self.assertEqual(Block.objects.count(), 1)

        url = f"/api/auth/blocks/{self.b.id}/"
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.client.get("/api/auth/blocks/").data, [])
        self.assertEqual(self.client.delete(url).status_code, 204)   # unblocking twice is harmless

    def test_validation(self):
        post = lambda body: self.client.post("/api/auth/blocks/", body, format="json")
        self.assertEqual(post({"user_id": self.a.id}).status_code, 400)
        self.assertEqual(post({"user_id": "abc"}).status_code, 400)
        self.assertEqual(post({}).status_code, 400)
        self.assertEqual(post({"user_id": 999999}).status_code, 404)

    def test_the_list_only_shows_people_i_blocked(self):
        Block.objects.create(blocker=self.b, blocked=self.a)   # ben blocked anna, not the other way round
        self.assertEqual(self.client.get("/api/auth/blocks/").data, [])

    def test_login_required(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get("/api/auth/blocks/").status_code, 401)