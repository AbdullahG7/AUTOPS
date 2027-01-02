from fastapi import APIRouter, UploadFile, File, Depends, HTTPException, Query
from sqlalchemy.orm import Session as DBSession
from typing import List
from dotenv import load_dotenv
import os

from app.database import get_db
from app.models.profile import Profile
from app.services.auth_service import get_current_user
from app.models.detection import Detection, Session
from app.schemas.detection import BatchDetectionResponse
from app.services import app_settings_service
from app.services import storage_service as storage
from app.services.yolo_service import run_batch_inference, get_active_version

load_dotenv()

ALLOWED_EXTENSIONS = os.getenv("ALLOWED_EXTENSIONS", "jpg,jpeg,png").split(",")
MAX_FILE_SIZE_MB   = int(os.getenv("MAX_FILE_SIZE_MB", 10))

router = APIRouter(prefix="/api/detect", tags=["Detection"])


def read_photo(file: UploadFile) -> bytes:
    """Read an uploaded photo. Refuses a wrong file type or a file that is too big."""
    ext = file.filename.split(".")[-1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=400,
            detail=f"File type .{ext} not allowed. Allowed: {ALLOWED_EXTENSIONS}"
        )
    image_bytes = file.file.read()
    if len(image_bytes) > MAX_FILE_SIZE_MB * 1024 * 1024:
        raise HTTPException(status_code=400, detail=f"{file.filename} exceeds {MAX_FILE_SIZE_MB}MB limit")
    return image_bytes


def active_settings(db: DBSession = Depends(get_db)) -> dict:
    """The settings of the active model. Detection refuses to run without them."""
    try:
        return app_settings_service.for_model(db, get_active_version())
    except app_settings_service.NoSettings as e:
        raise HTTPException(status_code=409, detail=str(e))


@router.post("/", response_model=BatchDetectionResponse)
def detect_damage(
    files:        List[UploadFile] = File(..., media_type="image/*"),
    session_name: str              = Query(..., description="Name for this detection session"),
    db:           DBSession        = Depends(get_db),
    current_user: Profile          = Depends(get_current_user),
    settings:     dict             = Depends(active_settings),
):
    if not files:
        raise HTTPException(status_code=400, detail="No files uploaded")
    if len(files) > 10:
        raise HTTPException(status_code=400, detail="Maximum 10 images per request")
    if not session_name or not session_name.strip():
        raise HTTPException(status_code=400, detail="session_name is required")

    # ── Read + validate ────────────────────────────────────────────────────
    images_data = [{"filename": file.filename, "bytes": read_photo(file)} for file in files]

    # ── Run YOLO ───────────────────────────────────────────────────────────
    batch_result = run_batch_inference(images_data, settings)

    # ── Session severity ───────────────────────────────────────────────────
    all_severities = [
        group.get("overall_severity", {}).get("label")
        for group in batch_result["car_groups"]
        if group.get("overall_severity", {}).get("label") not in (None, "None")
    ]
    severity_rank    = {"Severe": 3, "Moderate": 2, "Minor": 1}
    session_severity = max(all_severities, key=lambda s: severity_rank.get(s, 0)) if all_severities else None

    # ── Create session ─────────────────────────────────────────────────────
    session = Session(
        user_id          = current_user.id,
        name             = session_name.strip(),
        model_version    = get_active_version(),
        total_instances  = batch_result["total_instances"],
        overall_severity = session_severity,
    )
    db.add(session)
    db.flush()  # get session.id

    # ── Save verified detections ───────────────────────────────────────────
    images = [img_result for group in batch_result["car_groups"] for img_result in group["images"]]
    for img_result in images:
        img_result["annotated_path"] = storage.upload_jpeg(storage.ANNOTATED, session.id, img_result["annotated_jpeg"])
        db.add(Detection(
            session_id       = session.id,
            image_filename   = img_result["filename"],
            photo_path       = storage.upload_photo(session.id, img_result["filename"], img_result["photo"]),
            annotated_path   = img_result["annotated_path"],
            results          = img_result["detections"],
            total_instances  = img_result["total_instances"],
            model_version    = get_active_version(),
            verified         = 1 if img_result["verified"] else 0,
            vehicle_type     = img_result.get("vehicle_type"),
            overall_severity = img_result.get("overall_severity", {}).get("label"),
        ))

    # ── Save rejected images ───────────────────────────────────────────────
    for rejected in batch_result["rejected_images"]:
        db.add(Detection(
            session_id       = session.id,
            image_filename   = rejected["filename"],
            photo_path       = storage.upload_photo(session.id, rejected["filename"], rejected["photo"]),
            annotated_path   = None,
            results          = [],
            total_instances  = 0,
            model_version    = get_active_version(),
            verified         = 0,
            vehicle_type     = None,
            overall_severity = "Rejected",
        ))

    urls = storage.signed_urls(storage.ANNOTATED, [img_result["annotated_path"] for img_result in images])
    for img_result in images:
        img_result["annotated_url"] = urls[img_result["annotated_path"]]

    batch_result["session_id"]   = session.id
    batch_result["session_name"] = session.name
    db.commit()

    return batch_result
