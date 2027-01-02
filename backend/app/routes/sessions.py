import base64
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, case
from sqlalchemy.orm import Session as DBSession

from app.database import get_db
from app.models.detection import Detection, Session
from app.models.profile import Profile
from app.services import storage_service as storage
from app.services.auth_service import get_current_user
from app.routes.detection import active_settings
from app.services.yolo_service import run_inference
from app.schemas.detection import (
    SessionResponse, SessionListResponse,
    RenameRequest, DeleteImagesRequest,
)

router = APIRouter(prefix="/api/sessions", tags=["Sessions"])


# ── Dependencies ───────────────────────────────────────────────────────────
def get_own_session(
    session_id:   int,
    db:           DBSession = Depends(get_db),
    current_user: Profile   = Depends(get_current_user),
) -> Session:
    """The session in the URL. Users reach only their own sessions, admins reach all."""
    session = db.query(Session).filter(Session.id == session_id).first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if not current_user.is_admin and session.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    return session


def get_own_detection(
    detection_id: int,
    session:      Session   = Depends(get_own_session),
    db:           DBSession = Depends(get_db),
) -> Detection:
    detection = db.query(Detection).filter(
        Detection.id         == detection_id,
        Detection.session_id == session.id,
    ).first()
    if not detection:
        raise HTTPException(status_code=404, detail="Detection not found")
    return detection


# ── Helpers ────────────────────────────────────────────────────────────────
def update_session_total(db: DBSession, session: Session) -> None:
    db.flush()   # the sum must see the changed rows
    session.total_instances = db.query(func.coalesce(func.sum(Detection.total_instances), 0))\
                                .filter(Detection.session_id == session.id).scalar()


def delete_files(detections: List[tuple]) -> None:
    """Delete the stored files of (photo_path, annotated_path) pairs."""
    storage.delete(storage.PHOTOS,    [photo for photo, _ in detections])
    storage.delete(storage.ANNOTATED, [annotated for _, annotated in detections if annotated])


def session_summary(session: Session, image_count: int) -> SessionListResponse:
    return SessionListResponse(
        id=session.id, name=session.name, model_version=session.model_version,
        total_instances=session.total_instances, overall_severity=session.overall_severity,
        created_at=session.created_at, updated_at=session.updated_at, image_count=image_count,
    )


# ── GET /api/sessions/ ─────────────────────────────────────────────────────
@router.get("/", response_model=List[SessionListResponse])
def list_sessions(
    skip:     int           = Query(0,  ge=0),
    limit:    int           = Query(20, ge=1, le=100),
    search:   Optional[str] = Query(None),
    severity: Optional[str] = Query(None),
    sort:     Optional[str] = Query("date_desc"),
    db:       DBSession     = Depends(get_db),
    current_user: Profile   = Depends(get_current_user),
):
    query = db.query(Session, func.count(Detection.id)).outerjoin(Detection).group_by(Session.id)

    # Admins see all sessions, regular users see only their own
    if not current_user.is_admin:
        query = query.filter(Session.user_id == current_user.id)
    if search:
        query = query.filter(Session.name.ilike(f"%{search}%"))
    if severity:
        query = query.filter(Session.overall_severity == severity)

    severity_case = case(
        (Session.overall_severity == "Severe",   3),
        (Session.overall_severity == "Moderate", 2),
        (Session.overall_severity == "Minor",    1),
        else_=0,
    )

    SORT_MAP = {
        "date_desc":      Session.created_at.desc(),
        "date_asc":       Session.created_at.asc(),
        "name_asc":       Session.name.asc(),
        "name_desc":      Session.name.desc(),
        "instances_desc": Session.total_instances.desc(),
        "instances_asc":  Session.total_instances.asc(),
        "severity_desc":  severity_case.desc(),
        "severity_asc":   severity_case.asc(),
    }

    query = query.order_by(SORT_MAP.get(sort, Session.created_at.desc()))
    return [session_summary(s, image_count) for s, image_count in query.offset(skip).limit(limit)]


# ── GET /api/sessions/{id} ─────────────────────────────────────────────────
@router.get("/{session_id}", response_model=SessionResponse)
def get_session(session: Session = Depends(get_own_session)):
    """One session with its detections. Images come as short-lived signed URLs."""
    detections = session.detections
    photos     = storage.signed_urls(storage.PHOTOS,    [d.photo_path for d in detections])
    annotated  = storage.signed_urls(storage.ANNOTATED, [d.annotated_path for d in detections if d.annotated_path])

    for d in detections:
        d.photo_url     = photos[d.photo_path]
        d.annotated_url = annotated[d.annotated_path] if d.annotated_path else None
    return session


# ── PATCH /api/sessions/{id}/rename ───────────────────────────────────────
@router.patch("/{session_id}/rename", response_model=SessionListResponse)
def rename_session(body: RenameRequest, session: Session = Depends(get_own_session), db: DBSession = Depends(get_db)):
    name = body.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Session name cannot be empty")

    session.name = name
    db.commit()

    image_count = db.query(func.count(Detection.id)).filter(Detection.session_id == session.id).scalar()
    return session_summary(session, image_count)


# ── DELETE /api/sessions/{id} ─────────────────────────────────────────────
@router.delete("/{session_id}")
def delete_session(session: Session = Depends(get_own_session), db: DBSession = Depends(get_db)):
    session_id = session.id
    files      = [(d.photo_path, d.annotated_path) for d in session.detections]

    db.delete(session)
    db.commit()
    delete_files(files)
    return {"message": f"Session {session_id} deleted successfully"}


# ── DELETE /api/sessions/{id}/images ─────────────────────────────────────
@router.delete("/{session_id}/images")
def delete_session_images(
    body:    DeleteImagesRequest,
    session: Session   = Depends(get_own_session),
    db:      DBSession = Depends(get_db),
):
    if not body.detection_ids:
        raise HTTPException(status_code=400, detail="No detection IDs provided")

    selected = [d for d in session.detections if d.id in body.detection_ids]
    if not selected:
        raise HTTPException(status_code=404, detail="No matching detections found")

    files     = [(d.photo_path, d.annotated_path) for d in selected]
    remaining = len(session.detections) - len(selected)

    if remaining == 0:
        db.delete(session)
        db.commit()
        delete_files(files)
        return {"message": "All images deleted — session removed", "session_deleted": True}

    for d in selected:
        db.delete(d)
    update_session_total(db, session)
    db.commit()
    delete_files(files)

    return {
        "message":          f"{len(selected)} image(s) deleted",
        "session_deleted":  False,
        "remaining_images": remaining,
    }


# ── PATCH /api/sessions/{id}/images/{det_id} ─────────────────────────────
@router.patch("/{session_id}/images/{detection_id}")
def update_detection_image(
    body:      dict,
    detection: Detection = Depends(get_own_detection),
    db:        DBSession = Depends(get_db),
):
    """Replace the photo with an edited version (base64 JPEG)."""
    image_data = body.get("image_data")
    if not image_data:
        raise HTTPException(status_code=400, detail="image_data is required")

    old_path = detection.photo_path
    detection.photo_path = storage.upload_jpeg(storage.PHOTOS, detection.session_id, base64.b64decode(image_data))
    db.commit()
    storage.delete(storage.PHOTOS, [old_path])

    return {"message": "Image updated successfully"}


# ── POST /api/sessions/{id}/images/{det_id}/redetect ──────────────────────
@router.post("/{session_id}/images/{detection_id}/redetect")
def redetect_image(
    detection: Detection = Depends(get_own_detection),
    session:   Session   = Depends(get_own_session),
    db:        DBSession = Depends(get_db),
    settings:  dict      = Depends(active_settings),
):
    """Re-run YOLO on the stored photo."""
    result = run_inference(storage.download(storage.PHOTOS, detection.photo_path), detection.image_filename, settings)

    old_path = detection.annotated_path
    detection.annotated_path   = storage.upload_jpeg(storage.ANNOTATED, session.id, result["annotated_jpeg"])
    detection.results          = result["detections"]
    detection.total_instances  = result["total_instances"]
    detection.overall_severity = result["overall_severity"]["label"]
    detection.verified         = 1 if result["verified"] else 0
    update_session_total(db, session)
    db.commit()
    if old_path:
        storage.delete(storage.ANNOTATED, [old_path])

    return {
        "message":          "Re-detection complete",
        "total_instances":  detection.total_instances,
        "overall_severity": detection.overall_severity,
        "verified":         detection.verified,
    }


# ── POST /api/sessions/{id}/images/{det_id}/copy ──────────────────────────
@router.post("/{session_id}/images/{detection_id}/copy")
def copy_detection_image(
    body:     dict,
    original: Detection = Depends(get_own_detection),
    session:  Session   = Depends(get_own_session),
    db:       DBSession = Depends(get_db),
    settings: dict      = Depends(active_settings),
):
    """
    Save edited image as NEW detection in same session.
    Body: { "image_data": "<base64 JPEG>", "copy_name": "My copy name" }
    """
    image_data = body.get("image_data")
    copy_name  = body.get("copy_name", "").strip()

    if not image_data:
        raise HTTPException(status_code=400, detail="image_data is required")
    if not copy_name:
        raise HTTPException(status_code=400, detail="copy_name is required")

    # Ensure it has an image extension
    if not any(copy_name.lower().endswith(ext) for ext in [".jpg", ".jpeg", ".png"]):
        copy_name += ".jpg"

    image_bytes = base64.b64decode(image_data)
    result      = run_inference(image_bytes, copy_name, settings)

    new_detection = Detection(
        session_id       = session.id,
        image_filename   = copy_name,
        photo_path       = storage.upload_jpeg(storage.PHOTOS,    session.id, image_bytes),
        annotated_path   = storage.upload_jpeg(storage.ANNOTATED, session.id, result["annotated_jpeg"]),
        results          = result["detections"],
        total_instances  = result["total_instances"],
        model_version    = original.model_version,
        verified         = 1 if result["verified"] else 0,
        vehicle_type     = result["vehicle_type"],
        overall_severity = result["overall_severity"]["label"],
    )
    db.add(new_detection)
    update_session_total(db, session)
    db.commit()

    return {
        "message":          "Copy created and re-detected successfully",
        "detection_id":     new_detection.id,
        "total_instances":  new_detection.total_instances,
        "overall_severity": new_detection.overall_severity,
        "verified":         new_detection.verified,
    }
