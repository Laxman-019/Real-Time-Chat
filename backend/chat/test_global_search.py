from unittest.mock import patch

from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APITestCase

from .models import Message, Room, RoomRead


class GlobalSearchTests(APITestCase):
    URL = "/api/chat/search/"

    def setUp(self):
        self.a = User.objects.create_user("a", password="Test@12345")
        self.b = User.objects.create_user("b", password="Test@12345")
        self.c = User.objects.create_user("c", password="Test@12345")

        self.ab = Room.objects.create(is_group=False)
        self.ab.members.add(self.a, self.b)
        self.ac = Room.objects.create(is_group=False)
        self.ac.members.add(self.a, self.c)
        self.bc = Room.objects.create(is_group=False)   # a is not in this one
        self.bc.members.add(self.b, self.c)

    def make(self, room, text, sender=None, **extra):
        return Message.objects.create(room=room, sender=sender or self.b, text=text, **extra)

    def search(self, user, q):
        self.client.force_authenticate(user)
        return self.client.get(self.URL, {"q": q})

    def texts(self, user, q):
        return [m["text"] for m in self.search(user, q).data["results"]]

    def test_finds_messages_in_every_chat_i_belong_to_newest_first(self):
        first = self.make(self.ab, "pizza night")
        second = self.make(self.ac, "pizza party", sender=self.c)

        res = self.search(self.a, "pizza")
        self.assertEqual(res.status_code, 200)
        self.assertEqual([m["id"] for m in res.data["results"]], [second.id, first.id])
        self.assertEqual([m["room"] for m in res.data["results"]], [self.ac.id, self.ab.id])
        self.assertFalse(res.data["has_more"])

    def test_results_carry_what_the_client_needs(self):
        self.make(self.ab, "pizza night")
        item = self.search(self.a, "pizza").data["results"][0]
        for key in ("id", "room", "text", "timestamp", "attachment_name", "attachment_type"):
            self.assertIn(key, item)
        self.assertEqual(item["sender"]["username"], "b")

    def test_never_returns_chats_i_am_not_in(self):
        self.make(self.bc, "pizza secret", sender=self.c)
        self.assertEqual(self.texts(self.a, "pizza"), [])
        self.assertEqual(self.texts(self.b, "pizza"), ["pizza secret"])   # the people in it do see it

    def test_is_case_insensitive_and_ignores_surrounding_spaces(self):
        self.make(self.ab, "Pizza night")
        self.assertEqual(self.texts(self.a, "  PIZZA "), ["Pizza night"])

    def test_short_or_missing_queries_return_nothing(self):
        self.make(self.ab, "pizza night")
        self.client.force_authenticate(self.a)
        for params in ({"q": "p"}, {"q": ""}, {"q": "   "}, {}):
            with self.subTest(params=params):
                res = self.client.get(self.URL, params)
                self.assertEqual(res.status_code, 200)
                self.assertEqual(res.data, {"results": [], "has_more": False})

    def test_skips_deleted_and_system_messages(self):
        self.make(self.ab, "pizza visible")
        self.make(self.ab, "pizza removed", deleted_at=timezone.now())
        self.make(self.ab, "b renamed the group to pizza", is_system=True)
        self.assertEqual(self.texts(self.a, "pizza"), ["pizza visible"])

    def test_matches_file_names_but_not_voice_message_names(self):
        pdf = self.make(
            self.ab, "", attachment_name="menu-pizza.pdf", attachment_type="application/pdf"
        )
        self.make(
            self.ab, "", attachment_name="voice-1766000000.webm", attachment_type="audio/webm"
        )

        self.assertEqual([m["id"] for m in self.search(self.a, "pizza").data["results"]], [pdf.id])
        self.assertEqual(self.search(self.a, "voice").data["results"], [])
        self.assertEqual(self.search(self.a, "webm").data["results"], [])

    def test_wildcard_characters_are_literal(self):
        self.make(self.ab, "100% sure")
        self.make(self.ab, "100 sure")
        self.make(self.ab, "a_b")
        self.make(self.ab, "axb")
        self.assertEqual(self.texts(self.a, "100%"), ["100% sure"])
        self.assertEqual(self.texts(self.a, "a_b"), ["a_b"])

    def test_archived_chats_are_searched_too(self):
        self.make(self.ab, "pizza night")
        RoomRead.objects.create(user=self.a, room=self.ab, archived_at=timezone.now())
        self.assertEqual(self.texts(self.a, "pizza"), ["pizza night"])

    @patch("chat.views_search.GLOBAL_LIMIT", 3)
    def test_limit_and_has_more(self):
        for i in range(5):
            self.make(self.ab, f"pizza {i}")

        res = self.search(self.a, "pizza")
        self.assertEqual([m["text"] for m in res.data["results"]], ["pizza 4", "pizza 3", "pizza 2"])
        self.assertTrue(res.data["has_more"])

    @patch("chat.views_search.GLOBAL_LIMIT", 3)
    def test_exactly_the_limit_is_not_reported_as_more(self):
        for i in range(3):
            self.make(self.ab, f"pizza {i}")
        res = self.search(self.a, "pizza")
        self.assertEqual(len(res.data["results"]), 3)
        self.assertFalse(res.data["has_more"])

    def test_login_required(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(self.URL, {"q": "pizza"}).status_code, 401)