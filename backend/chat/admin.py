from django.contrib import admin
from .models import Room, Message, RoomRead, Reaction



@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    list_display = ("id", "name", "is_group", "created_at")
    filter_horizontal = ("members",)


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ("id", "room", "sender", "short_text", "timestamp", "deleted_at")
    list_filter = ("room",)

    def short_text(self, obj):
        return obj.text[:40]
    
    

@admin.register(RoomRead)
class RoomReadAdmin(admin.ModelAdmin):
    list_display = ("user", "room", "last_read_id", "updated_at")
    
@admin.register(Reaction)
class ReactionAdmin(admin.ModelAdmin):
    list_display = ("message", "user", "emoji", "created_at")