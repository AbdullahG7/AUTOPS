"""
test_set_service.py
-------------------
Registers a labelled image folder on the local disk as a test set.
Every problem in the folder or the labels raises ValueError, so a test set is complete or does not exist.

Files of a test set, in LAB_DIR/test_sets/{id}/:
  images/test/        hard links to the photos (no copies, the originals are never changed)
  ground_truth.json   labels in COCO format, with the AUTOPS class ids
  data.yaml           what Ultralytics val needs to find the photos
"""

import hashlib
import json
import os
import shutil
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import yaml
from dotenv import load_dotenv
from pycocotools import mask as coco_mask
from sqlalchemy.orm import Session as DBSession
from ultralytics.data.utils import check_image

from app.models.lab import TestSet, TestSetImage
from app.services.yolo_service import CLASS_NAMES

load_dotenv()

LAB_DIR = Path(os.environ["LAB_DIR"]).resolve()
if "BROWSE_ROOT" not in os.environ:
    raise RuntimeError("Add BROWSE_ROOT to backend/.env: the folder the lab may browse for test sets (e.g. BROWSE_ROOT=../..)")
BROWSE_ROOT = Path(os.environ["BROWSE_ROOT"]).resolve()

PHOTO_TYPES  = {".jpg", ".jpeg", ".png"}
LABEL_TYPES  = {".json", ".yaml", ".yml"}
CATEGORY_IDS = {name: i for i, name in enumerate(CLASS_NAMES, 1)}   # same ids as Ultralytics val writes


def register_test_set(db: DBSession, name: str, split: str, images_dir: str, labels_path: str) -> TestSet:
    folder, labels = Path(images_dir), Path(labels_path)
    if not folder.is_dir():
        raise ValueError(f"The image folder does not exist: {folder}")
    if not labels.is_file():
        raise ValueError(f"The labels file does not exist: {labels}")
    LAB_DIR.mkdir(parents=True, exist_ok=True)
    if folder.stat().st_dev != LAB_DIR.stat().st_dev:
        raise ValueError(f"The image folder must be on the same drive as LAB_DIR ({LAB_DIR})")

    photos = _read_photos(folder)
    if labels.suffix == ".json":
        label_format, truth = "coco", _truth_from_coco(labels, photos)
    elif labels.suffix in (".yaml", ".yml"):
        label_format, truth = "yolo", _truth_from_yolo(labels, folder, photos)
    else:
        raise ValueError("The labels file must be a COCO .json or the .yaml of a YOLO-seg dataset")

    hashes   = {file: photo["sha256"] for file, photo in photos.items()}
    counts   = Counter(a["category_id"] for a in truth["annotations"])
    test_set = TestSet(
        name           = name,
        split          = split,
        format         = label_format,
        images_dir     = str(folder.resolve()),
        labels_path    = str(labels.resolve()),
        image_count    = len(photos),
        instance_count = len(truth["annotations"]),
        class_counts   = {c: counts[i] for c, i in CATEGORY_IDS.items()},
        content_sha256 = hashlib.sha256(json.dumps([hashes, truth], sort_keys=True).encode()).hexdigest(),
        box_only       = bool(truth["annotations"]) and not any("segmentation" in a for a in truth["annotations"]),
        images         = [TestSetImage(file_name=file, sha256=sha) for file, sha in hashes.items()],
    )
    db.add(test_set)
    db.flush()   # get test_set.id
    _write_files(test_set_dir(test_set.id), folder, photos, truth)
    db.commit()
    return test_set


def browse(path: str | None) -> dict:
    """One folder under BROWSE_ROOT: its subfolders, its label files and how many photos it holds."""
    folder = BROWSE_ROOT if path is None else Path(path).resolve()
    if not folder.is_relative_to(BROWSE_ROOT):
        raise ValueError(f"Only folders inside {BROWSE_ROOT} can be browsed")
    if not folder.is_dir():
        raise ValueError(f"The folder does not exist: {folder}")
    entries = sorted((p for p in folder.iterdir() if not p.name.startswith(".")), key=lambda p: p.name.lower())
    return {
        "path":        str(folder),
        "parent":      None if folder == BROWSE_ROOT else str(folder.parent),
        "folders":     [{"name": p.name, "path": str(p)} for p in entries if p.is_dir()],
        "label_files": [{"name": p.name, "path": str(p)} for p in entries if p.is_file() and p.suffix.lower() in LABEL_TYPES],
        "photo_count": sum(1 for p in entries if p.is_file() and p.suffix.lower() in PHOTO_TYPES),
    }


def delete_files(test_set_id: int) -> None:
    """The folder of a deleted test set. It holds hard links, so the original photos stay."""
    shutil.rmtree(test_set_dir(test_set_id))


def test_set_dir(test_set_id: int) -> Path:
    return LAB_DIR / "test_sets" / str(test_set_id)


def load_truth(test_set_id: int) -> dict:
    return json.loads((test_set_dir(test_set_id) / "ground_truth.json").read_text("utf-8"))


def check_hashes(test_set_id: int, hashes: dict) -> None:
    """Stop when a photo that val will read is not the registered one."""
    folder = test_set_dir(test_set_id) / "images" / "test"
    found  = {p.name for p in folder.iterdir()}
    if found != set(hashes):
        raise ValueError(f"The photos of this test set changed on disk: {_names(found ^ set(hashes))}")
    with ThreadPoolExecutor() as pool:
        now = dict(zip(hashes, pool.map(lambda file: file_sha256(folder / file), hashes)))
    changed = [file for file in hashes if now[file] != hashes[file]]
    if changed:
        raise ValueError(f"These photos changed since the test set was registered: {_names(changed)}")


def file_sha256(path: Path) -> str:
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


# ── Photos ─────────────────────────────────────────────────────────────────

def _read_photos(folder: Path) -> dict:
    """{file name: hash, width, height} of every photo. Stops on a damaged photo, because val would skip it."""
    files = sorted(p for p in folder.iterdir() if p.suffix.lower() in PHOTO_TYPES)
    if not files:
        raise ValueError(f"No JPG or PNG photos in {folder}")

    def read(path: Path):
        try:
            height, width = check_image(str(path))   # the same check val does
        except (AssertionError, OSError, SyntaxError) as e:
            return path.name, e
        return path.name, {"sha256": file_sha256(path), "width": width, "height": height}

    with ThreadPoolExecutor() as pool:
        photos = dict(pool.map(read, files))
    damaged = [file for file, photo in photos.items() if isinstance(photo, Exception)]
    if damaged:
        raise ValueError(f"Damaged photos: {_names(damaged)}")
    return photos


def _names(files) -> str:
    """A short list of file names for an error message."""
    files = sorted(files)
    return ", ".join(files[:5]) + (f" and {len(files) - 5} more" if len(files) > 5 else "")


# ── Labels ─────────────────────────────────────────────────────────────────

def _category_id(label: str) -> int:
    name = label.strip().lower().replace(" ", "_")
    if name not in CATEGORY_IDS:
        raise ValueError(f"Unknown class '{label}'. AUTOPS classes: {', '.join(CLASS_NAMES)}")
    return CATEGORY_IDS[name]


def _check_same_files(labelled: set, photos: dict) -> None:
    if labelled - set(photos):
        raise ValueError(f"Labels without a photo: {_names(labelled - set(photos))}")
    if set(photos) - labelled:
        raise ValueError(f"Photos without labels: {_names(set(photos) - labelled)}")


def _truth(images: list, annotations: list) -> dict:
    return {
        "images":      images,
        "annotations": [{"id": i, "iscrowd": 0, **a} for i, a in enumerate(annotations, 1)],   # pycocotools needs ids from 1
        "categories":  [{"id": i, "name": name} for name, i in CATEGORY_IDS.items()],
    }


def _truth_from_coco(labels: Path, photos: dict) -> dict:
    data  = json.loads(labels.read_text("utf-8"))
    names = [i["file_name"] for i in data["images"]]
    if len(names) != len(set(names)):
        raise ValueError("The labels list the same photo twice")
    _check_same_files(set(names), photos)
    wrong = [i["file_name"] for i in data["images"]
             if (i["width"], i["height"]) != (photos[i["file_name"]]["width"], photos[i["file_name"]]["height"])]
    if wrong:
        raise ValueError(f"The size in the labels is not the size of the photo: {_names(wrong)}")
    if any(a.get("iscrowd") for a in data["annotations"]):
        raise ValueError("Crowd labels (iscrowd = 1) are not supported")
    masks = sum(bool(a.get("segmentation")) for a in data["annotations"])
    if masks not in (0, len(data["annotations"])):
        raise ValueError(f"{masks} of {len(data['annotations'])} labels have a mask. All labels need a mask, or none (a box-only test set)")

    image_ids  = {i["id"] for i in data["images"]}
    categories = {c["id"]: c["name"] for c in data["categories"]}
    if any(a["image_id"] not in image_ids for a in data["annotations"]):
        raise ValueError("Some labels belong to a photo that is not in the list")
    return _truth(
        [{k: i[k] for k in ("id", "file_name", "width", "height")} for i in data["images"]],
        [{
            "image_id":    a["image_id"],
            "category_id": _category_id(categories[a["category_id"]]),
            "bbox":        a["bbox"],
            "area":        a["area"],
            **({"segmentation": a["segmentation"]} if masks else {}),
        } for a in data["annotations"]],
    )


def _truth_from_yolo(labels: Path, folder: Path, photos: dict) -> dict:
    """Labels are in the folder where Ultralytics looks for them: .../images/x -> .../labels/x."""
    parts = list(folder.resolve().parts)
    if "images" not in parts:
        raise ValueError("The image folder of a YOLO-seg dataset must be inside a folder named 'images'")
    parts[len(parts) - 1 - parts[::-1].index("images")] = "labels"
    label_dir = Path(*parts)
    if not label_dir.is_dir():
        raise ValueError(f"The label folder does not exist: {label_dir}")

    names = yaml.safe_load(labels.read_text("utf-8"))["names"]
    names = dict(enumerate(names)) if isinstance(names, list) else names

    stems = {Path(file).stem: file for file in photos}
    if len(stems) != len(photos):
        raise ValueError("Two photos have the same name with a different file type")
    texts = {p.stem: p for p in label_dir.glob("*.txt")}
    _check_same_files({stems.get(stem, f"{stem}.txt") for stem in texts}, photos)

    images, annotations = [], []
    for image_id, (file, photo) in enumerate(photos.items(), 1):
        width, height = photo["width"], photo["height"]
        images.append({"id": image_id, "file_name": file, "width": width, "height": height})
        for line in texts[Path(file).stem].read_text("utf-8").splitlines():
            if not line.strip():
                continue
            class_id, *values = line.split()
            if len(values) < 6 or len(values) % 2:
                raise ValueError(f"{Path(file).stem}.txt has a line that is not a polygon. AUTOPS needs YOLO-seg labels")
            if int(class_id) not in names:
                raise ValueError(f"{Path(file).stem}.txt uses class {class_id}, which is not in {labels.name}")
            points  = np.array(values, dtype=float).reshape(-1, 2) * (width, height)
            polygon = [points.ravel().tolist()]
            (x1, y1), (x2, y2) = points.min(0).tolist(), points.max(0).tolist()
            annotations.append({
                "image_id":     image_id,
                "category_id":  _category_id(names[int(class_id)]),
                "bbox":         [x1, y1, x2 - x1, y2 - y1],
                "area":         float(coco_mask.area(coco_mask.merge(coco_mask.frPyObjects(polygon, height, width)))),
                "segmentation": polygon,
            })
    return _truth(images, annotations)


# ── Files ──────────────────────────────────────────────────────────────────

def _write_files(target: Path, folder: Path, photos: dict, truth: dict) -> None:
    images = target / "images" / "test"
    images.mkdir(parents=True)
    for file in photos:
        os.link(folder / file, images / file)
    (target / "ground_truth.json").write_text(json.dumps(truth), "utf-8")
    (target / "data.yaml").write_text(yaml.safe_dump({
        "path": str(target), "train": "images/test", "val": "images/test", "names": dict(enumerate(CLASS_NAMES)),
    }), "utf-8")
