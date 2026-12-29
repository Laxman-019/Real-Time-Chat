from django.urls import path
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .views import (
    BlockDetailView, BlockListView, ChangePasswordView, DeleteAccountView, MeView,
    ProfileView, RegisterView, SettingsView, UserListView,
)

urlpatterns = [
    path("register/", RegisterView.as_view()),
    path("login/", TokenObtainPairView.as_view()),
    path("token/refresh/", TokenRefreshView.as_view()),
    path("me/", MeView.as_view()),
    path("users/", UserListView.as_view()),
    path("settings/", SettingsView.as_view()),
    path("profile/", ProfileView.as_view()),
    path("blocks/", BlockListView.as_view()),
    path("blocks/<int:user_id>/", BlockDetailView.as_view()),
    path("password/", ChangePasswordView.as_view()),
    path("account/", DeleteAccountView.as_view()),
]