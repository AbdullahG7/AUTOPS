-- My notes about a model version, shown on its page in the lab.

create table public.model_notes (
  model_version text primary key,          -- file name in the Hugging Face repo, like V3.0.8.4.226/best.pt
  notes         text not null,
  updated_at    timestamptz not null default now()
);

-- Same access rule as the other lab tables: only the backend role.
alter table public.model_notes enable row level security;

grant select, insert, update on public.model_notes to autops_backend;

create policy backend_access on public.model_notes for all to autops_backend using (true) with check (true);
