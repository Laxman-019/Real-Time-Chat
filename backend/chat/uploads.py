import os

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
ALLOWED_LABEL = "JPG, PNG, GIF, WebP images and PDF files"


def _jpeg(h):
    return h.startswith(b"\xff\xd8\xff")


def _png(h):
    return h.startswith(b"\x89PNG\r\n\x1a\n")


def _gif(h):
    return h[:6] in (b"GIF87a", b"GIF89a")


def _webp(h):
    return h[:4] == b"RIFF" and h[8:12] == b"WEBP"


def _pdf(h):
    return h.startswith(b"%PDF-")



ALLOWED = {
    ".jpg": ("image/jpeg", _jpeg),
    ".jpeg": ("image/jpeg", _jpeg),
    ".png": ("image/png", _png),
    ".gif": ("image/gif", _gif),
    ".webp": ("image/webp", _webp),
    ".pdf": ("application/pdf", _pdf),
}


def validate_attachment(f):
    """Returns (content_type, error). The content type is decided here, never by the client."""
    if f.size == 0:
        return None, "The file is empty."
    if f.size > MAX_UPLOAD_BYTES:
        return None, f"File is too large (max {MAX_UPLOAD_BYTES // (1024 * 1024)} MB)."

    rule = ALLOWED.get(os.path.splitext(f.name)[1].lower())
    if rule is None:
        return None, f"Only {ALLOWED_LABEL} are allowed."

    content_type, matches = rule
    head = f.read(16)
    f.seek(0)
    if not matches(head):
        return None, "File content does not match its extension."
    return content_type, None