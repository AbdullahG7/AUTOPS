-- Tuned settings per model: what the app uses, and the run they came from.
create table public.model_settings (
  model_version    text primary key,
  class_thresholds jsonb not null,
  cascade_bands    jsonb,   -- null: this model runs without the cascade
  source_run_id    bigint not null references public.eval_runs(id),  -- that run can't be deleted
  updated_at       timestamptz not null default now()
);
alter table public.model_settings enable row level security;
create policy backend_access on public.model_settings
  for all to autops_backend using (true) with check (true);
grant select, insert, update, delete on public.model_settings to autops_backend;

-- A test run that uses the tuned settings of an earlier run.
alter table public.eval_runs
  add column settings_from_run_id bigint references public.eval_runs(id);  -- that run can't be deleted

-- Delete and edit in the lab.
grant delete on public.eval_runs, public.test_sets, public.test_set_images to autops_backend;
grant update (name, split) on public.test_sets to autops_backend;
