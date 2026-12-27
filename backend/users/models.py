import os
import uuid

from django.conf import settings
from django.db import models


def avatar_path(instance, filename):
    ext = os.path.splitext(filename)[1].lower()
    return f"avatars/{uuid.uuid4().hex}{ext}"


class Profile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="profile"
    )
    last_seen = models.DateTimeField(null=True, blank=True)
    send_receipts = models.BooleanField(default=True)
    display_name = models.CharField(max_length=50, blank=True)
    bio = models.CharField(max_length=200, blank=True)
    avatar = models.FileField(upload_to=avatar_path, null=True, blank=True)

    def __str__(self):
        return f"Profile of {self.user}"


class Block(models.Model):
    blocker = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="blocks_made"
    )
    blocked = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="blocks_received"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["blocker", "blocked"], name="unique_block"),
            models.CheckConstraint(
                condition=~models.Q(blocker=models.F("blocked")), name="cannot_block_self"
            ),
        ]

    def __str__(self):
        return f"{self.blocker} blocked {self.blocked}"