"""
routes_lab.py
-------------
Test sets and evaluation runs. Admin only.

GET  /api/lab/test-sets   — all test sets
POST /api/lab/test-sets   — register a labelled folder on this computer
GET  /api/lab/options     — downloaded models and default settings
GET  /api/lab/runs        — all runs, newest first
POST /api/lab/runs        — start a run (they execute one at a time)
GET  /api/lab/runs/{id}   — one run with its metrics
GET  /api/lab/runs/{id}/errors             — the errors of a run as picture tiles, page by page
GET  /api/lab/runs/{id}/photos/{image_id}  — one full photo with all labels and boxes
GET  /api/lab/compare     — 2 to 4 runs at the same number of false positives
"""

from pathlib import Path
from typing import List, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session as DBSession, joinedload

from app.database import get_db
from app.models.lab import EvalRun, TestSet
from app.schemas.lab import (
    ComparedRun, ErrorPage, ErrorPhoto, LabOptions, RunRequest, RunResponse, RunSummary, TestSetRequest, TestSetResponse,
)
from app.services import error_service, eval_service, metrics_service, test_set_service
from app.services.auth_service import require_admin
from app.services.yolo_service import (
    CASCADE_BANDS, CASCADE_MODEL_VERSION, CLASS_CONF_THRESHOLDS, CLASS_NAMES, is_downloaded, list_model_versions,
)

router = APIRouter(prefix="/api/lab", tags=["Lab"], dependencies=[Depends(require_admin)])


# ── Test sets ──────────────────────────────────────────────────────────────

@router.get("/test-sets", response_model=List[TestSetResponse])
def list_test_sets(db: DBSession = Depends(get_db)):
    return db.query(TestSet).order_by(TestSet.id).all()


@router.post("/test-sets", response_model=TestSetResponse, status_code=status.HTTP_201_CREATED)
def register_test_set(body: TestSetRequest, db: DBSession = Depends(get_db)):
    if db.query(TestSet.id).filter(TestSet.name == body.name).first():
        raise HTTPException(status_code=409, detail=f"There is already a test set named '{body.name}'")
    try:
        return test_set_service.register_test_set(db, **body.model_dump())
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


# ── Runs ───────────────────────────────────────────────────────────────────

def _summary(run: EvalRun) -> dict:
    ap = run.metrics["coco_ap"] if run.metrics else None
    return {
        **{k: getattr(run, k) for k in ("id", "test_set_id", "model_version", "status", "error", "settings", "created_at", "finished_at")},
        "box_ap":   ap["bbox"]["AP"] if ap else None,
        "mask_ap":  ap["segm"]["AP"] if ap else None,
        "progress": eval_service.progress(run.id),
    }


@router.get("/options", response_model=LabOptions)
def get_options():
    return {
        "versions":         [v["version"] for v in list_model_versions() if v["downloaded"]],
        "iou":              eval_service.IOU,
        "class_thresholds": CLASS_CONF_THRESHOLDS,
        "cascade_version":  CASCADE_MODEL_VERSION,
        "cascade_bands":    CASCADE_BANDS,
    }


@router.get("/runs", response_model=List[RunSummary])
def list_runs(db: DBSession = Depends(get_db)):
    return [_summary(run) for run in db.query(EvalRun).order_by(EvalRun.id.desc())]


@router.post("/runs", response_model=RunSummary, status_code=status.HTTP_201_CREATED)
def start_run(body: RunRequest, db: DBSession = Depends(get_db)):
    test_set = db.get(TestSet, body.test_set_id)
    if test_set is None:
        raise HTTPException(status_code=404, detail="Test set not found")
    if not is_downloaded(body.model_version):
        raise HTTPException(status_code=409, detail=f"Download {body.model_version} in the Admin Dashboard first")
    settings = body.model_dump(include={"imgsz", "iou", "class_thresholds", "cascade_bands"})
    return _summary(eval_service.start_run(db, test_set, body.model_version, settings))


@router.get("/runs/{run_id}", response_model=RunResponse)
def get_run(run_id: int, db: DBSession = Depends(get_db)):
    run = db.get(EvalRun, run_id, options=[joinedload(EvalRun.test_set)])
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    return {
        **_summary(run),
        **{k: getattr(run, k) for k in (
            "test_set", "metrics", "weights_sha256", "specialists_sha256", "ultralytics_version", "git_commit",
            "test_set_sha256", "predictions_path", "predictions_sha256", "started_at",
        )},
    }


# ── Errors ─────────────────────────────────────────────────────────────────

def _finished_run(run_id: int, db: DBSession = Depends(get_db)) -> EvalRun:
    run = db.get(EvalRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    if run.status != "done":
        raise HTTPException(status_code=409, detail="Only a finished run has errors to show")
    return run


def _photo_folder(run: EvalRun) -> Path:
    return test_set_service.test_set_dir(run.test_set_id) / "images" / "test"


@router.get("/runs/{run_id}/errors", response_model=ErrorPage)
def get_errors(
    kind:       Literal["fp", "fn", "confusion"],
    class_name: Literal[("all", *CLASS_NAMES)]         = "all",
    reason:     str                                    = "all",
    size:       Literal[("all", *error_service.SIZES)] = "all",
    min_conf:   float                                  = Query(0, ge=0, le=1),
    max_conf:   float                                  = Query(1, ge=0, le=1),
    page:       int                                    = Query(1, ge=1),
    run:        EvalRun                                = Depends(_finished_run),
):
    found    = eval_service.run_errors(run.id)
    selected = error_service.select(found["errors"], kind, class_name, reason, size, min_conf, max_conf)
    start    = (page - 1) * error_service.PAGE_SIZE
    shown    = selected["errors"][start:start + error_service.PAGE_SIZE]
    return {
        "counts":    selected["counts"],
        "reasons":   selected["reasons"],
        "total":     len(selected["errors"]),
        "page_size": error_service.PAGE_SIZE,
        "tiles":     error_service.tiles(shown, found["photos"], _photo_folder(run)),
    }


@router.get("/runs/{run_id}/photos/{image_id}", response_model=ErrorPhoto)
def get_photo(image_id: int, run: EvalRun = Depends(_finished_run)):
    photos = eval_service.run_errors(run.id)["photos"]
    if image_id not in photos:
        raise HTTPException(status_code=404, detail="Photo not found")
    return error_service.full_photo(photos[image_id], _photo_folder(run))


# ── Comparison ─────────────────────────────────────────────────────────────

@router.get("/compare", response_model=List[ComparedRun])
def compare_runs(
    run_ids:    List[int] = Query(..., min_length=2, max_length=4),
    class_name: Literal[("all", *CLASS_NAMES)] = Query("all"),
    max_fp:     int       = Query(..., ge=0, le=metrics_service.MAX_FP),
    db:         DBSession = Depends(get_db),
):
    found = {run.id: run for run in db.query(EvalRun).filter(EvalRun.id.in_(run_ids))}
    if len(found) != len(run_ids):
        raise HTTPException(status_code=404, detail="Run not found")
    runs = [found[i] for i in run_ids]
    if any(run.status != "done" for run in runs):
        raise HTTPException(status_code=409, detail="Only finished runs can be compared")
    if len({run.test_set_id for run in runs}) > 1:
        raise HTTPException(status_code=400, detail="Only runs on the same test set can be compared")
    matched = [eval_service.matched_boxes(r.id, r.test_set_id, r.predictions_path, r.predictions_sha256) for r in runs]
    rows    = metrics_service.compare(matched, class_name, max_fp)
    return [{"run_id": run.id, **row} for run, row in zip(runs, rows)]
