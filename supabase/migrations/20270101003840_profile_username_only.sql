-- Sign-up is by email only, so the profile takes its name from "username" alone.
-- The role is never read from this metadata, because users can write it themselves.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, username)
  values (new.id, new.raw_user_meta_data ->> 'username');
  return new;
end;
$$;
