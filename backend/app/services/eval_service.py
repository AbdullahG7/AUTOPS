"""
eval_service.py
---------------
Evaluation runs: one model version with one group of settings on one test set.
Runs execute in the background, one at a time, because there is one GPU.
Raw predictions are saved in LAB_DIR/runs/{id}/predictions.json.gz, and all metrics come from them.
"""

import gzip
import hashlib
import json
import math
import shutil
import subprocess
import traceback
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
import ultralytics
from sqlalchemy.orm import Session as DBSession

from app.database import SessionLocal
from app.models.lab import EvalRun, TestSet
from app.services import error_service as errors
from app.services import metrics_service as metrics
from app.services import test_set_service as test_sets
from app.services import yolo_service as yolo

CONF       = 0.001   # AP needs all boxes, also the unsure ones
BATCH      = 4       # val pads the photos of a batch together, so the batch size changes AP by about 0.1
IOU        = 0.7     # NMS IoU of Ultralytics val: where the form for a new run starts
KEEP_P     = 0.5     # specialist keep p: where the form for a new run starts

_worker   = ThreadPoolExecutor(max_workers=1)
_progress = {}       # run id -> {"step", "fraction"}, only for the run that executes now


def start_run(db: DBSession, test_set: TestSet, model_version: str, settings: dict, settings_from_run_id: int | None) -> EvalRun:
    run = EvalRun(
        test_set_id          = test_set.id,
        model_version        = model_version,
        status               = "queued",
        settings             = {**settings, "conf": CONF, "batch": BATCH},
        test_set_sha256      = test_set.content_sha256,
        settings_from_run_id = settings_from_run_id,
    )
    db.add(run)
    db.commit()
    _worker.submit(_execute, run.id).add_done_callback(lambda future: future.result())   # shows an error in the console
    return run


def delete_files(run_id: int) -> None:
    """The folder of a deleted run. A run that failed before the model ran has no folder."""
    folder = test_sets.LAB_DIR / "runs" / str(run_id)
    if folder.exists():
        shutil.rmtree(folder)
    matched_boxes.cache_clear()
    run_overlap.cache_clear()
    run_errors.cache_clear()


def kind(run: EvalRun) -> str:
    """split: tunes on a part of its dataset and tests on the rest. Else a val set tunes and a test set tests."""
    if run.settings["split"] is not None:
        return "split"
    return "tune" if run.test_set.split == "val" else "test"


def progress(run_id: int) -> dict | None:
    return _progress.get(run_id)


def fail_interrupted_runs() -> None:
    """Runs live in the backend process. After a restart, no unfinished run is still going."""
    with SessionLocal() as db:
        db.query(EvalRun).filter(EvalRun.status.in_(("queued", "running"))).update({
            "status": "failed", "error": "The backend stopped before this run was finished", "finished_at": _now(),
        })
        db.commit()


@lru_cache(maxsize=8)
def matched_boxes(run_id: int) -> dict:
    """The matching of a finished run, for the comparison page. A finished run never changes, so it is kept."""
    with SessionLocal() as db:
        run = db.get(EvalRun, run_id)
        predictions  = _load_predictions(run_id, run.predictions_path, run.predictions_sha256)
        truth, shown = metrics.measured_part(test_sets.load_truth(run.test_set_id), predictions, run.settings)
        settings     = {**run.settings, **metrics.applied_thresholds(run.settings, run.metrics["tuned"])}
        return metrics.match(truth, metrics.drop_rejected(shown, settings), run.settings["match_iou"])


@lru_cache(maxsize=8)
def run_overlap(run_id: int, share: float) -> dict:
    """The overlap rule of a finished run, at the thresholds it shows its boxes at."""
    with SessionLocal() as db:
        run = db.get(EvalRun, run_id)
        predictions  = _load_predictions(run_id, run.predictions_path, run.predictions_sha256)
        truth, shown = metrics.measured_part(test_sets.load_truth(run.test_set_id), predictions, run.settings)
        settings     = {**run.settings, **metrics.applied_thresholds(run.settings, run.metrics["tuned"])}
        return metrics.overlap_counts(truth, metrics.drop_rejected(shown, settings), settings, run.test_set.box_only, share)


@lru_cache(maxsize=2)
def run_errors(run_id: int, rule: str, share: float) -> dict:
    """The errors of a finished run by one rule, for the error page. Kept for the same reason."""
    with SessionLocal() as db:
        run = db.get(EvalRun, run_id)
        predictions  = _load_predictions(run_id, run.predictions_path, run.predictions_sha256)
        truth, shown = metrics.measured_part(test_sets.load_truth(run.test_set_id), predictions, run.settings)
        settings     = {**run.settings, **metrics.applied_thresholds(run.settings, run.metrics["tuned"])}
        return errors.find_errors(truth, shown, settings, run.test_set.box_only, rule, share)


def _load_predictions(run_id: int, path: str, sha256: str) -> list:
    if test_sets.file_sha256(path) != sha256:
        raise ValueError(f"The raw predictions of run {run_id} changed on disk")
    return json.loads(gzip.decompress(Path(path).read_bytes()))


# ── The run itself ─────────────────────────────────────────────────────────

def _execute(run_id: int) -> None:
    try:
        _evaluate(run_id)
    except Exception as e:
        traceback.print_exc()
        _update(run_id, status="failed", error=f"{type(e).__name__}: {e}", finished_at=_now())
    finally:
        _progress.pop(run_id, None)
        yolo.free_gpu_memory()


def _evaluate(run_id: int) -> None:
    _step(run_id, "Checking the photos")
    with SessionLocal() as db:
        run      = db.get(EvalRun, run_id)
        version  = run.model_version
        settings = run.settings
        run_kind = kind(run)
        box_only = run.test_set.box_only
        test_set_id = run.test_set_id
        hashes   = {image.file_name: image.sha256 for image in run.test_set.images}

    # The scores the specialists are asked about: the cascade bands of a test run, or every glass and lamp box
    # from the lowest band end when a tune run tunes the bands.
    if settings["tune_bands"]:
        ask = {name: (metrics.BAND_EDGES[0], math.inf) for name in yolo.SPECIALIST_FILES}
    else:
        ask = settings["cascade_bands"]
    _update(
        run_id,
        status              = "running",
        started_at          = _now(),
        weights_sha256      = test_sets.file_sha256(yolo.weights_path(version)),
        specialists_sha256  = {c: test_sets.file_sha256(yolo.weights_path(f)) for c, f in yolo.SPECIALIST_FILES.items()} if ask else None,
        ultralytics_version = ultralytics.__version__,
        git_commit          = _git_commit(),
    )
    test_sets.check_hashes(test_set_id, hashes)

    out_dir = test_sets.LAB_DIR / "runs" / str(run_id)
    out_dir.mkdir(parents=True)
    _step(run_id, "Running the model")
    result = yolo.predict_test_set(
        version, test_sets.test_set_dir(test_set_id) / "data.yaml", settings["imgsz"], CONF, settings["iou"], BATCH,
        settings["max_det"], settings["augment"], settings["half"],
        out_dir, on_progress=lambda fraction: _step(run_id, "Running the model", fraction),
    )
    if result["images_read"] != len(hashes):
        raise RuntimeError(f"val read {result['images_read']} of {len(hashes)} photos")

    truth       = test_sets.load_truth(test_set_id)
    image_ids   = {image["file_name"]: image["id"] for image in truth["images"]}
    predictions = [{**d, "image_id": image_ids[d["file_name"]]} for d in result["predictions"]]
    if ask:
        _add_specialist_p(run_id, predictions, ask, test_sets.test_set_dir(test_set_id) / "images" / "test")

    _step(run_id, "Computing the metrics")
    computed = metrics.run_metrics(truth, predictions, settings, run_kind, box_only)
    packed   = gzip.compress(json.dumps(predictions).encode(), mtime=0)
    path     = out_dir / "predictions.json.gz"
    path.write_bytes(packed)
    shutil.rmtree(out_dir / "val")   # the same predictions, not zipped
    _update(
        run_id,
        status             = "done",
        settings           = {**settings, "imgsz": result["imgsz"]},
        metrics            = computed,
        predictions_path   = str(path),
        predictions_sha256 = hashlib.sha256(packed).hexdigest(),
        finished_at        = _now(),
    )


def _add_specialist_p(run_id: int, predictions: list, ranges: dict, folder: Path) -> None:
    """Ask the specialist about every box with a score in the range of its class, and write its p on the box."""
    in_band = defaultdict(list)
    for d in predictions:
        name = yolo.CLASS_NAMES[d["category_id"] - 1]
        if name in ranges and ranges[name][0] <= d["score"] < ranges[name][1]:
            in_band[d["file_name"]].append((name, d))
    for i, (file, boxes) in enumerate(in_band.items()):
        _step(run_id, "Asking the specialists", i / len(in_band))
        img = cv2.imdecode(np.fromfile(folder / file, np.uint8), cv2.IMREAD_COLOR)
        for name, d in boxes:
            x, y, w, h = d["bbox"]
            d["p"], _ = yolo.specialist_p(name, img, [x, y, x + w, y + h])


def _step(run_id: int, step: str, fraction: float = 0.0) -> None:
    _progress[run_id] = {"step": step, "fraction": fraction}


def _update(run_id: int, **values) -> None:
    with SessionLocal() as db:
        db.query(EvalRun).filter(EvalRun.id == run_id).update(values)
        db.commit()


def _git_commit() -> str:
    """Full commit hash of AUTOPS, ending in -dirty when there are uncommitted changes."""
    return subprocess.run(["git", "describe", "--always", "--dirty", "--abbrev=40", "--exclude=*"],
                          cwd=Path(__file__).parent, capture_output=True, text=True, check=True).stdout.strip()


def _now() -> datetime:
    return datetime.now(timezone.utc)
