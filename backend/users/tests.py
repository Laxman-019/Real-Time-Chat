import os
import shutil
import tempfile

from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from users.models import Profile

TEST_MEDIA = tempfile.mkdtemp()
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64
JPEG = b"\xff\xd8\xff\xe0" + b"0" * 64
GIF = b"GIF89a" + b"0" * 64
URL = "/api/auth/profile/"


@override_settings(MEDIA_ROOT=TEST_MEDIA)
class ProfileTests(APITestCase):
    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(TEST_MEDIA, ignore_errors=True)
        super().tearDownClass()

    def setUp(self):
        self.a = User.objects.create_user("anna", email="a@example.com", password="Test@12345")
        self.b = User.objects.create_user("ben", password="Test@12345")
        self.client.force_authenticate(self.a)

    def upload(self, name, content):
        return self.client.patch(
            URL, {"avatar": SimpleUploadedFile(name, content)}, format="multipart"
        )

    def avatar_path(self):
        return Profile.objects.get(user=self.a).avatar.path

    def test_defaults_and_login_required(self):
        res = self.client.get(URL)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["username"], "anna")
        self.assertEqual(res.data["display_name"], "")
        self.assertIsNone(res.data["avatar_url"])

        self.client.force_authenticate(None)
        self.assertEqual(self.client.get(URL).status_code, 401)

    def test_update_text_fields_and_clean_whitespace(self):
        res = self.client.patch(
            URL, {"display_name": "  Anna    Lee ", "bio": "  hello  "}, format="json"
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["display_name"], "Anna Lee")
        self.assertEqual(res.data["bio"], "hello")

    def test_text_validation(self):
        for body in (
            {"display_name": "x" * 51},
            {"bio": "x" * 201},
            {"display_name": 123},
        ):
            with self.subTest(body=body):
                self.assertEqual(self.client.patch(URL, body, format="json").status_code, 400)

    def test_upload_replace_and_remove_avatar_cleans_up_files(self):
        res = self.upload("me.png", PNG)
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.data["avatar_url"].startswith("/media/avatars/"))
        first = self.avatar_path()
        self.assertTrue(os.path.exists(first))

        self.upload("me.jpg", JPEG)
        second = self.avatar_path()
        self.assertNotEqual(first, second)
        self.assertFalse(os.path.exists(first))
        self.assertTrue(os.path.exists(second))

        res = self.client.patch(URL, {"remove_avatar": True}, format="json")
        self.assertIsNone(res.data["avatar_url"])
        self.assertFalse(os.path.exists(second))

    def test_rejects_bad_avatars(self):
        cases = [
            ("run.exe", b"MZ" + b"0" * 20),
            ("fake.png", b"this is not an image at all"),
            ("anim.gif", GIF),
            ("big.png", PNG + b"0" * (2 * 1024 * 1024)),
        ]
        for name, body in cases:
            with self.subTest(name=name):
                self.assertEqual(self.upload(name, body).status_code, 400)
        self.assertIsNone(self.client.get(URL).data["avatar_url"])

    def test_others_see_my_name_and_photo(self):
        self.client.patch(URL, {"display_name": "Anna Lee"}, format="json")
        self.upload("me.png", PNG)

        self.client.force_authenticate(self.b)
        users = self.client.get("/api/auth/users/").data
        anna = next(u for u in users if u["id"] == self.a.id)
        self.assertEqual(anna["display_name"], "Anna Lee")
        self.assertTrue(anna["avatar_url"].startswith("/media/avatars/"))

        res = self.client.post("/api/chat/rooms/private/", {"user_id": self.a.id}, format="json")
        self.assertEqual(res.data["display_name"], "Anna Lee")
        member = next(m for m in res.data["members"] if m["id"] == self.a.id)
        self.assertTrue(member["avatar_url"])