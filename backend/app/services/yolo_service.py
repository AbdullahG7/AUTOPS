from huggingface_hub import hf_hub_download, list_repo_files, try_to_load_from_cache
from ultralytics import YOLO
from ultralytics.utils.ops import scale_masks
from sklearn.metrics.pairwise import cosine_similarity
from dotenv import load_dotenv
import torchvision.models as models
import torchvision.transforms as transforms
from pathlib import Path
import numpy as np
import base64
import gc
import json
import warnings
import torch
import cv2
import os

# ── Load .env ─────────────────────────────────
load_dotenv()

HF_REPO_ID      = os.getenv("HF_REPO_ID",      "abdullahg7/AUTOPS-yolo_models")
MODEL_VERSION   = os.getenv("MODEL_VERSION",   "V3.0.8.4.226/best.pt")
MODEL_CACHE_DIR = os.getenv("MODEL_CACHE_DIR", "./weights")
CONF_THRESHOLD  = float(os.getenv("CONF_THRESHOLD", 0.35))
IOU_THRESHOLD   = float(os.getenv("IOU_THRESHOLD",  0.45))
DEVICE_ENV      = os.getenv("DEVICE", "0")
DEVICE          = "cpu" if DEVICE_ENV == "cpu" else int(DEVICE_ENV)

# ── Car Re-identification threshold ───────────
SIMILARITY_THRESHOLD = 0.75

# ── Damage class names ────────────────────────
CLASS_NAMES = [
    "dent", "scratch", "crack",
    "glass_shatter", "lamp_broken", "tire_flat"
]

# ── Damage class colors (R, G, B) ─────────────
CLASS_COLORS = {
    "dent":          (255, 99,  71),
    "scratch":       (30,  144, 255),
    "crack":         (50,  205, 50),
    "glass_shatter": (148, 0,   211),
    "lamp_broken":   (255, 215, 0),
    "tire_flat":     (255, 69,  0),
}

# ── Severity Config ───────────────────────────
# Damage type severity weights (higher = more severe)
DAMAGE_WEIGHTS = {
    "crack":         1.0,
    "glass_shatter": 0.95,
    "dent":          0.75,
    "lamp_broken":   0.70,
    "scratch":       0.50,
    "tire_flat":     0.85,
}

# ── Per-class confidence thresholds ───────────
CLASS_CONF_THRESHOLDS = {
    "glass_shatter": 0.45,   # tuned on CarDD val (Dec 2026): F1 0.981 -> 0.993
    "lamp_broken":   0.50,   # tuned on CarDD val (Dec 2026): F1 0.851 -> 0.862
    "dent":          0.45,   # raised: door handle confusion
    "scratch":       0.35,
    "crack":         0.35,
    "tire_flat":     0.65,
}

# ── Specialist cascade (V3.0.8.4.226 only) ────
# lamp_broken / glass_shatter boxes with t_low <= conf < t_high are checked by a
# YOLO26n-cls specialist. Bands tuned on CarDD val (runs/cascade/cascade_val.json).
CASCADE_MODEL_VERSION = "V3.0.8.4.226/best.pt"
CASCADE_BANDS = {
    "glass_shatter": (0.05, 0.35),
    "lamp_broken":   (0.30, 0.65),
}
SPECIALIST_FILES = {
    "glass_shatter": "specialists/glass_shatter/best.pt",
    "lamp_broken":   "specialists/lamp_broken/best.pt",
}
SPECIALIST_IMGSZ  = 224
SPECIALIST_MARGIN = 0.2    # context added on each side of the box
SPECIALIST_KEEP_P = 0.5

# ── Playground ────────────────────────────────
# Models shown side by side. Each runs once at PLAYGROUND_CONF (the bottom of the lowest
# cascade band). The page then filters the raw boxes, so moving a slider runs no model.
PLAYGROUND_VERSIONS = ["V3.0.8.4.226/best.pt", "V2.8.4.226/best.pt", "V2.8.0.196/best.pt"]
PLAYGROUND_CONF     = min(t_low for t_low, _ in CASCADE_BANDS.values())

# ── Singleton model instances ─────────────────
_damage_models = {}    # version -> YOLO (our fine-tuned CarDD models)
_specialists  = None   # class name -> (YOLO classifier, index of that class)
_feature_model = None  # ResNet for re-identification
_transform    = None   # image transform for ResNet


# ─────────────────────────────────────────────
# Model Loading
# ─────────────────────────────────────────────

def weights_path(filename: str) -> str:
    """Download (or reuse the cached) weights file from the Hugging Face repo."""
    return hf_hub_download(repo_id=HF_REPO_ID, filename=filename, cache_dir=MODEL_CACHE_DIR)


def _load_model_file(version: str) -> YOLO:
    path = weights_path(version)
    warnings.filterwarnings("ignore", category=FutureWarning)
    model = YOLO(path)
    if model.task != "segment":
        raise ValueError(f"{version} is a '{model.task}' model. AUTOPS needs a segmentation model.")
    return model


def load_damage_model(version: str) -> YOLO:
    """Load a damage model version once and keep it in memory."""
    if version not in _damage_models:
        print(f"📦 Loading damage model: {HF_REPO_ID}/{version}")
        _damage_models[version] = _load_model_file(version)
        print(f"✅ Damage model ready: {version} (imgsz {_train_imgsz(_damage_models[version])})")
    return _damage_models[version]


def _train_imgsz(model: YOLO) -> int:
    """The image size the model was trained at. Inference uses the same size."""
    return int(model.ckpt["train_args"]["imgsz"])


def load_specialists() -> dict:
    """Load the lamp_broken / glass_shatter specialists (YOLO26n-cls) used by the cascade."""
    global _specialists
    if _specialists is not None:
        return _specialists

    specialists = {}
    for class_name, filename in SPECIALIST_FILES.items():
        model = YOLO(weights_path(filename))
        if model.task != "classify":
            raise ValueError(f"{filename} is a '{model.task}' model. A specialist must be a classifier.")
        index = [i for i, n in model.names.items() if n == class_name]
        if len(index) != 1:
            raise ValueError(f"{filename} has no class '{class_name}': {model.names}")
        specialists[class_name] = (model, index[0])
    _specialists = specialists
    print(f"✅ Specialists ready: {', '.join(specialists)}")
    return _specialists


def load_feature_model():
    """Load ResNet18 for car re-identification feature extraction."""
    global _feature_model, _transform
    if _feature_model is not None:
        return _feature_model, _transform

    print("📥 Loading ResNet18 for car re-identification...")
    _feature_model = models.resnet18(weights=models.ResNet18_Weights.DEFAULT)
    # Remove final classification layer — we want features only
    _feature_model = torch.nn.Sequential(*list(_feature_model.children())[:-1])
    _feature_model.eval()

    _transform = transforms.Compose([
        transforms.ToPILImage(),
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize(
            mean=[0.485, 0.456, 0.406],
            std= [0.229, 0.224, 0.225]
        ),
    ])
    print("✅ Re-identification model ready!")
    return _feature_model, _transform


def load_model():
    """Load all models at startup."""
    load_damage_model(MODEL_VERSION)
    load_specialists()
    load_feature_model()


# ─────────────────────────────────────────────
# Stage 2 — Car Re-identification
# ─────────────────────────────────────────────

def extract_features(img: np.ndarray) -> np.ndarray:
    """Extract visual feature vector from image using ResNet18."""
    feature_model, transform = load_feature_model()

    # Convert BGR to RGB
    img_rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    tensor  = transform(img_rgb).unsqueeze(0)

    with torch.no_grad():
        features = feature_model(tensor)

    return features.squeeze().numpy().flatten()


def extract_dominant_color(img: np.ndarray) -> np.ndarray:
    """Extract dominant color of the car using color histogram."""
    img_rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    # Resize for speed
    small   = cv2.resize(img_rgb, (64, 64))
    # Calculate mean color in HSV space
    img_hsv = cv2.cvtColor(small, cv2.COLOR_RGB2HSV)
    mean_color = np.mean(img_hsv.reshape(-1, 3), axis=0)
    return mean_color


def group_images_by_car(images: list) -> dict:
    """
    Group images that show the same car using feature similarity.

    Returns:
        dict with groups of same-car images and rejected images
    """
    if len(images) == 1:
        return {
            "groups":   [{"images": [images[0]], "representative": 0}],
            "rejected": []
        }

    # Extract features for all images
    features     = []
    color_vectors = []
    for img_data in images:
        feat  = extract_features(img_data["img"])
        color = extract_dominant_color(img_data["img"])
        features.append(feat)
        color_vectors.append(color)

    features      = np.array(features)
    color_vectors = np.array(color_vectors)

    # Normalize features
    norms    = np.linalg.norm(features, axis=1, keepdims=True)
    features = features / (norms + 1e-8)

    # Calculate pairwise cosine similarity
    sim_matrix = cosine_similarity(features)

    # Group images by similarity
    n       = len(images)
    visited = [False] * n
    groups  = []

    # Group images using union-find for transitive grouping
    n = len(images)
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(x, y):
        px, py = find(x), find(y)
        if px != py:
            parent[px] = py

    for i in range(n):
        for j in range(i + 1, n):
            if sim_matrix[i][j] >= SIMILARITY_THRESHOLD:
                union(i, j)

    # Build groups from union-find result
    from collections import defaultdict
    group_map = defaultdict(list)
    for i in range(n):
        group_map[find(i)].append(i)

    groups = list(group_map.values())

    # Build result
    result_groups = []
    for group in groups:
        result_groups.append({
            "images":          [images[idx] for idx in group],
            "representative":  group[0],
            "size":            len(group)
        })

    return {
        "groups":   result_groups,
        "rejected": []
    }


# ─────────────────────────────────────────────
# Stage 3 — Severity Scoring
# ─────────────────────────────────────────────

def calculate_severity(
    confidence: float,
    bbox:       list,
    img_shape:  tuple,
    class_name: str
) -> dict:
    """
    Calculate damage severity based on:
    - Confidence score
    - Bounding box area relative to image
    - Damage type weight
    """
    img_h, img_w = img_shape[:2]
    img_area     = img_w * img_h

    # Bounding box area ratio
    x1, y1, x2, y2 = bbox
    box_area  = (x2 - x1) * (y2 - y1)
    area_ratio = box_area / img_area

    # Damage type weight
    type_weight = DAMAGE_WEIGHTS.get(class_name, 0.7)

    # Severity score (0-1)
    score = (confidence * 0.4) + (area_ratio * 0.3) + (type_weight * 0.3)
    score = min(1.0, score)

    # Map to label
    if score < 0.35:
        label = "Minor"
        color = "#22c55e"    # green
    elif score < 0.65:
        label = "Moderate"
        color = "#f59e0b"    # yellow
    else:
        label = "Severe"
        color = "#ef4444"    # red

    return {
        "score": round(score, 4),
        "label": label,
        "color": color
    }


# ─────────────────────────────────────────────
# Specialist Cascade
# ─────────────────────────────────────────────

def _cascade_active(version: str) -> bool:
    """The bands were tuned on V3.0.8.4.226's scores, so the cascade runs only with that model."""
    return version == CASCADE_MODEL_VERSION


def _predict_conf(version: str) -> float:
    """Lowest score the detector must return: the lowest cascade band reaches below CONF_THRESHOLD."""
    if _cascade_active(version):
        return min(CONF_THRESHOLD, min(t_low for t_low, _ in CASCADE_BANDS.values()))
    return CONF_THRESHOLD


def _crop_for_specialist(img: np.ndarray, bbox: list) -> np.ndarray:
    """Box plus SPECIALIST_MARGIN context, clipped to the image, padded to a grey square (as in training)."""
    h, w = img.shape[:2]
    x1, y1, x2, y2 = bbox
    mx, my = (x2 - x1) * SPECIALIST_MARGIN, (y2 - y1) * SPECIALIST_MARGIN
    x1 = min(w - 1, max(0, int(x1 - mx)))
    y1 = min(h - 1, max(0, int(y1 - my)))
    x2 = max(x1 + 1, min(w, int(np.ceil(x2 + mx))))
    y2 = max(y1 + 1, min(h, int(np.ceil(y2 + my))))
    crop   = img[y1:y2, x1:x2]
    side   = max(crop.shape[:2])
    square = np.full((side, side, 3), 114, dtype=np.uint8)
    oy, ox = (side - crop.shape[0]) // 2, (side - crop.shape[1]) // 2
    square[oy:oy + crop.shape[0], ox:ox + crop.shape[1]] = crop
    return square


def specialist_p(class_name: str, img: np.ndarray, bbox: list) -> tuple:
    """(p, crop): how sure the specialist is that the damage in this box is real, and the crop it judged."""
    model, index = load_specialists()[class_name]
    crop  = _crop_for_specialist(img, bbox)
    probs = model.predict(crop, imgsz=SPECIALIST_IMGSZ, device=DEVICE, verbose=False)[0].probs
    return float(probs.data[index]), crop


def _cascade_decision(class_name: str, confidence: float, img: np.ndarray, bbox: list) -> dict:
    """Cascade verdict for a lamp_broken / glass_shatter box. p and crop are None outside the band."""
    t_low, t_high = CASCADE_BANDS[class_name]
    if not t_low <= confidence < t_high:
        return {"keep": confidence >= t_high, "p": None, "crop": None}
    p, crop = specialist_p(class_name, img, bbox)
    return {"keep": p >= SPECIALIST_KEEP_P, "p": p, "crop": crop}


def _keep_detection(version: str, class_name: str, confidence: float, img: np.ndarray, bbox: list) -> bool:
    """Per-class threshold, or the specialist cascade for lamp_broken / glass_shatter on V3.0.8.4.226."""
    if _cascade_active(version) and class_name in CASCADE_BANDS:
        return _cascade_decision(class_name, confidence, img, bbox)["keep"]
    return confidence >= CLASS_CONF_THRESHOLDS.get(class_name, CONF_THRESHOLD)


# ─────────────────────────────────────────────
# Core Inference
# ─────────────────────────────────────────────

def _decode_photo(image_bytes: bytes, filename: str) -> np.ndarray:
    img = cv2.imdecode(np.frombuffer(image_bytes, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise ValueError(f"Could not decode image: {filename}")
    return img


def _predict(version: str, img: np.ndarray, conf: float):
    """Run one damage model on one photo, at the image size it was trained at."""
    model = load_damage_model(version)
    return model.predict(
        source  = img,
        imgsz   = _train_imgsz(model),
        conf    = conf,
        iou     = IOU_THRESHOLD,
        device  = DEVICE,
        verbose = False
    )[0]


def _photo_mask(mask: torch.Tensor, img_shape: tuple) -> np.ndarray:
    """Binary mask in photo pixels. The model's mask includes the grey padding, scale_masks removes it."""
    scaled = scale_masks(mask[None, None].float(), img_shape[:2])[0, 0]
    return (scaled > 0.5).cpu().numpy().astype(np.uint8)


def _mask_contours(binary_mask: np.ndarray) -> list:
    """Outer outlines of a binary mask, in photo pixels."""
    contours, _ = cv2.findContours(binary_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    return list(contours)


def run_inference(image_bytes: bytes, filename: str) -> dict:
    """
    Full pipeline:
    1. Run damage detection
    2. Calculate severity scores
    """
    img = _decode_photo(image_bytes, filename)

    # ── Stage 2: Damage Detection ──────────────
    version = MODEL_VERSION
    results = _predict(version, img, _predict_conf(version))

    # ── Stage 3: Parse + Severity Scoring ──────
    detections = []
    overlay    = img.copy()   # separate layer for mask fills
    clean      = img.copy()   # undrawn photo for specialist crops (img gets masks and labels)

    boxes = results.boxes
    masks = results.masks     # segmentation masks, one per box (None when there are no boxes)

    if boxes is not None:
        for i, box in enumerate(boxes):

            class_id   = int(box.cls)
            class_name = CLASS_NAMES[class_id]
            confidence = float(box.conf)

            # ── Per-class threshold / specialist cascade ────
            if not _keep_detection(version, class_name, confidence, clean, box.xyxy[0].tolist()):
                continue

            x1, y1, x2, y2 = box.xyxy[0].tolist()
            bbox            = [round(x1,2), round(y1,2), round(x2,2), round(y2,2)]
            color           = CLASS_COLORS[class_name][::-1]   # OpenCV draws in BGR

            severity = calculate_severity(
                confidence = confidence,
                bbox       = bbox,
                img_shape  = img.shape,
                class_name = class_name
            )

            detections.append({
                "class_id":        class_id,
                "class_name":      class_name,
                "confidence":      round(confidence, 4),
                "bbox":            bbox,
                "severity_label":  severity["label"],
                "severity_score":  severity["score"],
                "severity_color":  severity["color"],
            })

            # ── Draw mask overlay ──────────────────────────────────────────
            binary_mask = _photo_mask(masks.data[i], img.shape)
            overlay[binary_mask == 1] = color
            cv2.drawContours(img, _mask_contours(binary_mask), -1, color, 2)

            # ── Draw label ────────────────────────────────────────────────
            label     = f"{class_name} {confidence:.2f} [{severity['label']}]"
            label_x   = int(x1)
            label_y   = max(int(y1) - 8, 15)

            # Background rectangle for readability
            (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.45, 1)
            cv2.rectangle(img,
                         (label_x, label_y - th - 4),
                         (label_x + tw + 4, label_y + 2),
                         color, -1)

            # White text on colored background
            cv2.putText(img, label,
                       (label_x + 2, label_y - 2),
                       cv2.FONT_HERSHEY_SIMPLEX,
                       0.45, (255, 255, 255), 1)

    # ── Blend mask overlay with original image (50% opacity) ──────────────
    cv2.addWeighted(overlay, 0.4, img, 0.6, 0, img)

    # ── Overall Severity ───────────────────────
    overall_severity = _calculate_overall_severity(detections)

    return {
        "filename":         filename,
        "verified":         True,
        "vehicle_type":     None,
        "rejection_reason": None,
        "total_instances":  len(detections),
        "detections":       detections,
        "annotated_jpeg":   _encode_image(img),
        "overall_severity": overall_severity
    }


def run_playground(image_bytes: bytes, filename: str) -> dict:
    """Raw boxes of every playground model on one photo, plus the settings the page filters them with."""
    img = _decode_photo(image_bytes, filename)
    return {
        "width":             img.shape[1],
        "height":            img.shape[0],
        "min_conf":          PLAYGROUND_CONF,
        "class_thresholds":  CLASS_CONF_THRESHOLDS,
        "cascade_bands":     CASCADE_BANDS,
        "specialist_keep_p": SPECIALIST_KEEP_P,
        "models":            [_raw_detections(version, img) for version in PLAYGROUND_VERSIONS],
    }


def _raw_detections(version: str, img: np.ndarray) -> dict:
    """All boxes of one model above PLAYGROUND_CONF, with mask outlines and cascade verdicts."""
    results = _predict(version, img, PLAYGROUND_CONF)
    cascade = _cascade_active(version)

    detections = []
    for i, box in enumerate(results.boxes):
        class_name = CLASS_NAMES[int(box.cls)]
        confidence = float(box.conf)
        bbox       = box.xyxy[0].tolist()
        verdict    = None
        if cascade and class_name in CASCADE_BANDS:
            verdict = _cascade_decision(class_name, confidence, img, bbox)
            if verdict["crop"] is not None:
                verdict["crop"] = _specialist_view(verdict["crop"])
        detections.append({
            "class_name": class_name,
            "confidence": confidence,   # not rounded: the page compares it with the thresholds
            "bbox":       bbox,
            "outlines":   [c.reshape(-1, 2).tolist() for c in _mask_contours(_photo_mask(results.masks.data[i], img.shape))],
            "cascade":    verdict,
        })

    return {
        "version":    version,
        "imgsz":      _train_imgsz(load_damage_model(version)),
        "cascade":    cascade,
        "detections": detections,
    }


def _specialist_view(crop: np.ndarray) -> str:
    """The judged crop at the specialist's input size, as a data URL for the page."""
    small = cv2.resize(crop, (SPECIALIST_IMGSZ, SPECIALIST_IMGSZ), interpolation=cv2.INTER_AREA)
    return "data:image/jpeg;base64," + base64.b64encode(_encode_image(small)).decode()


def run_batch_inference(images_data: list) -> dict:
    """
    Multi-angle pipeline:
    1. Decode images (undecodable files are rejected)
    2. Group images by car identity
    3. Run damage detection on each group
    4. Aggregate results per car
    """
    verified   = []
    rejected   = []

    # Stage 1 — Decode all images
    for item in images_data:
        np_arr = np.frombuffer(item["bytes"], np.uint8)
        img    = cv2.imdecode(np_arr, cv2.IMREAD_COLOR)

        if img is None:
            rejected.append({
                "filename": item["filename"],
                "reason":   "Could not decode image",
                "photo":    item["bytes"],
            })
            continue

        verified.append({
            "filename": item["filename"],
            "bytes":    item["bytes"],
            "img":      img,
        })

    if not verified:
        return {
            "total_images":    len(images_data),
            "verified_images": 0,
            "rejected_images": rejected,
            "car_groups":      [],
            "total_instances": 0
        }

    # Stage 2 — Group by car identity
    grouping = group_images_by_car(verified)

    # Stage 3 — Run damage detection per group
    car_groups = []
    total_instances = 0

    for group in grouping["groups"]:
        group_results   = []
        group_detections = []

        for img_data in group["images"]:
            result = run_inference(img_data["bytes"], img_data["filename"])
            result["photo"] = img_data["bytes"]
            group_results.append(result)
            group_detections.extend(result["detections"])
            total_instances += result["total_instances"]

        # Aggregate detections across all angles
        aggregated = _aggregate_detections(group_detections)

        car_groups.append({
            "vehicle_type":        None,
            "image_count":         len(group["images"]),
            "images":              group_results,
            "aggregated_damage":   aggregated,
            "total_instances":     len(group_detections),
            "overall_severity":    _calculate_overall_severity(group_detections)
        })

    return {
        "total_images":    len(images_data),
        "verified_images": len(verified),
        "rejected_images": rejected,
        "car_groups":      car_groups,
        "total_instances": total_instances
    }


# ─────────────────────────────────────────────
# Test Sets (lab)
# ─────────────────────────────────────────────

def predict_test_set(version: str, data_yaml: Path, imgsz: int | None, conf: float, iou: float, batch: int,
                     max_det: int, augment: bool, half: bool, out_dir: Path, on_progress) -> dict:
    """
    Raw predictions of one model on a whole test set, through Ultralytics val.
    val prepares the photos and masks differently from predict, and the known CarDD numbers come from val.
    imgsz None means the image size the model was trained at.
    """
    model = _load_model_file(version)   # its own copy, because val changes the model
    imgsz = imgsz or _train_imgsz(model)
    seen  = []
    model.add_callback("on_val_batch_end", lambda v: on_progress((v.batch_i + 1) / len(v.dataloader)))
    model.add_callback("on_val_end",       lambda v: seen.append(v.seen))
    model.val(
        data      = str(data_yaml),
        split     = "val",
        imgsz     = imgsz,
        batch     = batch,
        conf      = conf,
        iou       = iou,
        max_det   = max_det,
        augment   = augment,   # test-time augmentation
        quantize  = 16 if half else None,   # fp16 or fp32 (Ultralytics 8.4 replaced half with quantize)
        device    = DEVICE,
        workers   = 0,
        save_json = True,
        plots     = False,
        verbose   = False,
        project   = str(out_dir),
        name      = "val",
    )
    predictions = json.loads((out_dir / "val" / "predictions.json").read_text("utf-8"))
    return {"predictions": predictions, "imgsz": imgsz, "images_read": seen[0]}


def free_gpu_memory() -> None:
    """Give the memory of a finished val back. The models for detection stay loaded."""
    gc.collect()
    torch.cuda.empty_cache()


# ─────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────

def _encode_image(img: np.ndarray) -> bytes:
    """Encode image as JPEG."""
    _, buffer = cv2.imencode(".jpg", img)
    return buffer.tobytes()


def _calculate_overall_severity(detections: list) -> dict:
    """Calculate overall severity from all detections."""
    if not detections:
        return {
            "label": "None",
            "score": 0.0,
            "color": "#64748b"
        }

    avg_score = np.mean([d["severity_score"] for d in detections])

    if avg_score < 0.35:
        label = "Minor"
        color = "#22c55e"
    elif avg_score < 0.65:
        label = "Moderate"
        color = "#f59e0b"
    else:
        label = "Severe"
        color = "#ef4444"

    return {
        "label": label,
        "score": round(float(avg_score), 4),
        "color": color
    }


def _aggregate_detections(detections: list) -> list:
    """
    Aggregate detections across multiple images of the same car.
    Groups by damage class and keeps the most severe instance of each.
    """
    if not detections:
        return []

    # Group by class name
    by_class = {}
    for det in detections:
        cls = det["class_name"]
        if cls not in by_class:
            by_class[cls] = []
        by_class[cls].append(det)

    # Keep most severe instance of each class
    aggregated = []
    for cls, dets in by_class.items():
        most_severe = max(dets, key=lambda x: x["severity_score"])
        aggregated.append({
            "class_name":      cls,
            "count":           len(dets),
            "severity_label":  most_severe["severity_label"],
            "severity_score":  most_severe["severity_score"],
            "severity_color":  most_severe["severity_color"],
            "max_confidence":  max(d["confidence"] for d in dets)
        })

    # Sort by severity score descending
    aggregated.sort(key=lambda x: x["severity_score"], reverse=True)
    return aggregated

# ── Model management (called by admin routes) ──────────────────────────────
def get_active_version() -> str:
    return MODEL_VERSION


def is_downloaded(version: str) -> bool:
    return isinstance(try_to_load_from_cache(HF_REPO_ID, version, cache_dir=MODEL_CACHE_DIR), str)


def list_model_versions() -> list[dict]:
    """All model versions in the Hugging Face repo, newest first, with download status."""
    files    = list_repo_files(HF_REPO_ID)
    versions = sorted((f for f in files if f.endswith("/best.pt") and not f.startswith("specialists/")), reverse=True)
    return [
        {
            "version":    v,
            "downloaded": is_downloaded(v),
        }
        for v in versions
    ]


def download_model_version(version: str) -> None:
    weights_path(version)


def switch_model_version(version: str) -> None:
    """Load a downloaded version and make it active. The old model stays active if loading fails."""
    global MODEL_VERSION
    load_damage_model(version)
    MODEL_VERSION = version
    print(f"✅ Model switched to {version}")
