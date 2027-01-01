from datetime import datetime
from typing import Dict, List, Literal, Optional, Tuple

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.yolo_service import CASCADE_BANDS, CASCADE_MODEL_VERSION, CLASS_CONF_THRESHOLDS

Fraction = Field(ge=0, le=1)


# ── Test sets ──────────────────────────────────────────────────────────────
class TestSetRequest(BaseModel):
    name:        str = Field(min_length=1)
    split:       Literal["val", "test"]
    images_dir:  str = Field(min_length=1)
    labels_path: str = Field(min_length=1)


class TestSetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id:             int
    name:           str
    split:          str
    format:         str
    images_dir:     str
    labels_path:    str
    image_count:    int
    instance_count: int
    class_counts:   Dict[str, int]
    content_sha256: str
    created_at:     datetime


# ── Runs ───────────────────────────────────────────────────────────────────
class RunRequest(BaseModel):
    test_set_id:      int
    model_version:    str
    imgsz:            Optional[int] = Field(None, ge=32, le=2048, multiple_of=32)   # None: the size the model was trained at
    iou:              float = Fraction
    class_thresholds: Dict[str, float]
    cascade_bands:    Optional[Dict[str, Tuple[float, float]]] = None               # None: no cascade

    @field_validator("class_thresholds")
    @classmethod
    def one_threshold_per_class(cls, value):
        if set(value) != set(CLASS_CONF_THRESHOLDS) or not all(0 <= t <= 1 for t in value.values()):
            raise ValueError("Give one threshold from 0 to 1 for each class")
        return value

    @model_validator(mode="after")
    def check_cascade(self):
        if self.cascade_bands is None:
            return self
        if self.model_version != CASCADE_MODEL_VERSION:
            raise ValueError(f"The cascade works only with {CASCADE_MODEL_VERSION}")
        if set(self.cascade_bands) != set(CASCADE_BANDS) or not all(0 < low < high <= 1 for low, high in self.cascade_bands.values()):
            raise ValueError("Give a band for glass_shatter and lamp_broken, with the low end below the high end")
        return self


class RunProgress(BaseModel):
    step:     str
    fraction: float


class RunSummary(BaseModel):
    id:            int
    test_set_id:   int
    model_version: str
    status:        str
    error:         Optional[str]
    settings:      dict
    box_ap:        Optional[float]
    mask_ap:       Optional[float]
    progress:      Optional[RunProgress]
    created_at:    datetime
    finished_at:   Optional[datetime]


class RunResponse(RunSummary):
    test_set:            TestSetResponse
    metrics:             Optional[dict]
    weights_sha256:      Optional[str]
    specialists_sha256:  Optional[Dict[str, str]]
    ultralytics_version: Optional[str]
    git_commit:          Optional[str]
    test_set_sha256:     str
    predictions_path:    Optional[str]
    predictions_sha256:  Optional[str]
    started_at:          Optional[datetime]


class LabOptions(BaseModel):
    """What the form for a new run starts with."""
    versions:         List[str]
    iou:              float
    class_thresholds: Dict[str, float]
    cascade_version:  str
    cascade_bands:    Dict[str, Tuple[float, float]]


# ── Comparison ─────────────────────────────────────────────────────────────
class ComparedRun(BaseModel):
    run_id:                 int
    threshold:              Optional[float]
    tp:                     int
    fp:                     int
    fn:                     int
    precision:              Optional[float]
    recall:                 Optional[float]
    f1:                     Optional[float]
    recall_interval:        Tuple[float, float]
    f1_interval:            Tuple[float, float]
    f1_difference:          float
    f1_difference_interval: Tuple[float, float]
    recall_by_fp:           List[float]
