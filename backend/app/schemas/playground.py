from pydantic import BaseModel
from typing import Dict, List, Optional, Tuple


# ── Cascade verdict (lamp_broken / glass_shatter boxes on V3.0.8.4.226) ────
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
    version:    str
    imgsz:      int
    cascade:    bool        # this model has the specialist cascade
    detections: List[RawDetection]


class PlaygroundResponse(BaseModel):
    width:             int
    height:            int
    min_conf:          float
    class_thresholds:  Dict[str, float]
    cascade_bands:     Dict[str, Tuple[float, float]]
    specialist_keep_p: float
    models:            List[PlaygroundModel]
