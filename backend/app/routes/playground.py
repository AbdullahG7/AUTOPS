"""
routes_playground.py
--------------------
  POST /api/playground   — run every playground model on one photo (admin only)

Nothing is saved: no session, no photo in Storage.
"""

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session as DBSession

from app.database import get_db
from app.models.lab import ModelSettings
from app.routes.detection import read_photo
from app.schemas.playground import PlaygroundResponse
from app.services import app_settings_service
from app.services.auth_service import require_admin
from app.services.yolo_service import PLAYGROUND_VERSIONS, is_downloaded, run_playground

router = APIRouter(prefix="/api/playground", tags=["Playground"])


@router.post("", response_model=PlaygroundResponse)
def playground(file: UploadFile = File(..., media_type="image/*"), db: DBSession = Depends(get_db), _=Depends(require_admin)):
    missing = [v for v in PLAYGROUND_VERSIONS if not is_downloaded(v)]
    if missing:
        raise HTTPException(status_code=409, detail=f"Download these models in the Admin Dashboard first: {', '.join(missing)}")
    unset = [v for v in PLAYGROUND_VERSIONS if db.get(ModelSettings, v) is None]
    if unset:
        raise HTTPException(status_code=409, detail=f"These models have no app settings yet. Press Use in app on a lab run of each: {', '.join(unset)}")
    settings = {v: app_settings_service.for_model(db, v) for v in PLAYGROUND_VERSIONS}
    try:
        return run_playground(read_photo(file), file.filename, settings)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
