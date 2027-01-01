-- A box-only test set has no masks, so mask metrics do not exist for it.
alter table public.test_sets add column box_only boolean not null default false;
alter table public.test_sets alter column box_only drop default;   -- the backend must always say it
