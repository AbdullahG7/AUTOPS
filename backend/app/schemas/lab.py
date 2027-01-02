from datetime import datetime
from typing import Dict, List, Literal, Optional, Tuple

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.services.yolo_service import CLASS_NAMES, SPECIALIST_FILES

Fraction = Field(ge=0, le=1)


# ── Test sets ──────────────────────────────────────────────────────────────
class TestSetRequest(BaseModel):
    name:        str = Field(min_length=1)
    split:       Literal["val", "test"]
    images_dir:  str = Field(min_length=1)
    labels_path: str = Field(min_length=1)


class FolderEntry(BaseModel):
    name: str
    path: str


class FolderListing(BaseModel):
    """One folder, for picking the photo folder and the labels file of a new test set."""
    path:        str
    parent:      Optional[str]   # None: the top folder the lab may browse
    folders:     List[FolderEntry]
    label_files: List[FolderEntry]   # .json, .yaml and .yml files
    photo_count: int


class TestSetUpdate(BaseModel):
    """Rename a test set or change its split. Give at least one of them."""
    name:  Optional[str] = Field(None, min_length=1)
    split: Optional[Literal["val", "test"]] = None

    @model_validator(mode="after")
    def something_to_change(self):
        if self.name is None and self.split is None:
            raise ValueError("Give a new name or a new split")
        return self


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
    box_only:       bool
    created_at:     datetime


# ── Runs ───────────────────────────────────────────────────────────────────
class SplitRequest(BaseModel):
    """Split a dataset in two at the start of a run: tune on tune_share of the photos, test on the rest."""
    tune_share: float = Field(ge=0.1, le=0.9)
    seed:       int   = Field(ge=0)


class RunRequest(BaseModel):
    """
    A split run (any dataset, with split) tunes on one part and tests on the other: it takes no thresholds.
    Without split, the role of the dataset decides:
    a tune run (val set) finds the thresholds and, with tune_bands, the cascade bands: it takes none.
    A test run (test set) takes typed thresholds and bands, or those of a tune or split run (settings_from_run_id).
    The route checks the combination.
    """
    test_set_id:      int
    model_version:    str
    imgsz:            Optional[int] = Field(None, ge=32, le=2048, multiple_of=32)   # None: the size the model was trained at
    iou:              float = Fraction                      # NMS IoU
    max_det:          int   = Field(ge=1, le=1000)          # boxes per photo
    augment:          bool                                  # test-time augmentation
    half:             bool                                  # fp16
    match_iou:        float = Field(gt=0, lt=1)             # a box with this IoU or more with a label counts as found
    specialist_keep_p: float = Fraction
    tune_bands:       bool = False                                                  # tune run: also tune the cascade bands
    class_thresholds: Optional[Dict[str, float]] = None                             # test run: typed thresholds
    cascade_bands:    Optional[Dict[str, Tuple[float, float]]] = None               # test run: typed bands (None: no cascade)
    settings_from_run_id: Optional[int] = None                                      # test run: the tuned thresholds of this run
    use_cascade:      bool = False                                                  # test its tuned bands too (with settings_from_run_id or split)
    split:            Optional[SplitRequest] = None                                 # a split run

    @field_validator("class_thresholds")
    @classmethod
    def one_threshold_per_class(cls, value):
        if value is not None and (set(value) != set(CLASS_NAMES) or not all(0 <= t <= 1 for t in value.values())):
            raise ValueError("Give one threshold from 0 to 1 for each class")
        return value

    @field_validator("cascade_bands")
    @classmethod
    def one_band_per_specialist(cls, value):
        if value is not None and (set(value) != set(SPECIALIST_FILES) or not all(0 < low < high <= 1 for low, high in value.values())):
            raise ValueError("Give a band for glass_shatter and lamp_broken, with the low end below the high end")
        return value


class RunProgress(BaseModel):
    step:     str
    fraction: float


class RunSummary(BaseModel):
    id:            int
    kind:          Literal["tune", "test", "split"]   # tune on a val set, test on a test set, or both on two parts of one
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
    settings_from_run_id: Optional[int]
    predictions_path:    Optional[str]
    predictions_sha256:  Optional[str]
    started_at:          Optional[datetime]


class LabOptions(BaseModel):
    """What the form for a new run starts with. Typed thresholds and bands start empty."""
    versions:         List[str]
    iou:              float
    max_det:          int
    match_iou:        float
    specialist_keep_p: float


# ── Settings the app uses ──────────────────────────────────────────────────
class AppSettings(BaseModel):
    """What the app runs one model with, copied from a lab run by "Use in app"."""
    model_config = ConfigDict(from_attributes=True)

    model_version:     str
    class_thresholds:  Dict[str, float]
    cascade_bands:     Optional[Dict[str, Tuple[float, float]]]
    specialist_keep_p: float
    imgsz:             int
    iou:               float
    max_det:           int
    augment:           bool
    half:              bool
    source_run_id:     int
    updated_at:        Optional[datetime]


# ── Overlap rule ───────────────────────────────────────────────────────────
class OverlapRow(BaseModel):
    right:     int              # boxes with at least share of them on labels of their class
    wrong:     int              # boxes that are not
    duplicate: int              # boxes mostly under higher-scored boxes of their class (counted as wrong)
    found:     int              # labels with at least share of them under shown boxes
    missed:    int
    precision: Optional[float]  # right / all boxes, None without boxes
    recall:    Optional[float]  # found / all labels, None without labels
    f1:        Optional[float]


class OverlapCounts(BaseModel):
    share:   float
    classes: Dict[str, OverlapRow]
    all:     OverlapRow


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


# ── Models ─────────────────────────────────────────────────────────────────
class ModelVersion(BaseModel):
    version:    str
    downloaded: bool


class ModelRun(RunSummary):
    test_set:       TestSetResponse
    weights_sha256: Optional[str]


class NotesRequest(BaseModel):
    notes: str = Field(max_length=20000)


class NotesResponse(BaseModel):
    notes:      str
    updated_at: Optional[datetime]   # None: no notes yet


class ModelDetails(BaseModel):
    """What the model file says. The training numbers are Ultralytics mAP on val, not COCO AP."""
    version:             str
    architecture:        Optional[str]   # None: not written in the file
    task:                str
    classes:             List[str]
    params_in_file:      int
    params_in_use:       int
    trained_at:          datetime
    ultralytics_version: str
    train_args:          dict
    saved_epoch:         int
    saved_metrics:       Dict[str, float]
    curves:              Dict[str, List[float]]
    sha256:              str
    hub_url:             str
    runs:                List[ModelRun]
    notes:               NotesResponse


# ── Errors ─────────────────────────────────────────────────────────────────
class ErrorItem(BaseModel):
    """A label, or a box of the model (then with a score). bbox is [x, y, width, height] in photo pixels."""
    class_name: str
    bbox:       List[float]
    score:      Optional[float]


class ErrorTile(BaseModel):
    image_id:  int
    file_name: str
    reason:    str
    size:      str
    label:     Optional[ErrorItem]
    box:       Optional[ErrorItem]
    crop:      Tuple[int, int, int, int]   # the part of the photo in the picture: x, y, width, height
    picture:   str                         # data URL


class ErrorPage(BaseModel):
    counts:    Dict[str, int]   # fp, fn, confusion of the class, without the other filters
    reasons:   Dict[str, int]   # with the filters, but for all reasons
    total:     int
    page_size: int
    tiles:     List[ErrorTile]


class DrawnItem(ErrorItem):
    right:    bool              # a found object, or a box that matches a label
    outlines: List[List[Tuple[float, float]]]


class ErrorPhoto(BaseModel):
    file_name: str
    width:     int
    height:    int
    picture:   str
    labels:    List[DrawnItem]
    boxes:     List[DrawnItem]
