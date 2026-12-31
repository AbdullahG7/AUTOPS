-- Private buckets. There are no policies on storage.objects, so only the backend's secret key can read or write.
insert into storage.buckets (id, name, public) values
  ('photos',    'photos',    false),
  ('annotated', 'annotated', false);
