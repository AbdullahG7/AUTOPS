-- The app runs a model with every setting of the lab run its thresholds came from, not only the thresholds.
alter table public.model_settings
  add column specialist_keep_p double precision not null,
  add column imgsz             integer          not null,
  add column iou               double precision not null,   -- NMS IoU
  add column max_det           integer          not null,
  add column augment           boolean          not null,
  add column half              boolean          not null;   -- fp16
