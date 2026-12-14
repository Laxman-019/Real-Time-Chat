from django.contrib.auth.models import User
from rest_framework import generics, permissions

from .serializers import RegisterSerializer, UserSerializer

from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Profile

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
        return User.objects.exclude(id=self.request.user.id).order_by("username")
    
    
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