"""
metrics_service.py
------------------
All numbers of an evaluation run. Everything is computed from the ground truth and the raw predictions
(both in COCO format). No model, no database and no files here.
"""

import contextlib
import io
from collections import Counter, defaultdict

import numpy as np
from pycocotools import mask as coco_mask
from pycocotools.coco import COCO
from pycocotools.cocoeval import COCOeval

from app.services.yolo_service import CLASS_NAMES, SPECIALIST_FILES

AREA_RANGES = [[0, 1e10], [0, 128**2], [128**2, 256**2], [256**2, 1e10]]   # all, small, medium, large (CarDD paper)
AP_NAMES    = ["AP", "AP50", "AP75", "AP_S", "AP_M", "AP_L"]
MEANS       = {   # means over some classes, to compare test sets that do not have all six
    "4_classes": ("crack", "dent", "glass_shatter", "scratch"),
    "3_classes": ("crack", "glass_shatter", "scratch"),           # without dent: test1000 labels broken lamps as dent
}
MATCH_IOU   = 0.5     # default of a new run: the box IoU a box needs with a label to count as found
MAX_DET     = 300     # default of a new run: Ultralytics val keeps at most this many boxes per photo
THRESHOLDS  = [round(0.01 * i, 2) for i in range(1, 100)]
BAND_EDGES  = [round(0.05 * i, 2) for i in range(1, 21)]   # 0.05 to 1.0: the ends of the cascade bands a tune run tries
MAX_FP      = 300     # end of the recall curve on the comparison page
RESAMPLES   = 1000    # bootstrap


def rejected(d: dict, settings: dict) -> bool:
    """A glass or lamp box inside its cascade band whose specialist p is below the keep p of the run."""
    bands = settings["cascade_bands"] or {}
    name  = CLASS_NAMES[d["category_id"] - 1]
    if name not in bands:
        return False
    low, high = bands[name]
    return low <= d["score"] < high and d["p"] < settings["specialist_keep_p"]   # every box in a band has p


def drop_rejected(predictions: list, settings: dict) -> list:
    """Predictions without the boxes a specialist rejected."""
    return [d for d in predictions if not rejected(d, settings)]


def applied_thresholds(settings: dict, tuned: dict | None) -> dict:
    """
    The thresholds a run shows its boxes at. A test run has them in its settings (typed, or copied from a tune run).
    A tune run finds them and shows its boxes at the tuned thresholds, without the cascade.
    A split run tests the thresholds it tuned, with its tuned bands if it was asked to.
    """
    if tuned is None:
        return {"class_thresholds": settings["class_thresholds"], "cascade_bands": settings["cascade_bands"]}
    with_bands = settings["split"] is not None and settings["split"]["test_with_bands"]
    return {"class_thresholds": tuned["class_thresholds"], "cascade_bands": tuned["cascade_bands"] if with_bands else None}


def part(truth: dict, predictions: list, files: list, inside: bool) -> tuple:
    """The labels and predictions of the photos in files (inside) or of all other photos."""
    files = set(files)
    ids   = {image["id"] for image in truth["images"] if (image["file_name"] in files) == inside}
    return (
        {**truth, "images": [i for i in truth["images"] if i["id"] in ids], "annotations": [a for a in truth["annotations"] if a["image_id"] in ids]},
        [d for d in predictions if d["image_id"] in ids],
    )


def measured_part(truth: dict, predictions: list, settings: dict) -> tuple:
    """What the numbers of a run describe: all photos, or only the test part of a split run."""
    if settings["split"] is None:
        return truth, predictions
    return part(truth, predictions, settings["split"]["tune_files"], inside=False)


def run_metrics(truth: dict, predictions: list, settings: dict, kind: str, box_only: bool) -> dict:
    """
    kind "test": measure at the thresholds of the settings. Nothing is tuned.
    kind "tune": tune on all photos (a val set) and measure there, at the tuned thresholds.
    kind "split": tune on the tune part, measure on the other photos only.
    """
    if kind == "test":
        tuned = None
    elif kind == "tune":
        tuned = _tune(truth, predictions, settings)
    else:
        tuned = _tune(*part(truth, predictions, settings["split"]["tune_files"], inside=True), settings)
    shown_truth, shown = measured_part(truth, predictions, settings)
    return {**_measure(shown_truth, shown, {**settings, **applied_thresholds(settings, tuned)}, box_only), "tuned": tuned}


def _measure(truth: dict, predictions: list, settings: dict, box_only: bool) -> dict:
    kept    = drop_rejected(predictions, settings)
    matched = match(truth, kept, settings["match_iou"])
    bands   = settings["cascade_bands"] or {}
    return {
        # Without any labelled damage there is nothing to find, so AP does not exist.
        "coco_ap": {
            "bbox":           coco_ap(truth, kept, "bbox"),
            "segm":           None if box_only else coco_ap(truth, kept, "segm"),
            "class_agnostic": class_agnostic_ap(truth, kept),
        } if truth["annotations"] else None,
        "false_alarms":    _false_alarms(matched, settings["class_thresholds"], bands),
        "operating_point": _operating_point(matched, settings["class_thresholds"], bands),
        "sweep":           {"thresholds": THRESHOLDS, "classes": {name: _sweep(m) for name, m in matched.items()}},
    }


# ── COCO AP ────────────────────────────────────────────────────────────────

def coco_ap(truth: dict, predictions: list, iou_type: str) -> dict:
    """Box ("bbox") or mask ("segm") AP as fractions. None: no labelled object in that class or size."""
    if iou_type == "segm" and not all("segmentation" in a for a in truth["annotations"]):
        raise ValueError("This is a box-only test set: its labels have no masks, so mask metrics do not exist")
    if iou_type == "segm":   # with a bbox, pycocotools takes the area of the box as the size of the mask
        predictions = [{k: v for k, v in d.items() if k != "bbox"} for d in predictions]
    precision = _precision(truth, predictions, iou_type)
    per_class = {name: _ap(precision[:, :, [i]]) for i, name in enumerate(CLASS_NAMES)}
    labelled  = [name for name in CLASS_NAMES if per_class[name]["AP"] is not None]
    means     = {}
    for mean, names in MEANS.items():
        used = [name for name in labelled if name in names]
        means[mean] = {"classes": used, **_ap(precision[:, :, [CLASS_NAMES.index(name) for name in used]])}
    return {**_ap(precision), "classes": {name: ap["AP"] for name, ap in per_class.items()}, "means": means}


def class_agnostic_ap(truth: dict, predictions: list) -> dict:
    """Box AP when every label and every prediction has the same class "damage". Wrong class names cost nothing here."""
    as_damage = lambda items: [{**item, "category_id": 1} for item in items]
    truth     = {**truth, "annotations": as_damage(truth["annotations"]), "categories": [{"id": 1, "name": "damage"}]}
    return _ap(_precision(truth, as_damage(predictions), "bbox"))


def _precision(truth: dict, predictions: list, iou_type: str) -> np.ndarray:
    """Precision of pycocotools: IoU x recall x class x size, for 100 boxes per photo and class. -1: no labelled object."""
    if not predictions:
        raise ValueError("The model found nothing on this test set, so there is no AP")
    with contextlib.redirect_stdout(io.StringIO()):
        coco = COCO()
        coco.dataset = truth
        coco.createIndex()
        evaluation = COCOeval(coco, coco.loadRes([dict(d) for d in predictions]), iou_type)   # loadRes writes into the dicts
        evaluation.params.areaRng = AREA_RANGES
        evaluation.evaluate()
        evaluation.accumulate()
    return evaluation.eval["precision"][..., -1]


def _ap(precision: np.ndarray) -> dict:
    """The AP numbers like summarize() of pycocotools: the mean without the -1 of classes that have no labels."""
    parts = [precision[..., 0], precision[0, ..., 0], precision[5, ..., 0], *(precision[..., size] for size in (1, 2, 3))]
    return {name: float(p[p > -1].mean()) if (p > -1).any() else None for name, p in zip(AP_NAMES, parts)}


# ── Overlap rule ───────────────────────────────────────────────────────────
# COCO matching pairs one box with one label. When the model draws one box over several small labels
# (dents), or several boxes inside one big label (scratches), it counts found damage as FP and FN.
# The overlap rule looks at the area instead. It is shown next to the COCO numbers, never instead of them.

def overlap_verdicts(truth: dict, predictions: list, settings: dict, box_only: bool, share: float) -> dict:
    """
    The verdict on every shown box and every label, per photo and class, at the thresholds of the run
    (predictions: the kept boxes, settings: the applied thresholds). From the highest score down:
    - a box is a duplicate if at least `share` of it lies under higher-scored shown boxes of its class,
    - else it is right if at least `share` of it lies on labels of its class, else wrong,
    - a label is found if at least `share` of it lies under shown boxes of its class.
    Masks are compared, or boxes on a box-only test set.
    Returns {"boxes": {id(box): verdict}, "labels": {label id: found}}; the keys are the dicts given in.
    """
    bands  = settings["cascade_bands"] or {}
    shown  = [d for d in predictions if d["score"] >= lowest_score(CLASS_NAMES[d["category_id"] - 1], settings["class_thresholds"], bands)]
    images = {image["id"]: image for image in truth["images"]}
    labels, boxes = defaultdict(list), defaultdict(list)
    for a in truth["annotations"]:
        labels[a["image_id"], a["category_id"]].append(a)
    for d in shown:
        boxes[d["image_id"], d["category_id"]].append(d)

    box_verdicts, label_found = {}, {}
    for image_id, category_id in set(labels) | set(boxes):
        image = images[image_id]
        label_masks = [area_mask(a, image, box_only) for a in labels[image_id, category_id]]
        on_labels   = np.any(label_masks, axis=0) if label_masks else None
        covered     = np.zeros((image["height"], image["width"]), dtype=bool)
        for d in sorted(boxes[image_id, category_id], key=lambda d: -d["score"]):
            m    = area_mask(d, image, box_only)
            size = m.sum()
            if size and (m & covered).sum() / size >= share:
                box_verdicts[id(d)] = "duplicate"
            elif size and on_labels is not None and (m & on_labels).sum() / size >= share:
                box_verdicts[id(d)] = "right"
            else:
                box_verdicts[id(d)] = "wrong"
            covered |= m
        for a, m in zip(labels[image_id, category_id], label_masks):
            size = m.sum()
            label_found[a["id"]] = bool(size) and (m & covered).sum() / size >= share
    return {"boxes": box_verdicts, "labels": label_found}


def overlap_counts(truth: dict, predictions: list, settings: dict, box_only: bool, share: float) -> dict:
    """The overlap verdicts counted per class, with precision, recall and F1."""
    verdicts = overlap_verdicts(truth, predictions, settings, box_only, share)
    rows = {name: Counter() for name in CLASS_NAMES}
    for d in predictions:
        if id(d) in verdicts["boxes"]:
            rows[CLASS_NAMES[d["category_id"] - 1]][verdicts["boxes"][id(d)]] += 1
    for a in truth["annotations"]:
        rows[CLASS_NAMES[a["category_id"] - 1]]["found" if verdicts["labels"][a["id"]] else "missed"] += 1
    result = {name: _overlap_scores(row) for name, row in rows.items()}
    return {"share": share, "classes": result, "all": _overlap_scores(sum(rows.values(), Counter()))}


def area_mask(item: dict, image: dict, box_only: bool) -> np.ndarray:
    """The pixels of a label or a box: its mask, or its box on a box-only test set."""
    h, w = image["height"], image["width"]
    if box_only:
        x, y, bw, bh = item["bbox"]
        m = np.zeros((h, w), dtype=bool)
        m[max(0, int(y)):int(np.ceil(y + bh)), max(0, int(x)):int(np.ceil(x + bw))] = True
        return m
    seg = item["segmentation"]
    rle = coco_mask.merge(coco_mask.frPyObjects(seg, h, w)) if isinstance(seg, list) else seg   # labels: polygons, model: RLE
    return coco_mask.decode(rle).astype(bool)


def _overlap_scores(row: Counter) -> dict:
    boxes, labels = row["right"] + row["wrong"] + row["duplicate"], row["found"] + row["missed"]
    precision = row["right"] / boxes if boxes else None
    recall    = row["found"] / labels if labels else None
    f1 = 2 * precision * recall / (precision + recall) if precision and recall else (0.0 if boxes or labels else None)
    return {
        "right": row["right"], "wrong": row["wrong"], "duplicate": row["duplicate"], "found": row["found"], "missed": row["missed"],
        "precision": precision, "recall": recall, "f1": f1,
    }


# ── Matching ───────────────────────────────────────────────────────────────

def match(truth: dict, predictions: list, match_iou: float) -> dict:
    """
    Greedy matching per photo and class: the best score first, box IoU >= match_iou, every object once.
    Returns for each class the boxes from the highest to the lowest score, and the objects per photo.
    "box" and "object" are positions in predictions and in truth["annotations"]. object is -1 without a match.
    A box keeps its match when boxes with a lower score are removed, so one matching serves every threshold.
    """
    image_index = {image["id"]: i for i, image in enumerate(truth["images"])}
    objects, boxes = defaultdict(list), defaultdict(list)
    for i, a in enumerate(truth["annotations"]):
        objects[a["category_id"], a["image_id"]].append((i, a["bbox"]))
    for i, d in enumerate(predictions):
        boxes[d["category_id"], d["image_id"]].append((i, d))

    rows = defaultdict(list)
    for (category_id, image_id), found in boxes.items():
        in_photo = objects.get((category_id, image_id), [])
        labelled = np.array([bbox for _, bbox in in_photo], dtype=float).reshape(-1, 4)
        free     = np.ones(len(labelled), dtype=bool)
        for i, d in sorted(found, key=lambda row: -row[1]["score"]):
            matched = -1
            if free.any():
                overlap = np.where(free, iou(d["bbox"], labelled), 0)
                best    = int(overlap.argmax())
                if overlap[best] >= match_iou:
                    free[best], matched = False, in_photo[best][0]
            rows[category_id].append((d["score"], matched >= 0, image_index[image_id], i, matched))

    result = {}
    for category_id, name in enumerate(CLASS_NAMES, 1):
        ordered = sorted(rows[category_id], key=lambda row: -row[0])
        per_image = Counter({image_index[i]: len(a) for (c, i), a in objects.items() if c == category_id})
        result[name] = {
            "score":   np.array([r[0] for r in ordered], dtype=float),
            "hit":     np.array([r[1] for r in ordered], dtype=bool),
            "image":   np.array([r[2] for r in ordered], dtype=int),
            "box":     np.array([r[3] for r in ordered], dtype=int),
            "object":  np.array([r[4] for r in ordered], dtype=int),
            "objects": np.array([per_image[i] for i in range(len(image_index))]),
        }
    return result


def iou(box: list, others: np.ndarray) -> np.ndarray:
    """IoU of one [x, y, w, h] box with many."""
    x, y, w, h = box
    width  = np.clip(np.minimum(x + w, others[:, 0] + others[:, 2]) - np.maximum(x, others[:, 0]), 0, None)
    height = np.clip(np.minimum(y + h, others[:, 1] + others[:, 3]) - np.maximum(y, others[:, 1]), 0, None)
    inter  = width * height
    return inter / (w * h + others[:, 2] * others[:, 3] - inter)


# ── Operating point and sweep ──────────────────────────────────────────────

def scores(tp: int, fp: int, objects: int) -> dict:
    """Precision is None without boxes, recall is None without objects."""
    return {
        "tp": tp, "fp": fp, "fn": objects - tp,
        "precision": tp / (tp + fp) if tp + fp else None,
        "recall":    tp / objects if objects else None,
        "f1":        2 * tp / (tp + fp + objects) if tp + fp + objects else None,
    }


def lowest_score(name: str, thresholds: dict, bands: dict) -> float:
    """The run shows a box from this score. With the cascade, glass and lamp start at the bottom of their band."""
    return bands[name][0] if name in bands else thresholds[name]


def _operating_point(matched: dict, thresholds: dict, bands: dict) -> dict:
    """TP, FP and FN at the thresholds of the run."""
    result, total = {}, [0, 0, 0]
    for name, m in matched.items():
        shown = m["score"] >= lowest_score(name, thresholds, bands)
        tp    = int((m["hit"] & shown).sum())
        row   = (tp, int(shown.sum()) - tp, int(m["objects"].sum()))
        result[name] = scores(*row)
        total = [a + b for a, b in zip(total, row)]
    return {"classes": result, "all": scores(*total)}


def _false_alarms(matched: dict, thresholds: dict, bands: dict) -> dict | None:
    """Undamaged photos (no label at all) that get a box at the thresholds of the run. None: every photo has damage."""
    undamaged = sum(m["objects"] for m in matched.values()) == 0
    if not undamaged.any():
        return None
    alarmed, classes = set(), {}
    for name, m in matched.items():
        images = m["image"][m["score"] >= lowest_score(name, thresholds, bands)]
        images = images[undamaged[images]].tolist()
        alarmed.update(images)
        classes[name] = {"photos": len(set(images)), "boxes": len(images)}
    return {
        "undamaged": int(undamaged.sum()),
        "photos":    len(alarmed),
        "boxes":     sum(c["boxes"] for c in classes.values()),
        "classes":   classes,
    }


def _sweep(m: dict) -> dict:
    """TP and FP of one class at every threshold."""
    shown = [m["score"] >= t for t in THRESHOLDS]
    return {
        "objects": int(m["objects"].sum()),
        "tp":      [int((m["hit"] & s).sum()) for s in shown],
        "fp":      [int((~m["hit"] & s).sum()) for s in shown],
    }


# ── Tuning on a val set ────────────────────────────────────────────────────

def _tune(truth: dict, predictions: list, settings: dict) -> dict:
    """The threshold with the best F1 for every class, and with tune_bands the best cascade band for glass and lamp."""
    classes = {}
    for name, m in match(truth, predictions, settings["match_iou"]).items():
        s = _sweep(m)
        if not s["objects"]:
            raise ValueError(f"The photos it tunes on have no {name} labels, so that threshold can't be tuned")
        f1 = [scores(tp, fp, s["objects"])["f1"] for tp, fp in zip(s["tp"], s["fp"])]
        i  = int(np.argmax(f1))   # the lowest threshold among equal F1
        classes[name] = {"threshold": THRESHOLDS[i], **scores(s["tp"][i], s["fp"][i], s["objects"])}
    bands = {name: _best_band(truth, predictions, name, settings) for name in SPECIALIST_FILES} if settings["tune_bands"] else None
    return {
        "class_thresholds": {name: c["threshold"] for name, c in classes.items()},
        "classes":          classes,
        "cascade_bands":    {name: b["band"] for name, b in bands.items()} if bands else None,
        "bands":            bands,
    }


def _best_band(truth: dict, predictions: list, name: str, settings: dict) -> dict:
    """
    The cascade band with the best F1 for one class. Below the band a box is dropped, inside it the specialist
    decides, above it the box is kept. Rejected boxes can free a label for a lower box, so every band is matched again.
    """
    category_id = CLASS_NAMES.index(name) + 1
    own  = [d for d in predictions if d["category_id"] == category_id and d["score"] >= BAND_EDGES[0]]
    best = None
    for i, low in enumerate(BAND_EDGES[:-1]):
        for high in BAND_EDGES[i + 1:]:
            kept = [d for d in own if d["score"] >= high or (d["score"] >= low and d["p"] >= settings["specialist_keep_p"])]
            m    = match(truth, kept, settings["match_iou"])[name]
            row  = scores(int(m["hit"].sum()), int((~m["hit"]).sum()), int(m["objects"].sum()))
            if best is None or (row["f1"] or 0) > (best["f1"] or 0):   # the first band among equal F1
                best = {"band": [low, high], **row}
    return best


# ── Comparison at the same number of false positives ───────────────────────

def compare(runs: list, class_name: str, max_fp: int) -> list:
    """
    Compare runs on one test set at the same number of false positives.
    runs: the match() result of each run. class_name: one class, or "all" (one threshold for all classes).
    The intervals are 95% bootstrap intervals over photos. Every run sees the same resamples.
    """
    curves  = [_error_curve(_pool(m.values()) if class_name == "all" else m[class_name]) for m in runs]
    photos  = len(curves[0]["objects"])
    weights = np.random.default_rng(0).multinomial(photos, np.full(photos, 1 / photos), size=RESAMPLES)

    f1_samples, rows = [], []
    for curve in curves:
        tp, fp, threshold = _at_max_fp(curve, np.ones(photos, dtype=int), max_fp)
        sampled = [_at_max_fp(curve, w, max_fp)[:2] + (int(w @ curve["objects"]),) for w in weights]
        sampled = [scores(*s) for s in sampled]
        f1_samples.append(np.array([s["f1"] or 0.0 for s in sampled]))
        rows.append({
            "threshold":       threshold,
            **scores(tp, fp, int(curve["objects"].sum())),
            "recall_interval": _interval(np.array([s["recall"] or 0.0 for s in sampled])),
            "f1_interval":     _interval(f1_samples[-1]),
            "recall_by_fp":    _recall_by_fp(curve),
        })
    for row, samples in zip(rows, f1_samples):   # difference to the first run
        row["f1_difference"]          = (row["f1"] or 0.0) - (rows[0]["f1"] or 0.0)
        row["f1_difference_interval"] = _interval(samples - f1_samples[0])
    return rows


def _pool(classes) -> dict:
    classes = list(classes)
    joined  = {k: np.concatenate([m[k] for m in classes]) for k in ("score", "hit", "image")}
    order   = np.argsort(-joined["score"], kind="stable")
    return {**{k: v[order] for k, v in joined.items()}, "objects": sum(m["objects"] for m in classes)}


def _error_curve(m: dict) -> dict:
    """A threshold cannot split boxes with the same score, so only the last box of each score is a possible cut."""
    return {**m, "cuts": np.flatnonzero(np.diff(m["score"], append=-1.0))}


def _at_max_fp(curve: dict, photo_weights: np.ndarray, max_fp: int) -> tuple:
    """(TP, FP, threshold) at the lowest threshold that gives at most max_fp false positives."""
    w    = photo_weights[curve["image"]]
    fp   = np.cumsum(w * ~curve["hit"])[curve["cuts"]]
    i    = int(np.searchsorted(fp, max_fp, side="right")) - 1
    if i < 0:
        return 0, 0, None
    cut = curve["cuts"][i]
    return int((w * curve["hit"])[:cut + 1].sum()), int(fp[i]), float(curve["score"][cut])


def _recall_by_fp(curve: dict) -> list:
    """Recall at 0, 1, 2 ... MAX_FP false positives."""
    fp      = np.cumsum(~curve["hit"])[curve["cuts"]]
    tp      = np.concatenate([[0], np.cumsum(curve["hit"])[curve["cuts"]]])
    objects = int(curve["objects"].sum())
    return [float(tp[i] / objects) if objects else 0.0 for i in np.searchsorted(fp, np.arange(MAX_FP + 1), side="right")]


def _interval(values: np.ndarray) -> list:
    return [float(v) for v in np.percentile(values, [2.5, 97.5])]
