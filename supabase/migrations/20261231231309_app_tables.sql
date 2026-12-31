-- AUTOPS app tables. Users live in auth.users; profiles holds what the app adds to them.

create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  username   text not null,
  role       text not null default 'user' check (role in ('user', 'admin')),
  avatar_url text,
  created_at timestamptz not null default now()
);

create table public.sessions (
  id               bigint generated always as identity primary key,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  name             text not null,
  model_version    text not null,
  total_instances  integer not null default 0,
  overall_severity text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index sessions_user_id_idx on public.sessions (user_id);

create table public.detections (
  id               bigint generated always as identity primary key,
  session_id       bigint not null references public.sessions (id) on delete cascade,
  image_filename   text not null,
  photo_path       text not null,  -- path in the "photos" bucket
  annotated_path   text,           -- path in the "annotated" bucket; null for rejected images
  results          jsonb not null default '[]',
  total_instances  integer not null default 0,
  model_version    text not null,
  verified         integer not null default 1,
  vehicle_type     text,
  overall_severity text,
  created_at       timestamptz not null default now()
);
create index detections_session_id_idx on public.detections (session_id);

create table public.feedback (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  message    text not null,
  rating     double precision check (rating between 1 and 5),
  created_at timestamptz not null default now()
);
create index feedback_user_id_idx on public.feedback (user_id);

create table public.activity_logs (
  id         bigint generated always as identity primary key,
  user_id    uuid references public.profiles (id) on delete set null,
  action     text not null,
  method     text,
  path       text,
  details    text,
  ip_address text,
  status     integer,
  created_at timestamptz not null default now()
);
create index activity_logs_user_id_idx    on public.activity_logs (user_id);
create index activity_logs_action_idx     on public.activity_logs (action);
create index activity_logs_created_at_idx on public.activity_logs (created_at);

-- One profile per new user. Email sign-up sends "username", Google sends "name".
-- The role is never read from this metadata, because users can write it themselves.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username, avatar_url)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'username', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url'
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
