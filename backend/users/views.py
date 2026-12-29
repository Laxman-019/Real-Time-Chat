from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.storage import default_storage
from django.shortcuts import get_object_or_404
from rest_framework import generics, permissions
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from chat.notify import notify_block_changed, notify_profile_updated

from .accounts import delete_account
from .avatars import validate_avatar
from .models import Block, Profile
from .serializers import RegisterSerializer, UserSerializer

MAX_NAME = 50   # keep in sync with src/pages/Profile.jsx
MAX_BIO = 200


class RegisterView(generics.CreateAPIView):
    queryset = User.objects.all()
    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]


class MeView(generics.RetrieveAPIView):
    serializer_class = UserSerializer

    def get_object(self):
        return self.request.user


class UserListView(generics.ListAPIView):
    serializer_class = UserSerializer

    def get_queryset(self):
        return (
            User.objects.exclude(id=self.request.user.id)
            .select_related("profile")
            .order_by("username")
        )


class SettingsView(APIView):
    def _profile(self, request):
        profile, _ = Profile.objects.get_or_create(user=request.user)
        return profile

    def get(self, request):
        return Response({"send_receipts": self._profile(request).send_receipts})

    def patch(self, request):
        value = request.data.get("send_receipts")
        if not isinstance(value, bool):
            return Response({"detail": "send_receipts must be true or false."}, status=400)
        profile = self._profile(request)
        profile.send_receipts = value
        profile.save(update_fields=["send_receipts"])
        return Response({"send_receipts": value})


def profile_payload(user):
    profile, _ = Profile.objects.get_or_create(user=user)
    return {
        "id": user.id,
        "username": user.username,
        "email": user.email,
        "display_name": profile.display_name,
        "bio": profile.bio,
        "avatar_url": profile.avatar.url if profile.avatar else None,
    }


def clean_text(value, max_length, collapse):
    """Trimmed text, or None when it isn't text or is too long."""
    if not isinstance(value, str):
        return None
    text = " ".join(value.split()) if collapse else value.strip()
    return text if len(text) <= max_length else None


class ProfileView(APIView):
    """GET my profile. PATCH display_name, bio, avatar (file) and remove_avatar."""

    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        return Response(profile_payload(request.user))

    def patch(self, request):
        profile, _ = Profile.objects.get_or_create(user=request.user)
        data = request.data
        changes = {}

        if "display_name" in data:
            name = clean_text(data.get("display_name"), MAX_NAME, collapse=True)
            if name is None:
                return Response(
                    {"detail": f"Display name must be at most {MAX_NAME} characters."},
                    status=400,
                )
            changes["display_name"] = name

        if "bio" in data:
            bio = clean_text(data.get("bio"), MAX_BIO, collapse=False)
            if bio is None:
                return Response(
                    {"detail": f"Bio must be at most {MAX_BIO} characters."}, status=400
                )
            changes["bio"] = bio

        upload = request.FILES.get("avatar")
        remove = str(data.get("remove_avatar", "")).lower() in ("1", "true")
        if upload is not None:
            error = validate_avatar(upload)
            if error:
                return Response({"detail": error}, status=400)

        old_avatar = profile.avatar.name if profile.avatar else None
        for field, value in changes.items():
            setattr(profile, field, value)
        update_fields = list(changes)

        if upload is not None:
            profile.avatar = upload
            update_fields.append("avatar")
        elif remove and old_avatar:
            profile.avatar = None
            update_fields.append("avatar")

        if update_fields:
            profile.save(update_fields=update_fields)
            if "avatar" in update_fields and old_avatar:
                default_storage.delete(old_avatar)   # don't leave orphaned photos on disk
            notify_profile_updated(request.user)

        return Response(profile_payload(request.user))


class BlockListView(APIView):
    """GET the people I blocked. POST {"user_id": 3} to block someone."""

    def get(self, request):
        blocks = (
            Block.objects.filter(blocker=request.user)
            .select_related("blocked__profile")
            .order_by("-created_at")
        )
        return Response([UserSerializer(b.blocked).data for b in blocks])

    def post(self, request):
        try:
            user_id = int(request.data.get("user_id"))
        except (TypeError, ValueError):
            return Response({"detail": "A valid user_id is required."}, status=400)
        if user_id == request.user.id:
            return Response({"detail": "You cannot block yourself."}, status=400)

        target = get_object_or_404(User.objects.select_related("profile"), id=user_id)
        _, created = Block.objects.get_or_create(blocker=request.user, blocked=target)
        notify_block_changed([request.user.id, target.id])
        return Response(UserSerializer(target).data, status=201 if created else 200)


class BlockDetailView(APIView):
    def delete(self, request, user_id):
        deleted, _ = Block.objects.filter(blocker=request.user, blocked_id=user_id).delete()
        if deleted:
            notify_block_changed([request.user.id, user_id])
        return Response(status=204)


class SensitiveActionThrottle(UserRateThrottle):
    """Passwords are checked here, so guessing must be slow. Shared by both views below."""

    scope = "sensitive_action"
    rate = "5/min"


class ChangePasswordView(APIView):
    """POST {"current_password": "...", "new_password": "..."}"""

    throttle_classes = [SensitiveActionThrottle]

    def post(self, request):
        current = request.data.get("current_password")
        new = request.data.get("new_password")
        if not isinstance(current, str) or not isinstance(new, str) or not current or not new:
            return Response({"detail": "Current and new password are required."}, status=400)

        if not request.user.check_password(current):
            return Response({"detail": "Your current password is incorrect."}, status=400)
        if current == new:
            return Response(
                {"detail": "Choose a password different from your current one."}, status=400
            )

        try:
            validate_password(new, request.user)
        except DjangoValidationError as exc:
            return Response({"new_password": list(exc.messages)}, status=400)

        request.user.set_password(new)
        request.user.save(update_fields=["password"])
        return Response({"detail": "Password changed."})


class DeleteAccountView(APIView):
    """DELETE {"password": "..."}: permanently deletes my account and its data."""

    throttle_classes = [SensitiveActionThrottle]

    def delete(self, request):
        password = request.data.get("password")
        if not isinstance(password, str) or not request.user.check_password(password):
            return Response({"detail": "Your password is incorrect."}, status=400)
        if request.user.is_staff or request.user.is_superuser:
            return Response({"detail": "Admin accounts can't be deleted here."}, status=403)

        delete_account(request.user)
        return Response(status=204)