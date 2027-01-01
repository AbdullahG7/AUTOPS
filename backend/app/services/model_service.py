"""
model_service.py
----------------
What a model file says about itself: architecture, training settings, and the training curves.
Everything comes from the checkpoint. The training numbers are Ultralytics mAP on the val set of the training,
not the COCO AP of a lab run.
"""

from functools import lru_cache
from pathlib import PurePosixPath

import torch

from app.services import yolo_service as yolo
from app.services.test_set_service import file_sha256

METRICS = {   # name on the page: name in the checkpoint. A detection model has no mask
    "box_map50":     "metrics/mAP50(B)",
    "box_map50_95":  "metrics/mAP50-95(B)",
    "mask_map50":    "metrics/mAP50(M)",
    "mask_map50_95": "metrics/mAP50-95(M)",
    "precision":     "metrics/precision(B)",
    "recall":        "metrics/recall(B)",
}


@lru_cache(maxsize=8)
def read_model(version: str) -> dict:
    """Read a downloaded model file. A file of a version never changes, so the answer is kept."""
    path  = yolo.weights_path(version)
    ckpt  = torch.load(path, map_location="cpu", weights_only=False)
    model = (ckpt["ema"] or ckpt["model"]).float()

    saved  = {k.strip(): v for k, v in ckpt["train_metrics"].items()}
    curves = {k.strip(): v for k, v in ckpt["train_results"].items()}
    names  = {name: key for name, key in METRICS.items() if key in curves}

    yaml_file      = model.yaml.get("yaml_file")   # V1.8.0.196 does not have it
    params_in_file = _count_params(model)
    return {
        "version":             version,
        "architecture":        PurePosixPath(yaml_file).stem if yaml_file else None,
        "task":                ckpt["train_args"]["task"],
        "classes":             list(model.names.values()),
        "params_in_file":      params_in_file,
        "params_in_use":       _count_params(model.fuse(verbose=False)),   # layers that only the training needs are gone
        "trained_at":          ckpt["date"],
        "ultralytics_version": ckpt["version"],
        "train_args":          ckpt["train_args"],
        "saved_epoch":         _saved_epoch(curves, saved),
        "saved_metrics":       {name: saved[key] for name, key in names.items()},
        "curves":              {"epoch": [int(e) for e in curves["epoch"]], **{name: curves[key] for name, key in names.items()}},
        "sha256":              file_sha256(path),
        "hub_url":             f"https://huggingface.co/{yolo.HF_REPO_ID}/tree/main/{version.split('/')[0]}",
    }


def _count_params(model) -> int:
    return sum(p.numel() for p in model.parameters())


def _saved_epoch(curves: dict, saved: dict) -> int:
    """The epoch whose numbers are the numbers of the file. Ultralytics does not store it in best.pt."""
    keys   = [k for k in saved if k.startswith("metrics/")]
    epochs = [int(e) for i, e in enumerate(curves["epoch"]) if all(abs(curves[k][i] - saved[k]) < 1e-5 for k in keys)]
    if len(epochs) != 1:
        raise ValueError(f"Cannot tell which epoch is in the model file. Epochs with the same numbers: {epochs}")
    return epochs[0]
