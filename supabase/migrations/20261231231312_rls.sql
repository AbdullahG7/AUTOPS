-- The public API (anon, authenticated) gets no access to any table in public.
-- Only the backend reads and writes rows, with its own role.

alter table public.profiles      enable row level security;
alter table public.sessions      enable row level security;
alter table public.detections    enable row level security;
alter table public.feedback      enable row level security;
alter table public.activity_logs enable row level security;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- Same rule for tables created later.
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;

-- The password is set by hand in the SQL Editor, never in a migration.
create role autops_backend with login nobypassrls;

grant usage on schema public to autops_backend;
grant select                         on public.profiles      to autops_backend;
grant select, insert, update, delete on public.sessions      to autops_backend;
grant select, insert, update, delete on public.detections    to autops_backend;
grant select, insert                 on public.feedback      to autops_backend;
grant select, insert                 on public.activity_logs to autops_backend;

create policy backend_access on public.profiles      for all to autops_backend using (true) with check (true);
create policy backend_access on public.sessions      for all to autops_backend using (true) with check (true);
create policy backend_access on public.detections    for all to autops_backend using (true) with check (true);
create policy backend_access on public.feedback      for all to autops_backend using (true) with check (true);
create policy backend_access on public.activity_logs for all to autops_backend using (true) with check (true);
