from sqlalchemy import BigInteger, Boolean, Column, DateTime, Float, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
from app.database import Base


class TestSet(Base):
    """A labelled image folder on the local disk."""
    __tablename__ = "test_sets"

    id             = Column(BigInteger, primary_key=True)
    name           = Column(String,  nullable=False, unique=True)
    split          = Column(String,  nullable=False)   # val | test
    format         = Column(String,  nullable=False)   # coco | yolo
    images_dir     = Column(String,  nullable=False)
    labels_path    = Column(String,  nullable=False)
    image_count    = Column(Integer, nullable=False)
    instance_count = Column(Integer, nullable=False)
    class_counts   = Column(JSONB,   nullable=False)
    content_sha256 = Column(String,  nullable=False)
    box_only       = Column(Boolean, nullable=False)   # the labels have no masks
    created_at     = Column(DateTime(timezone=True), server_default=func.now())

    images = relationship("TestSetImage", cascade="all, delete-orphan", passive_deletes=True)


class TestSetImage(Base):
    __tablename__ = "test_set_images"

    id          = Column(BigInteger, primary_key=True)
    test_set_id = Column(BigInteger, ForeignKey("test_sets.id", ondelete="CASCADE"), nullable=False)
    file_name   = Column(String, nullable=False)
    sha256      = Column(String, nullable=False)


class EvalRun(Base):
    """One model version with one group of settings, evaluated on one test set."""
    __tablename__ = "eval_runs"

    id                  = Column(BigInteger, primary_key=True)
    test_set_id         = Column(BigInteger, ForeignKey("test_sets.id"), nullable=False)
    model_version       = Column(String, nullable=False)
    status              = Column(String, nullable=False, default="queued")   # queued | running | done | failed
    error               = Column(String, nullable=True)
    settings            = Column(JSONB,  nullable=False)
    weights_sha256      = Column(String, nullable=True)
    specialists_sha256  = Column(JSONB(none_as_null=True), nullable=True)
    ultralytics_version = Column(String, nullable=True)
    git_commit          = Column(String, nullable=True)
    test_set_sha256     = Column(String, nullable=False)
    settings_from_run_id = Column(BigInteger, ForeignKey("eval_runs.id"), nullable=True)   # None: the settings were typed in the form
    predictions_path    = Column(String, nullable=True)
    predictions_sha256  = Column(String, nullable=True)
    metrics             = Column(JSONB(none_as_null=True), nullable=True)
    created_at          = Column(DateTime(timezone=True), server_default=func.now())
    started_at          = Column(DateTime(timezone=True), nullable=True)
    finished_at         = Column(DateTime(timezone=True), nullable=True)

    test_set = relationship("TestSet")


class ModelSettings(Base):
    """The settings the app runs one model with: all copied from one finished lab run ("Use in app")."""
    __tablename__ = "model_settings"

    model_version     = Column(String, primary_key=True)
    class_thresholds  = Column(JSONB,  nullable=False)
    cascade_bands     = Column(JSONB(none_as_null=True), nullable=True)   # None: this model runs without the cascade
    specialist_keep_p = Column(Float,   nullable=False)
    imgsz             = Column(Integer, nullable=False)
    iou               = Column(Float,   nullable=False)   # NMS IoU
    max_det           = Column(Integer, nullable=False)
    augment           = Column(Boolean, nullable=False)
    half              = Column(Boolean, nullable=False)   # fp16
    source_run_id     = Column(BigInteger, ForeignKey("eval_runs.id"), nullable=False)
    updated_at       = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class ModelNotes(Base):
    """My notes about one model version."""
    __tablename__ = "model_notes"

    model_version = Column(String, primary_key=True)
    notes         = Column(String, nullable=False)
    updated_at    = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
