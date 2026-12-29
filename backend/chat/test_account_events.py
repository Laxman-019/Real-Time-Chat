from asgiref.sync import sync_to_async
from django.contrib.auth.models import User
from django.core.cache import cache
from django.test import TransactionTestCase, override_settings
from channels.testing import WebsocketCommunicator
from rest_framework_simplejwt.tokens import AccessToken

from config.asgi import application
from users.accounts import delete_account

from .models import Room

LOCAL_BACKENDS = dict(
    CHANNEL_LAYERS={"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}},
    CACHES={"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}},
)


@override_settings(**LOCAL_BACKENDS)
class AccountDeletionEventTests(TransactionTestCase):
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

    async def test_deleting_an_account_signs_out_its_tabs_and_updates_contacts(self):
        room_id = self.room.id
        ua = await self.connect_user(self.a)
        await ua.receive_json_from()                 # presence snapshot
        ub = await self.connect_user(self.b)
        await ub.receive_json_from()                 # presence snapshot
        await ua.receive_json_from()                 # b came online

        await sync_to_async(delete_account)(self.a)

        self.assertEqual(await ua.receive_json_from(), {"type": "account_deleted"})
        self.assertEqual(
            await ub.receive_json_from(), {"type": "room_removed", "room_id": room_id}
        )

        await ua.disconnect()   # closing a deleted user's socket must not crash
        await ub.disconnect()