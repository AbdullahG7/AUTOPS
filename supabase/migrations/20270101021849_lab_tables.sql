-- Lab tables: test sets on the local disk, and evaluation runs on them.
-- Photos, ground truth and raw predictions stay on the local disk. The database keeps paths, hashes and metrics.

create table public.test_sets (
  id             bigint generated always as identity primary key,
  name           text not null unique,
  split          text not null check (split in ('val', 'test')),     -- thresholds may be tuned on val only
  format         text not null check (format in ('coco', 'yolo')),
  images_dir     text not null,
  labels_path    text not null,           -- COCO json, or the data.yaml of a YOLO-seg dataset
  image_count    integer not null,
  instance_count integer not null,
  class_counts   jsonb not null,          -- labelled instances per class
  content_sha256 text not null,           -- hash over all photo hashes and the ground truth
  created_at     timestamptz not null default now()
);

create table public.test_set_images (
  id          bigint generated always as identity primary key,
  test_set_id bigint not null references public.test_sets (id) on delete cascade,
  file_name   text not null,
  sha256      text not null,
  unique (test_set_id, file_name)
);

create table public.eval_runs (
  id                  bigint generated always as identity primary key,
  test_set_id         bigint not null references public.test_sets (id),
  model_version       text not null,
  status              text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  error               text,
  settings            jsonb not null,     -- image size, conf, IoU, batch, thresholds, cascade bands
  weights_sha256      text,
  specialists_sha256  jsonb,              -- only when the cascade is on
  ultralytics_version text,
  git_commit          text,               -- ends in -dirty when the code had uncommitted changes
  test_set_sha256     text not null,      -- content_sha256 of the test set
  predictions_path    text,
  predictions_sha256  text,
  metrics             jsonb,
  created_at          timestamptz not null default now(),
  started_at          timestamptz,
  finished_at         timestamptz
);
create index eval_runs_test_set_id_idx on public.eval_runs (test_set_id);

-- Same access rule as the app tables: only the backend role.
alter table public.test_sets       enable row level security;
alter table public.test_set_images enable row level security;
alter table public.eval_runs       enable row level security;

grant select, insert         on public.test_sets       to autops_backend;
grant select, insert         on public.test_set_images to autops_backend;
grant select, insert, update on public.eval_runs       to autops_backend;

create policy backend_access on public.test_sets       for all to autops_backend using (true) with check (true);
create policy backend_access on public.test_set_images for all to autops_backend using (true) with check (true);
create policy backend_access on public.eval_runs       for all to autops_backend using (true) with check (true);
