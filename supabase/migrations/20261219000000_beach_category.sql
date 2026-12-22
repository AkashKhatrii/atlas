-- Beaches and islands become their own category.
alter table public.destinations drop constraint if exists destinations_category_check;
alter table public.destinations
  add constraint destinations_category_check
  check (category in ('city', 'beach', 'nature', 'mountain', 'lake', 'museum', 'landmark', 'viewpoint'));

alter table public.attractions drop constraint if exists attractions_category_check;
alter table public.attractions
  add constraint attractions_category_check
  check (category in ('city', 'beach', 'nature', 'mountain', 'lake', 'museum', 'landmark', 'viewpoint'));
