from django.urls import path
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .views import MeView, ProfileView, RegisterView, SettingsView, UserListView

urlpatterns = [
    path("register/", RegisterView.as_view()),
    path("login/", TokenObtainPairView.as_view()),
    path("token/refresh/", TokenRefreshView.as_view()),
    path("me/", MeView.as_view()),
    path("users/", UserListView.as_view()),
    path("settings/", SettingsView.as_view()),
    path("profile/", ProfileView.as_view()),
]