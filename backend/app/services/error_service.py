"""
error_service.py
----------------
The errors of an evaluation run: which boxes and objects are wrong, why, and how they look.
It uses the matching of metrics_service, so the numbers are the FP and FN of the run.
Nothing here reads the database or runs a model.
"""

import base64
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np
from pycocotools import mask as coco_mask

from app.services import metrics_service as metrics
from app.services.yolo_service import CLASS_NAMES

SIZES      = {name: limits for name, limits in zip(("small", "medium", "large"), metrics.AREA_RANGES[1:])}   # CarDD sizes
BAD_IOU    = 0.1     # a box of the right class from here to the match IoU of the run fits badly
MIN_SCORE  = 0.05    # a box with a lower score is noise and explains nothing. Same start as the playground
PAGE_SIZE  = 24
TILE_PX    = 360
TILE_SCALE = 1.6     # the tile shows the error and some of the car around it
TILE_MIN   = 160     # photo pixels, so a tiny object still has context


# ── Finding and explaining ─────────────────────────────────────────────────

RULES = ("match", "overlap")   # one-to-one COCO matching, or the overlap rule of metrics_service


def find_errors(truth: dict, predictions: list, settings: dict, box_only: bool, rule: str, share: float) -> dict:
    """
    All errors at the thresholds of the run, the surest ones first, by the COCO matching or by the overlap rule
    (share: how much of a box or label must overlap; the overlap rule only).
    Returns also the photos, the objects and the shown boxes, for the full photo view.
    On a box-only test set the masks of the model are left out, so nothing has a mask.
    """
    if box_only:
        predictions = [{k: v for k, v in d.items() if k != "segmentation"} for d in predictions]
    bands   = settings["cascade_bands"] or {}
    start   = {name: metrics.lowest_score(name, settings["class_thresholds"], bands) for name in CLASS_NAMES}
    kept    = metrics.drop_rejected(predictions, settings)
    visible = lambda d: d["score"] >= start[_name(d)]

    found_objects, right_boxes = set(), set()
    if rule == "match":
        for name, m in metrics.match(truth, kept, settings["match_iou"]).items():
            hit = m["hit"] & (m["score"] >= start[name])
            found_objects.update(m["object"][hit].tolist())
            right_boxes.update(m["box"][hit].tolist())
    else:
        verdicts      = metrics.overlap_verdicts(truth, kept, settings, box_only, share)
        found_objects = {i for i, a in enumerate(truth["annotations"]) if verdicts["labels"][a["id"]]}
        right_boxes   = {i for i, d in enumerate(kept) if verdicts["boxes"].get(id(d)) == "right"}

    photos = {image["id"]: {**image, "found": [], "missed": [], "right": [], "wrong": [], "hidden": []} for image in truth["images"]}
    for i, a in enumerate(truth["annotations"]):
        photos[a["image_id"]]["found" if i in found_objects else "missed"].append(a)
    for i, d in enumerate(kept):
        if visible(d):
            photos[d["image_id"]]["right" if i in right_boxes else "wrong"].append(d)
    shown = {id(d) for d in kept if visible(d)}
    for d in predictions:
        if d["score"] >= MIN_SCORE and id(d) not in shown:
            photos[d["image_id"]]["hidden"].append(d)

    if rule == "match":
        errors = [error for photo in photos.values() for error in _photo_errors(photo, settings)]
    else:
        duplicates = {box_id for box_id, verdict in verdicts["boxes"].items() if verdict == "duplicate"}
        errors = [error for photo in photos.values() for error in _overlap_errors(photo, settings, box_only, share, duplicates)]
    errors.sort(key=lambda e: (-e["score"], e["image_id"]))
    return {"photos": photos, "errors": errors}


def _photo_errors(photo: dict, settings: dict) -> list:
    errors, mixed_up = [], {}   # mixed_up: object id -> the box that gives it the wrong class
    match_iou = settings["match_iou"]

    for box in sorted(photo["wrong"], key=lambda d: -d["score"]):
        same    = [a for a in photo["found"] + photo["missed"] if a["category_id"] == box["category_id"]]
        others  = [a for a in photo["missed"] if a["category_id"] != box["category_id"] and a["id"] not in mixed_up]
        other, other_iou = _best(box, others)
        label, label_iou = _best(box, same)
        if other_iou >= match_iou:
            mixed_up[other["id"]] = box
            reason, label = "wrong_class", other
        elif label_iou >= match_iou:
            reason = "second_box"     # a free object would be a match, so this one has its box already
        elif label_iou >= BAD_IOU:
            reason = "bad_fit"
        else:
            reason, label = "no_label", None
        errors.append(_error("fp", box["category_id"], reason, label, box))

    for label in photo["missed"]:
        same = lambda boxes: [d for d in boxes if d["category_id"] == label["category_id"]]
        hidden = [d for d in same(photo["hidden"]) if _best(label, [d])[1] >= match_iou]
        bad, bad_iou = _best(label, same(photo["wrong"]))
        if label["id"] in mixed_up:
            reason, box = "wrong_class", mixed_up[label["id"]]
        elif hidden:
            box    = max(hidden, key=lambda d: d["score"])
            reason = "rejected" if metrics.rejected(box, settings) else "below_threshold"
        elif bad_iou >= BAD_IOU:
            reason, box = "bad_fit", bad
        else:
            reason, box = "not_found", None
        errors.append(_error("fn", label["category_id"], reason, label, box))
    return errors


def _overlap_errors(photo: dict, settings: dict, box_only: bool, share: float, duplicates: set) -> list:
    """The errors of one photo by the overlap rule, with the reason that the overlap itself shows."""
    mask    = lambda item: metrics.area_mask(item, photo, box_only)
    on      = lambda item, others: max(((o, (mask(item) & mask(o)).sum() / max(mask(item).sum(), 1)) for o in others), key=lambda x: x[1], default=(None, 0.0))
    labels  = photo["found"] + photo["missed"]
    errors  = []
    for box in sorted(photo["wrong"], key=lambda d: -d["score"]):
        if id(box) in duplicates:
            errors.append(_error("fp", box["category_id"], "duplicate", None, box))
            continue
        other, part = on(box, [a for a in labels if a["category_id"] != box["category_id"]])
        errors.append(_error("fp", box["category_id"], *(("wrong_class", other) if part >= share else ("no_label", None)), box))
    for label in photo["missed"]:
        hidden, hidden_part = on(label, [d for d in photo["hidden"] if d["category_id"] == label["category_id"]])
        other, other_part   = on(label, [d for d in photo["right"] + photo["wrong"] if d["category_id"] != label["category_id"]])
        if hidden_part >= share:
            reason, box = ("rejected" if metrics.rejected(hidden, settings) else "below_threshold"), hidden
        elif other_part >= share:
            reason, box = "wrong_class", other
        else:
            reason, box = "not_found", None
        errors.append(_error("fn", label["category_id"], reason, label, box))
    return errors


def _error(kind: str, category_id: int, reason: str, label: dict | None, box: dict | None) -> dict:
    """The size is the area of the label for a missed object, and of the model's mask (box-only: its box) for a false positive."""
    if kind == "fn":
        area = label["area"]
    elif "segmentation" in box:
        area = float(coco_mask.area(box["segmentation"]))
    else:
        area = box["bbox"][2] * box["bbox"][3]
    return {
        "kind":       kind,
        "class_name": CLASS_NAMES[category_id - 1],
        "reason":     reason,
        "image_id":   (label or box)["image_id"],
        "score":      box["score"] if box else 0.0,
        "size":       next(size for size, (_, end) in SIZES.items() if area < end),
        "label":      label,
        "box":        box,
    }


def _best(one: dict, others: list) -> tuple:
    """(the item of others with the highest box IoU, that IoU)"""
    if not others:
        return None, 0.0
    overlap = metrics.iou(one["bbox"], np.array([o["bbox"] for o in others], dtype=float))
    return others[int(overlap.argmax())], float(overlap.max())


def _name(item: dict) -> str:
    return CLASS_NAMES[item["category_id"] - 1]


# ── Filtering ──────────────────────────────────────────────────────────────

def select(errors: list, kind: str, class_name: str, reason: str, size: str, min_conf: float, max_conf: float) -> dict:
    """
    kind: fp, fn, or confusion (the false positives with reason wrong_class).
    A confusion belongs to both of its classes. counts has no filter but the class, so it equals the run page.
    """
    def of_class(e: dict, kind: str) -> bool:
        if kind == "confusion":
            return e["kind"] == "fp" and e["reason"] == "wrong_class" and class_name in ("all", e["class_name"], _name(e["label"]))
        return e["kind"] == kind and class_name in ("all", e["class_name"])

    fitting = [e for e in errors if of_class(e, kind) and size in ("all", e["size"]) and min_conf <= e["score"] <= max_conf]
    return {
        "counts":  {k: sum(of_class(e, k) for e in errors) for k in ("fp", "fn", "confusion")},
        "reasons": dict(Counter(e["reason"] for e in fitting).most_common()),
        "errors":  [e for e in fitting if reason in ("all", e["reason"])],
    }


# ── Pictures ───────────────────────────────────────────────────────────────

def tiles(errors: list, photos: dict, folder: Path) -> list:
    """One small picture per error. Boxes stay in photo pixels, crop says which part of the photo it is."""
    by_photo = defaultdict(list)
    for i, e in enumerate(errors):
        by_photo[e["image_id"]].append(i)
    result = [None] * len(errors)
    for image_id, positions in by_photo.items():
        file = photos[image_id]["file_name"]
        img  = cv2.imdecode(np.fromfile(folder / file, np.uint8), cv2.IMREAD_COLOR)
        for i in positions:
            e    = errors[i]
            crop = _crop(e, *img.shape[:2])
            x, y, w, h = crop
            result[i] = {
                "image_id":  image_id,
                "file_name": file,
                "reason":    e["reason"],
                "size":      e["size"],
                "label":     _item(e["label"]),
                "box":       _item(e["box"]),
                "crop":      crop,
                "picture":   _small_jpeg(img[y:y + h, x:x + w]),
            }
    return result


def full_photo(photo: dict, folder: Path) -> dict:
    path  = folder / photo["file_name"]
    media = "image/png" if path.suffix.lower() == ".png" else "image/jpeg"
    size  = photo["height"], photo["width"]
    drawn = lambda items, right: [{**_item(i), "right": right, "outlines": _outlines(i["segmentation"], *size) if "segmentation" in i else []} for i in items]
    return {
        "file_name": photo["file_name"],
        "width":     photo["width"],
        "height":    photo["height"],
        "picture":   _data_url(path.read_bytes(), media),
        "labels":    drawn(photo["found"], True) + drawn(photo["missed"], False),
        "boxes":     drawn(photo["right"], True) + drawn(photo["wrong"], False),
    }


def _item(item: dict | None) -> dict | None:
    return item and {"class_name": _name(item), "bbox": item["bbox"], "score": item.get("score")}


def _crop(e: dict, height: int, width: int) -> list:
    """A square around the label and the box, moved inside the photo."""
    boxes  = np.array([i["bbox"] for i in (e["label"], e["box"]) if i])
    x1, y1 = boxes[:, :2].min(0)
    x2, y2 = (boxes[:, :2] + boxes[:, 2:]).max(0)
    side   = int(max((x2 - x1) * TILE_SCALE, (y2 - y1) * TILE_SCALE, TILE_MIN))
    w, h   = min(side, width), min(side, height)
    x      = int(np.clip((x1 + x2 - w) / 2, 0, width - w))
    y      = int(np.clip((y1 + y2 - h) / 2, 0, height - h))
    return [x, y, w, h]


def _small_jpeg(crop: np.ndarray) -> str:
    scale = min(1, TILE_PX / max(crop.shape[:2]))
    small = cv2.resize(crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    return _data_url(cv2.imencode(".jpg", small, [cv2.IMWRITE_JPEG_QUALITY, 85])[1].tobytes(), "image/jpeg")


def _data_url(content: bytes, media: str) -> str:
    return f"data:{media};base64," + base64.b64encode(content).decode()


def _outlines(segmentation: list | dict, height: int, width: int) -> list:
    """Outlines in photo pixels. Labels are polygons or RLE, predictions are RLE."""
    if isinstance(segmentation, list):
        return [np.array(polygon).reshape(-1, 2).tolist() for polygon in segmentation]
    rle = coco_mask.frPyObjects(segmentation, height, width) if isinstance(segmentation["counts"], list) else segmentation
    contours, _ = cv2.findContours(coco_mask.decode(rle), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    return [c.reshape(-1, 2).tolist() for c in contours]
