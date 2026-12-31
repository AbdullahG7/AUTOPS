"""
storage_service.py
------------------
Photos and annotated images in Supabase Storage (private buckets).
Every function raises on a failed request.
"""

import os
import uuid
from pathlib import Path

import httpx
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL        = os.environ["SUPABASE_URL"]
SUPABASE_SECRET_KEY = os.environ["SUPABASE_SECRET_KEY"]

PHOTOS    = "photos"
ANNOTATED = "annotated"

SIGNED_URL_SECONDS = 3600

_client = httpx.Client(
    base_url = f"{SUPABASE_URL}/storage/v1",
    headers  = {"apikey": SUPABASE_SECRET_KEY},
    timeout  = 60,
)


def upload(bucket: str, session_id: int, data: bytes, extension: str, content_type: str) -> str:
    """Store a new file and return its path. The name is random, so files never overwrite each other."""
    path = f"{session_id}/{uuid.uuid4()}{extension}"
    _client.post(f"/object/{bucket}/{path}", content=data, headers={"Content-Type": content_type}).raise_for_status()
    return path


def download(bucket: str, path: str) -> bytes:
    return _client.get(f"/object/authenticated/{bucket}/{path}").raise_for_status().content


def signed_urls(bucket: str, paths: list[str]) -> dict[str, str]:
    """Short-lived URLs for many files in one request: path -> URL."""
    if not paths:
        return {}
    response = _client.post(f"/object/sign/{bucket}", json={"expiresIn": SIGNED_URL_SECONDS, "paths": paths})
    urls = {}
    for item in response.raise_for_status().json():
        if item["error"]:
            raise FileNotFoundError(f"{bucket}/{item['path']}: {item['error']}")
        urls[item["path"]] = f"{SUPABASE_URL}/storage/v1{item['signedURL']}"
    return urls


def delete(bucket: str, paths: list[str]) -> None:
    if paths:
        _client.request("DELETE", f"/object/{bucket}", json={"prefixes": paths}).raise_for_status()


# ── Images ─────────────────────────────────────────────────────────────────
IMAGE_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}


def upload_photo(session_id: int, filename: str, data: bytes) -> str:
    extension = Path(filename).suffix.lower()
    return upload(PHOTOS, session_id, data, extension, IMAGE_TYPES[extension])


def upload_jpeg(bucket: str, session_id: int, data: bytes) -> str:
    return upload(bucket, session_id, data, ".jpg", "image/jpeg")
