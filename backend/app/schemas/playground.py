from pydantic import BaseModel
from typing import Dict, List, Optional, Tuple


# ── Cascade verdict (boxes of a class with a cascade band) ────
class CascadeVerdict(BaseModel):
    keep: bool
    p:    Optional[float]   # None: the box is outside the band, no specialist ran
    crop: Optional[str]     # data URL of the crop the specialist judged


class RawDetection(BaseModel):
    class_name: str
    confidence: float
    bbox:       List[float]
    outlines:   List[List[Tuple[int, int]]]   # mask outlines in photo pixels
    cascade:    Optional[CascadeVerdict]


class PlaygroundModel(BaseModel):
    """One model, its raw boxes, and the app settings the page filters them with (from lab run source_run_id)."""
    version:           str
    min_conf:          float                                    # the raw boxes start here
    class_thresholds:  Dict[str, float]
    cascade_bands:     Optional[Dict[str, Tuple[float, float]]]  # None: this model has no cascade
    specialist_keep_p: float
    imgsz:             int
    iou:               float
    max_det:           int
    augment:           bool
    half:              bool
    source_run_id:     int
    detections:        List[RawDetection]


class PlaygroundResponse(BaseModel):
    width:  int
    height: int
    models: List[PlaygroundModel]
