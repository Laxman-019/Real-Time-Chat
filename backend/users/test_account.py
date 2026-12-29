import os
import shutil
import tempfile

from django.contrib.auth.models import User
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from chat.models import Message, Reaction, Room
from users.models import Block, Profile

TEST_MEDIA = tempfile.mkdtemp()
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64
LOCAL_CACHE = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}


@override_settings(CACHES=LOCAL_CACHE)
class PasswordChangeTests(APITestCase):
    URL = "/api/auth/password/"

    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user("anna", email="a@example.com", password="Old-pass-123")
        self.client.force_authenticate(self.user)

    def change(self, current="Old-pass-123", new="New-pass-4567"):
        return self.client.post(
            self.URL, {"current_password": current, "new_password": new}, format="json"
        )

    def login(self, password):
        self.client.force_authenticate(None)
        return self.client.post(
            "/api/auth/login/", {"username": "anna", "password": password}, format="json"
        )

    def test_changes_the_password(self):
        self.assertEqual(self.change().status_code, 200)
        self.assertEqual(self.login("New-pass-4567").status_code, 200)
        self.assertEqual(self.login("Old-pass-123").status_code, 401)

    def test_wrong_current_password_changes_nothing(self):
        res = self.change(current="not-my-password")
        self.assertEqual(res.status_code, 400)
        self.assertIn("incorrect", res.data["detail"])
        self.assertEqual(self.login("Old-pass-123").status_code, 200)

    def test_new_password_must_pass_django_validation(self):
        for weak in ("short", "12345678", "password"):
            with self.subTest(password=weak):
                res = self.change(new=weak)
                self.assertEqual(res.status_code, 400)
                self.assertTrue(res.data["new_password"])
        self.assertEqual(self.login("Old-pass-123").status_code, 200)

    def test_rejects_reusing_the_current_password_and_missing_fields(self):
        self.assertEqual(self.change(new="Old-pass-123").status_code, 400)
        for body in ({}, {"current_password": "x"}, {"new_password": "x"}, {"current_password": 5, "new_password": 6}):
            with self.subTest(body=body):
                self.assertEqual(self.client.post(self.URL, body, format="json").status_code, 400)

    def test_guessing_is_throttled(self):
        for _ in range(5):
            self.assertEqual(self.change(current="wrong").status_code, 400)
        self.assertEqual(self.change().status_code, 429)   # even the right password is refused

    def test_login_required(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.change().status_code, 401)


@override_settings(MEDIA_ROOT=TEST_MEDIA, CACHES=LOCAL_CACHE)
class DeleteAccountTests(APITestCase):
    URL = "/api/auth/account/"

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TEST_MEDIA, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        cache.clear()
        self.a = User.objects.create_user("anna", password="Test@12345")
        self.b = User.objects.create_user("ben", password="Test@12345")
        self.c = User.objects.create_user("cara", password="Test@12345")
        self.client.force_authenticate(self.a)

    def delete(self, password="Test@12345"):
        return self.client.delete(self.URL, {"password": password}, format="json")

    def test_wrong_password_keeps_the_account(self):
        self.assertEqual(self.delete("nope").status_code, 400)
        self.assertTrue(User.objects.filter(id=self.a.id).exists())

    def test_login_required(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.delete().status_code, 401)

    def test_admin_accounts_cannot_be_deleted_here(self):
        root = User.objects.create_superuser("root", "r@example.com", "Test@12345")
        self.client.force_authenticate(root)
        self.assertEqual(self.delete().status_code, 403)
        self.assertTrue(User.objects.filter(id=root.id).exists())

    def test_deleting_removes_data_and_cleans_up(self):
        profile = Profile.objects.get(user=self.a)
        profile.avatar.save("me.png", ContentFile(PNG))
        avatar_path = profile.avatar.path

        private = Room.objects.create(is_group=False)
        private.members.add(self.a, self.b)
        theirs = Message.objects.create(
            room=private, sender=self.b, text="hi",
            attachment=SimpleUploadedFile("their.png", PNG),
            attachment_name="their.png", attachment_type="image/png",
        )
        Message.objects.create(room=private, sender=self.a, text="yo")

        group = Room.objects.create(is_group=True, name="team", created_by=self.a)
        group.members.add(self.a, self.b, self.c)
        mine = Message.objects.create(
            room=group, sender=self.a, text="from anna",
            attachment=SimpleUploadedFile("mine.png", PNG),
            attachment_name="mine.png", attachment_type="image/png",
        )
        from_ben = Message.objects.create(room=group, sender=self.b, text="from ben")
        Reaction.objects.create(message=from_ben, user=self.a, emoji="👍")

        solo = Room.objects.create(is_group=True, name="solo", created_by=self.a)
        solo.members.add(self.a)

        unrelated = Room.objects.create(is_group=False)
        unrelated.members.add(self.b, self.c)
        Message.objects.create(room=unrelated, sender=self.b, text="keep me")
        Block.objects.create(blocker=self.a, blocked=self.c)

        files = [theirs.attachment.path, mine.attachment.path, avatar_path]
        self.assertTrue(all(os.path.exists(p) for p in files))

        self.assertEqual(self.delete().status_code, 204)

        self.assertFalse(User.objects.filter(id=self.a.id).exists())
        self.assertFalse(Room.objects.filter(id__in=[private.id, solo.id]).exists())
        for path in files:
            self.assertFalse(os.path.exists(path), f"file was not deleted: {path}")
        self.assertEqual(Block.objects.count(), 0)
        self.assertEqual(Reaction.objects.count(), 0)

        group.refresh_from_db()
        self.assertEqual(group.created_by_id, self.b.id)   # oldest remaining member
        self.assertEqual(
            set(group.members.values_list("id", flat=True)), {self.b.id, self.c.id}
        )
        self.assertEqual(
            list(Message.objects.filter(room=group).values_list("text", flat=True)), ["from ben"]
        )
        self.assertEqual(Message.objects.filter(room=unrelated).count(), 1)

    def test_deleted_users_cannot_log_in(self):
        self.assertEqual(self.delete().status_code, 204)
        self.client.force_authenticate(None)
        res = self.client.post(
            "/api/auth/login/", {"username": "anna", "password": "Test@12345"}, format="json"
        )
        self.assertEqual(res.status_code, 401)