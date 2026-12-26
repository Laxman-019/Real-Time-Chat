import os

MAX_AVATAR_BYTES = 2 * 1024 * 1024   


def _jpeg(h):
    return h.startswith(b"\xff\xd8\xff")


def _png(h):
    return h.startswith(b"\x89PNG\r\n\x1a\n")


def _webp(h):
    return h[:4] == b"RIFF" and h[8:12] == b"WEBP"


ALLOWED = {".jpg": _jpeg, ".jpeg": _jpeg, ".png": _png, ".webp": _webp}


def validate_avatar(f):
    """Returns an error message, or None when the photo is fine."""
    if f.size == 0:
        return "The file is empty."
    if f.size > MAX_AVATAR_BYTES:
        return f"Photo is too large (max {MAX_AVATAR_BYTES // (1024 * 1024)} MB)."

    check = ALLOWED.get(os.path.splitext(f.name)[1].lower())
    if check is None:
        return "Only JPG, PNG and WebP photos are allowed."

    head = f.read(16)
    f.seek(0)
    if not check(head):
        return "File content does not match its extension."
    return None