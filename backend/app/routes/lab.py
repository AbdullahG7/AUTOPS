"""
routes_lab.py
-------------
Test sets and evaluation runs. Admin only.

GET  /api/lab/test-sets   — all test sets
POST /api/lab/test-sets   — register a labelled folder on this computer
GET  /api/lab/browse      — one folder under BROWSE_ROOT, to pick the photo folder and the labels file
PATCH  /api/lab/test-sets/{id} — rename a test set, or change its split while it has no runs
DELETE /api/lab/test-sets/{id} — delete a test set without runs (the original photos stay)
GET  /api/lab/options     — downloaded models and default settings
GET  /api/lab/runs        — all runs, newest first
POST /api/lab/runs        — start a run (they execute one at a time): tune on a val set, test on a test set, or split one
GET  /api/lab/runs/{id}   — one run with its metrics
DELETE /api/lab/runs/{id} — delete a finished or failed run that nothing else uses
GET  /api/lab/runs/{id}/overlap            — TP/FP/FN by the overlap rule, next to the COCO matching
GET  /api/lab/runs/{id}/errors             — the errors of a run as picture tiles, page by page
GET  /api/lab/runs/{id}/photos/{image_id}  — one full photo with all labels and boxes
GET  /api/lab/compare     — 2 to 4 runs at the same number of false positives
GET  /api/lab/models      — all model versions
GET  /api/lab/models/{name}        — one model: training, lab runs and notes
PUT  /api/lab/models/{name}/notes  — save the notes
"""

import json
import random
from pathlib import Path
from typing import List, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session as DBSession, joinedload

from app.database import get_db
from app.models.lab import EvalRun, ModelNotes, ModelSettings, TestSet, TestSetImage
from app.schemas.lab import (
    AppSettings, ComparedRun, ErrorPage, ErrorPhoto, FolderListing, LabOptions, OverlapCounts, ModelDetails, ModelVersion, NotesRequest, NotesResponse,
    RunRequest, RunResponse, RunSummary, TestSetRequest, TestSetResponse, TestSetUpdate,
)
from app.services import app_settings_service, error_service, eval_service, metrics_service, model_service, test_set_service
from app.services.auth_service import require_admin
from app.services.yolo_service import CLASS_NAMES, is_downloaded, list_model_versions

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


@router.get("/browse", response_model=FolderListing)
def browse(path: str | None = None):
    try:
        return test_set_service.browse(path)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


def _test_set(test_set_id: int, db: DBSession) -> TestSet:
    test_set = db.get(TestSet, test_set_id)
    if test_set is None:
        raise HTTPException(status_code=404, detail="Test set not found")
    return test_set


def _run_names(ids) -> str:
    return ", ".join(f"#{i}" for i in sorted(ids))


@router.patch("/test-sets/{test_set_id}", response_model=TestSetResponse)
def update_test_set(test_set_id: int, body: TestSetUpdate, db: DBSession = Depends(get_db)):
    test_set = _test_set(test_set_id, db)
    if body.name is not None and body.name != test_set.name:
        if db.query(TestSet.id).filter(TestSet.name == body.name).first():
            raise HTTPException(status_code=409, detail=f"There is already a test set named '{body.name}'")
        test_set.name = body.name
    if body.split is not None and body.split != test_set.split:
        runs = [i for (i,) in db.query(EvalRun.id).filter(EvalRun.test_set_id == test_set_id)]
        if runs:
            # Its runs were computed for the old split (val runs tune thresholds, test runs must not).
            raise HTTPException(status_code=409, detail=f"Runs {_run_names(runs)} use this test set, so its split can't change")
        test_set.split = body.split
    db.commit()
    return test_set


@router.delete("/test-sets/{test_set_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_test_set(test_set_id: int, db: DBSession = Depends(get_db)):
    test_set = _test_set(test_set_id, db)
    runs = [i for (i,) in db.query(EvalRun.id).filter(EvalRun.test_set_id == test_set_id)]
    if runs:
        raise HTTPException(status_code=409, detail=f"Delete its runs first: {_run_names(runs)}")
    db.delete(test_set)   # its image rows go with it
    db.commit()
    test_set_service.delete_files(test_set_id)


# ── Runs ───────────────────────────────────────────────────────────────────

def _summary(run: EvalRun) -> dict:
    ap = run.metrics["coco_ap"] if run.metrics else None
    return {
        **{k: getattr(run, k) for k in ("id", "test_set_id", "model_version", "status", "error", "settings", "created_at", "finished_at")},
        "kind":     eval_service.kind(run),
        "box_ap":   ap["bbox"]["AP"] if ap else None,
        "mask_ap":  ap["segm"]["AP"] if ap and ap["segm"] else None,   # a box-only test set has no mask AP
        "progress": eval_service.progress(run.id),
    }


@router.get("/options", response_model=LabOptions)
def get_options():
    return {
        "versions":         [v["version"] for v in list_model_versions() if v["downloaded"]],
        "iou":              eval_service.IOU,
        "max_det":          metrics_service.MAX_DET,
        "match_iou":        metrics_service.MATCH_IOU,
        "specialist_keep_p": eval_service.KEEP_P,
    }


@router.get("/runs", response_model=List[RunSummary])
def list_runs(db: DBSession = Depends(get_db)):
    return [_summary(run) for run in db.query(EvalRun).options(joinedload(EvalRun.test_set)).order_by(EvalRun.id.desc())]


# Settings of the model and the matching. A test run that uses a tune run's thresholds must use the same ones.
DETECTION_SETTINGS = {"imgsz", "iou", "max_det", "augment", "half", "match_iou", "specialist_keep_p"}


@router.post("/runs", response_model=RunSummary, status_code=status.HTTP_201_CREATED)
def start_run(body: RunRequest, db: DBSession = Depends(get_db)):
    test_set = db.get(TestSet, body.test_set_id)
    if test_set is None:
        raise HTTPException(status_code=404, detail="Test set not found")
    if not is_downloaded(body.model_version):
        raise HTTPException(status_code=409, detail=f"Download {body.model_version} in the Admin Dashboard first")
    detection = body.model_dump(include=DETECTION_SETTINGS)
    source    = None
    if body.split is not None:
        if body.class_thresholds is not None or body.cascade_bands is not None or body.settings_from_run_id is not None:
            raise HTTPException(status_code=400, detail="A split run tunes on one part and tests on the other, so it takes no thresholds")
        if body.use_cascade and not body.tune_bands:
            raise HTTPException(status_code=400, detail="Tune the cascade bands to test with them")
        settings = {**detection, "tune_bands": body.tune_bands, "class_thresholds": None, "cascade_bands": None,
                    "split": _draw_split(test_set, body.split.tune_share, body.split.seed, body.use_cascade)}
    elif test_set.split == "val":
        if body.class_thresholds is not None or body.cascade_bands is not None or body.settings_from_run_id is not None:
            raise HTTPException(status_code=400, detail="A tune run finds the thresholds and bands on its val set, so it takes none")
        settings = {**detection, "tune_bands": body.tune_bands, "class_thresholds": None, "cascade_bands": None, "split": None}
    elif body.tune_bands:
        raise HTTPException(status_code=400, detail="Bands are tuned on a val set only, never on a test set")
    elif body.settings_from_run_id is not None:
        if body.class_thresholds is not None or body.cascade_bands is not None:
            raise HTTPException(status_code=400, detail="Give typed thresholds or the settings of a tune run, not both")
        source = _tune_run_for(db, body, test_set)
        tuned  = source.metrics["tuned"]
        if body.use_cascade and tuned["cascade_bands"] is None:
            raise HTTPException(status_code=400, detail=f"Tune run #{source.id} did not tune cascade bands")
        settings = {
            **detection, "tune_bands": False, "class_thresholds": tuned["class_thresholds"],
            "cascade_bands": tuned["cascade_bands"] if body.use_cascade else None, "split": None,
        }
    else:
        if body.class_thresholds is None:
            raise HTTPException(status_code=400, detail="Type the class thresholds, or use the settings of a tune run")
        settings = {**detection, "tune_bands": False, "class_thresholds": body.class_thresholds, "cascade_bands": body.cascade_bands, "split": None}
    return _summary(eval_service.start_run(db, test_set, body.model_version, settings, source.id if source else None))


def _draw_split(test_set: TestSet, tune_share: float, seed: int, test_with_bands: bool) -> dict:
    """The photos a split run tunes on, drawn before anything is tuned and saved in the run. The rest is its test part."""
    files = sorted(image.file_name for image in test_set.images)
    count = round(tune_share * len(files))
    if not 0 < count < len(files):
        raise HTTPException(status_code=400, detail="Both parts of the split need photos")
    return {"tune_share": tune_share, "seed": seed, "test_with_bands": test_with_bands,
            "tune_files": sorted(random.Random(seed).sample(files, count))}


def _tune_run_for(db: DBSession, body, test_set: TestSet) -> EvalRun:
    """The tune run whose settings a test run uses, after the checks that keep the test honest."""
    source = db.get(EvalRun, body.settings_from_run_id, options=[joinedload(EvalRun.test_set)])
    if source is None:
        raise HTTPException(status_code=404, detail="Run not found")
    if eval_service.kind(source) not in ("tune", "split") or source.status != "done":
        raise HTTPException(status_code=400, detail=f"Run #{source.id} is not a finished tune or split run")
    if source.model_version != body.model_version:
        raise HTTPException(status_code=400, detail=f"Tune run #{source.id} tuned {source.model_version}; its thresholds hold only for that model")
    changed = sorted(k for k in DETECTION_SETTINGS if body.model_dump()[k] != source.settings[k])
    if changed:
        raise HTTPException(status_code=400, detail=f"Tune run #{source.id} was tuned with other settings ({', '.join(changed)}). Use the same ones")
    tuned = db.query(TestSetImage.sha256).filter(TestSetImage.test_set_id == source.test_set_id)
    if source.settings["split"] is not None:   # a split run tuned on its tune part only
        tuned = tuned.filter(TestSetImage.file_name.in_(source.settings["split"]["tune_files"]))
    tuned_photos = {sha for (sha,) in tuned}
    test_photos  = {sha for (sha,) in db.query(TestSetImage.sha256).filter(TestSetImage.test_set_id == test_set.id)}
    shared = tuned_photos & test_photos
    if shared:
        raise HTTPException(status_code=409, detail=(
            f"{len(shared)} photos of this dataset were used to tune run #{source.id}. "
            "Tuned settings can only be tested on photos they never saw"))
    return source


@router.get("/runs/{run_id}", response_model=RunResponse)
def get_run(run_id: int, db: DBSession = Depends(get_db)):
    run = db.get(EvalRun, run_id, options=[joinedload(EvalRun.test_set)])
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    return {
        **_summary(run),
        **{k: getattr(run, k) for k in (
            "test_set", "metrics", "weights_sha256", "specialists_sha256", "ultralytics_version", "git_commit",
            "test_set_sha256", "settings_from_run_id", "predictions_path", "predictions_sha256", "started_at",
        )},
    }


@router.delete("/runs/{run_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_run(run_id: int, db: DBSession = Depends(get_db)):
    run = db.get(EvalRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    if run.status in ("queued", "running"):
        raise HTTPException(status_code=409, detail="A run can't be deleted while it is queued or running")
    in_app = [v for (v,) in db.query(ModelSettings.model_version).filter(ModelSettings.source_run_id == run_id)]
    if in_app:
        raise HTTPException(status_code=409, detail=f"The app uses the settings of this run for {', '.join(in_app)}. Change those first")
    users = [i for (i,) in db.query(EvalRun.id).filter(EvalRun.settings_from_run_id == run_id)]
    if users:
        raise HTTPException(status_code=409, detail=f"Runs {_run_names(users)} use the settings of this run. Delete them first")
    db.delete(run)
    db.commit()
    eval_service.delete_files(run_id)


# ── Errors ─────────────────────────────────────────────────────────────────

# ── Settings the app uses ──────────────────────────────────────────────────

@router.get("/app-settings", response_model=List[AppSettings])
def list_app_settings(db: DBSession = Depends(get_db)):
    return db.query(ModelSettings).order_by(ModelSettings.model_version).all()


@router.put("/app-settings/from-run/{run_id}", response_model=AppSettings)
def use_in_app(run_id: int, db: DBSession = Depends(get_db)):
    """The app (and the playground) run this run's model with this run's settings from now on."""
    run = db.get(EvalRun, run_id)
    if run is None:
        raise HTTPException(status_code=404, detail="Run not found")
    try:
        return app_settings_service.use_run(db, run)
    except ValueError as e:
        raise HTTPException(status_code=409, detail=str(e))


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
    rule:       Literal[error_service.RULES]           = "match",   # COCO matching, or the overlap rule
    share:      float                                  = Query(0.5, gt=0, lt=1),
    class_name: Literal[("all", *CLASS_NAMES)]         = "all",
    reason:     str                                    = "all",
    size:       Literal[("all", *error_service.SIZES)] = "all",
    min_conf:   float                                  = Query(0, ge=0, le=1),
    max_conf:   float                                  = Query(1, ge=0, le=1),
    page:       int                                    = Query(1, ge=1),
    run:        EvalRun                                = Depends(_finished_run),
):
    found    = eval_service.run_errors(run.id, rule, round(share, 2))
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


@router.get("/runs/{run_id}/overlap", response_model=OverlapCounts)
def get_overlap(share: float = Query(0.5, gt=0, lt=1), run: EvalRun = Depends(_finished_run)):
    """share is how much of a box or label must overlap. A page setting: it changes no stored number."""
    return eval_service.run_overlap(run.id, round(share, 2))


@router.get("/runs/{run_id}/photos/{image_id}", response_model=ErrorPhoto)
def get_photo(
    image_id: int,
    rule:     Literal[error_service.RULES] = "match",
    share:    float                        = Query(0.5, gt=0, lt=1),
    run:      EvalRun                      = Depends(_finished_run),
):
    photos = eval_service.run_errors(run.id, rule, round(share, 2))["photos"]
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
    if any(eval_service.kind(run) == "tune" for run in runs):
        raise HTTPException(status_code=400, detail="Tune runs are not compared: their numbers come from the photos they were tuned on")
    if len({json.dumps(run.settings["split"] and run.settings["split"]["tune_files"]) for run in runs}) > 1:
        raise HTTPException(status_code=400, detail="Only runs measured on the same photos can be compared (the same split, or none)")
    if len({run.test_set_id for run in runs}) > 1:
        raise HTTPException(status_code=400, detail="Only runs on the same test set can be compared")
    if len({run.settings["match_iou"] for run in runs}) > 1:
        raise HTTPException(status_code=400, detail="Only runs with the same match IoU can be compared: it decides what counts as found")
    matched = [eval_service.matched_boxes(r.id) for r in runs]
    rows    = metrics_service.compare(matched, class_name, max_fp)
    return [{"run_id": run.id, **row} for run, row in zip(runs, rows)]


# ── Models ─────────────────────────────────────────────────────────────────

def _downloaded_version(name: str) -> str:
    """V3.0.8.4.226 -> V3.0.8.4.226/best.pt, only for a model on this computer."""
    version = f"{name}/best.pt"
    if not is_downloaded(version):
        if version not in [v["version"] for v in list_model_versions()]:
            raise HTTPException(status_code=404, detail="Model not found")
        raise HTTPException(status_code=409, detail=f"Download {version} in the Admin Dashboard first")
    return version


@router.get("/models", response_model=List[ModelVersion])
def list_models():
    return list_model_versions()


@router.get("/models/{name}", response_model=ModelDetails)
def get_model(version: str = Depends(_downloaded_version), db: DBSession = Depends(get_db)):
    runs  = db.query(EvalRun).options(joinedload(EvalRun.test_set)).filter(EvalRun.model_version == version).order_by(EvalRun.id.desc())
    notes = db.get(ModelNotes, version)
    return {
        **model_service.read_model(version),
        "runs":  [{**_summary(run), "test_set": run.test_set, "weights_sha256": run.weights_sha256} for run in runs],
        "notes": {"notes": notes.notes if notes else "", "updated_at": notes.updated_at if notes else None},
    }


@router.put("/models/{name}/notes", response_model=NotesResponse)
def save_notes(body: NotesRequest, version: str = Depends(_downloaded_version), db: DBSession = Depends(get_db)):
    notes = db.merge(ModelNotes(model_version=version, notes=body.notes))
    db.commit()
    return {"notes": notes.notes, "updated_at": notes.updated_at}
