"""
app_settings_service.py
-----------------------
The settings the app and the playground run each model with.
"Use in app" copies them from one finished lab run: the thresholds and bands the run measured its numbers at,
and the detection settings those thresholds hold with. A model without them does not run.
"""

from sqlalchemy.orm import Session as DBSession

from app.models.lab import EvalRun, ModelSettings
from app.services import metrics_service as metrics

DETECTION = ("specialist_keep_p", "imgsz", "iou", "max_det", "augment", "half")   # copied from the run's settings


class NoSettings(LookupError):
    """The model has no settings yet."""


def for_model(db: DBSession, version: str) -> dict:
    """The settings of one model, in the same shape as the settings of a run."""
    row = db.get(ModelSettings, version)
    if row is None:
        raise NoSettings(f"{version.replace('/best.pt', '')} has no app settings yet. Open a finished lab run of it and press Use in app")
    return {name: getattr(row, name) for name in ("class_thresholds", "cascade_bands", *DETECTION, "source_run_id")}


def use_run(db: DBSession, run: EvalRun) -> ModelSettings:
    """Make the app run the run's model with the run's settings. Refuses a run that is not finished."""
    if run.status != "done":
        raise ValueError("Only a finished run can give its settings to the app")
    row = db.get(ModelSettings, run.model_version) or ModelSettings(model_version=run.model_version)
    for name, value in {**metrics.applied_thresholds(run.settings, run.metrics["tuned"]), **{k: run.settings[k] for k in DETECTION}}.items():
        setattr(row, name, value)
    row.source_run_id = run.id
    db.add(row)
    db.commit()
    return row
