-- ATLAS schema: catalogue (public read), itineraries (owner-only via RLS).
-- All primary keys are UUIDs; locations are PostGIS geography(Point, 4326).

create extension if not exists postgis with schema extensions;

-- ─── Catalogue ──────────────────────────────────────────────────────────────

create table public.countries (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-Z]{2}$'),
  slug text not null unique,
  name text not null,
  currency text not null,
  status text not null default 'coming-soon' check (status in ('live', 'coming-soon')),
  center extensions.geography(Point, 4326) not null,
  bbox double precision[] not null check (array_length(bbox, 1) = 4),
  default_zoom numeric(4, 2) not null default 5.5
);

create table public.destinations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{1,80}$'),
  country_id uuid not null references public.countries (id) on delete restrict,
  name text not null,
  local_name text,
  category text not null check (category in ('city', 'nature', 'mountain', 'lake', 'museum', 'landmark', 'viewpoint')),
  settlement_type text check (settlement_type in ('city', 'town', 'village')),
  region text not null,
  location extensions.geography(Point, 4326) not null,
  summary text not null,
  highlights text[] not null default '{}',
  recommended_duration jsonb not null,
  best_season jsonb not null,
  getting_there text[] not null default '{}',
  tips text[] not null default '{}',
  admission jsonb not null default '[]',
  -- Editorial price guidance; every entry carries its own confidence ("estimate" unless verified).
  costs jsonb,
  transit_stop text,
  popularity integer not null default 0,
  editorial_priority smallint not null default 2 check (editorial_priority between 1 and 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.attractions (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9-]{1,80}$'),
  country_id uuid not null references public.countries (id) on delete restrict,
  destination_id uuid references public.destinations (id) on delete set null,
  name text not null,
  local_name text,
  category text not null check (category in ('city', 'nature', 'mountain', 'lake', 'museum', 'landmark', 'viewpoint')),
  region text not null,
  location extensions.geography(Point, 4326) not null,
  summary text not null,
  highlights text[] not null default '{}',
  recommended_duration jsonb not null,
  best_season jsonb not null,
  getting_there text[] not null default '{}',
  tips text[] not null default '{}',
  admission jsonb not null default '[]',
  transit_stop text,
  popularity integer not null default 0,
  editorial_priority smallint not null default 2 check (editorial_priority between 1 and 3),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Licensed media for destinations and attractions (exactly one owner per row).
create table public.attraction_media (
  id uuid primary key default gen_random_uuid(),
  destination_id uuid references public.destinations (id) on delete cascade,
  attraction_id uuid references public.attractions (id) on delete cascade,
  position smallint not null default 0,
  url text not null,
  thumb_url text not null,
  width integer not null,
  height integer not null,
  title text not null,
  author text not null,
  license text not null,
  license_url text,
  source_url text not null,
  check (num_nonnulls(destination_id, attraction_id) = 1)
);

-- Facts imported from Wikidata / Wikipedia, with the source coordinates as published.
create table public.attraction_facts (
  id uuid primary key default gen_random_uuid(),
  destination_id uuid unique references public.destinations (id) on delete cascade,
  attraction_id uuid unique references public.attractions (id) on delete cascade,
  wikidata_id text not null,
  wikipedia_url text,
  wikipedia_extract text,
  elevation_m numeric,
  population integer,
  population_year smallint,
  admin_area text,
  source_location extensions.geography(Point, 4326) not null,
  imported_at timestamptz not null default now(),
  check (num_nonnulls(destination_id, attraction_id) = 1)
);

create index destinations_location_idx on public.destinations using gist (location);
create index attractions_location_idx on public.attractions using gist (location);
create index destinations_country_idx on public.destinations (country_id);
create index attractions_country_idx on public.attractions (country_id);
create index attractions_destination_idx on public.attractions (destination_id);
create index attraction_media_destination_idx on public.attraction_media (destination_id, position);
create index attraction_media_attraction_idx on public.attraction_media (attraction_id, position);

-- ─── Itineraries ────────────────────────────────────────────────────────────

create table public.itineraries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  start_date date,
  travelers smallint not null default 2 check (travelers between 1 and 50),
  default_mode text not null default 'transit' check (default_mode in ('transit', 'driving', 'walking', 'cycling')),
  notes text check (char_length(notes) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.itinerary_days (
  id uuid primary key,
  itinerary_id uuid not null references public.itineraries (id) on delete cascade,
  position smallint not null check (position >= 0),
  note text check (char_length(note) <= 2000),
  unique (itinerary_id, position)
);

create table public.itinerary_stops (
  id uuid primary key,
  itinerary_id uuid not null references public.itineraries (id) on delete cascade,
  day_id uuid not null references public.itinerary_days (id) on delete cascade,
  position smallint not null check (position >= 0),
  destination_id uuid references public.destinations (id) on delete restrict,
  attraction_id uuid references public.attractions (id) on delete restrict,
  -- Open-data places (not in the catalogue) are referenced by Wikidata id, e.g. 'wd-q1201304'.
  external_ref text check (external_ref ~ '^wd-q[1-9][0-9]{0,11}$'),
  note text check (char_length(note) <= 2000),
  unique (day_id, position),
  check (num_nonnulls(destination_id, attraction_id, external_ref) = 1)
);

-- Per-leg travel mode choices plus a short-lived route summary cache.
-- Routes are never stored as permanently valid: every cached summary expires.
create table public.route_legs (
  id uuid primary key default gen_random_uuid(),
  itinerary_id uuid not null references public.itineraries (id) on delete cascade,
  leg_key text not null check (char_length(leg_key) <= 170),
  mode text not null check (mode in ('transit', 'driving', 'walking', 'cycling')),
  mode_overridden boolean not null default false,
  provider text,
  verification text check (verification in ('live', 'timetable', 'demo')),
  duration_s integer check (duration_s >= 0),
  distance_m integer check (distance_m >= 0),
  geometry extensions.geography(LineString, 4326),
  fetched_at timestamptz,
  expires_at timestamptz,
  unique (itinerary_id, leg_key),
  check ((fetched_at is null and expires_at is null) or (fetched_at is not null and expires_at > fetched_at))
);

create table public.expenses (
  id uuid primary key,
  itinerary_id uuid not null references public.itineraries (id) on delete cascade,
  category text not null check (category in ('transport', 'accommodation', 'food', 'attractions', 'activities', 'misc')),
  label text not null check (char_length(label) between 1 and 200),
  amount numeric(12, 2) not null check (amount >= 0),
  currency text not null check (currency in ('CHF', 'EUR', 'USD', 'GBP')),
  paid boolean not null default false,
  spent_on date,
  -- Expenses are always user-entered; estimates are computed, never stored as expenses.
  source text not null default 'user' check (source = 'user'),
  created_at timestamptz not null default now()
);

create table public.user_preferences (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  currency text not null default 'CHF' check (currency in ('CHF', 'EUR', 'USD', 'GBP')),
  distance_unit text not null default 'km' check (distance_unit in ('km', 'mi')),
  default_mode text not null default 'transit' check (default_mode in ('transit', 'driving', 'walking', 'cycling')),
  travelers smallint not null default 2 check (travelers between 1 and 50),
  budget_style text not null default 'mid' check (budget_style in ('budget', 'mid', 'premium')),
  updated_at timestamptz not null default now()
);

create index itineraries_user_idx on public.itineraries (user_id, updated_at desc);
create index itinerary_days_itinerary_idx on public.itinerary_days (itinerary_id, position);
create index itinerary_stops_itinerary_idx on public.itinerary_stops (itinerary_id);
create index itinerary_stops_destination_idx on public.itinerary_stops (destination_id);
create index itinerary_stops_attraction_idx on public.itinerary_stops (attraction_id);
create index expenses_itinerary_idx on public.expenses (itinerary_id);

-- ─── Row Level Security ─────────────────────────────────────────────────────

alter table public.countries enable row level security;
alter table public.destinations enable row level security;
alter table public.attractions enable row level security;
alter table public.attraction_media enable row level security;
alter table public.attraction_facts enable row level security;
alter table public.itineraries enable row level security;
alter table public.itinerary_days enable row level security;
alter table public.itinerary_stops enable row level security;
alter table public.route_legs enable row level security;
alter table public.expenses enable row level security;
alter table public.user_preferences enable row level security;

-- Catalogue: anyone may read; only migrations / the service role may write.
create policy "catalogue is public" on public.countries for select to anon, authenticated using (true);
create policy "catalogue is public" on public.destinations for select to anon, authenticated using (true);
create policy "catalogue is public" on public.attractions for select to anon, authenticated using (true);
create policy "catalogue is public" on public.attraction_media for select to anon, authenticated using (true);
create policy "catalogue is public" on public.attraction_facts for select to anon, authenticated using (true);

create policy "owners manage itineraries" on public.itineraries for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create function public.owns_itinerary(p_itinerary uuid) returns boolean
  language sql stable security invoker set search_path = ''
as $$
  select exists (select 1 from public.itineraries i where i.id = p_itinerary and i.user_id = (select auth.uid()));
$$;

create policy "owners manage days" on public.itinerary_days for all to authenticated
  using (public.owns_itinerary(itinerary_id)) with check (public.owns_itinerary(itinerary_id));
create policy "owners manage stops" on public.itinerary_stops for all to authenticated
  using (public.owns_itinerary(itinerary_id)) with check (public.owns_itinerary(itinerary_id));
create policy "owners manage legs" on public.route_legs for all to authenticated
  using (public.owns_itinerary(itinerary_id)) with check (public.owns_itinerary(itinerary_id));
create policy "owners manage expenses" on public.expenses for all to authenticated
  using (public.owns_itinerary(itinerary_id)) with check (public.owns_itinerary(itinerary_id));

create policy "owners manage preferences" on public.user_preferences for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ─── Catalogue view (shape of the app's Place type) ─────────────────────────

create view public.place_catalog with (security_invoker = true) as
with places as (
  select d.id, d.slug, 'destination' as kind, d.country_id, null::uuid as parent_id, d.name, d.local_name, d.category,
         d.settlement_type, d.region, d.location, d.summary, d.highlights, d.recommended_duration, d.best_season,
         d.getting_there, d.tips, d.admission, d.costs, d.transit_stop, d.popularity, d.editorial_priority
  from public.destinations d
  union all
  select a.id, a.slug, 'attraction', a.country_id, a.destination_id, a.name, a.local_name, a.category,
         null, a.region, a.location, a.summary, a.highlights, a.recommended_duration, a.best_season,
         a.getting_there, a.tips, a.admission, null, a.transit_stop, a.popularity, a.editorial_priority
  from public.attractions a
)
select
  c.code as country_code,
  p.slug,
  p.kind,
  jsonb_strip_nulls(jsonb_build_object(
    'id', p.slug,
    'slug', p.slug,
    'name', p.name,
    'localName', p.local_name,
    'kind', p.kind,
    'category', p.category,
    'settlementType', p.settlement_type,
    'countryCode', c.code,
    'region', p.region,
    'coordinates', jsonb_build_object('lng', extensions.st_x(p.location::extensions.geometry), 'lat', extensions.st_y(p.location::extensions.geometry)),
    'parentSlug', parent.slug,
    'summary', p.summary,
    'highlights', to_jsonb(p.highlights),
    'recommendedDuration', p.recommended_duration,
    'bestSeason', p.best_season,
    'gettingThere', to_jsonb(p.getting_there),
    'tips', to_jsonb(p.tips),
    'admission', p.admission,
    'costs', p.costs,
    'transitStop', p.transit_stop,
    'popularity', p.popularity,
    'editorialPriority', p.editorial_priority,
    'facts', (
      select jsonb_strip_nulls(jsonb_build_object(
        'wikidataId', f.wikidata_id,
        'wikipediaUrl', f.wikipedia_url,
        'wikipediaExtract', f.wikipedia_extract,
        'elevationM', f.elevation_m,
        'population', f.population,
        'populationYear', f.population_year,
        'adminArea', f.admin_area,
        'coordinates', jsonb_build_object('lng', extensions.st_x(f.source_location::extensions.geometry), 'lat', extensions.st_y(f.source_location::extensions.geometry))
      ))
      from public.attraction_facts f
      where f.destination_id = p.id or f.attraction_id = p.id
    ),
    'media', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'url', m.url, 'thumbUrl', m.thumb_url, 'width', m.width, 'height', m.height, 'title', m.title,
        'author', m.author, 'license', m.license, 'licenseUrl', m.license_url, 'sourceUrl', m.source_url
      )) order by m.position)
      from public.attraction_media m
      where m.destination_id = p.id or m.attraction_id = p.id
    ), '[]'::jsonb)
  )) as place
from places p
join public.countries c on c.id = p.country_id
left join public.destinations parent on parent.id = p.parent_id;

-- ─── Itinerary persistence (security invoker: RLS applies) ──────────────────

create function public.itinerary_json(p_id uuid) returns jsonb
  language sql stable security invoker set search_path = ''
as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'id', i.id,
    'name', i.name,
    'startDate', i.start_date,
    'travelers', i.travelers,
    'defaultMode', i.default_mode,
    'notes', i.notes,
    'createdAt', to_char(i.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'updatedAt', to_char(i.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'legModes', coalesce((
      select jsonb_object_agg(l.leg_key, l.mode) from public.route_legs l
      where l.itinerary_id = i.id and l.mode_overridden
    ), '{}'::jsonb),
    'days', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', d.id,
        'note', d.note,
        'stops', coalesce((
          select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'id', s.id, 'placeSlug', coalesce(dest.slug, attr.slug, s.external_ref), 'note', s.note
          )) order by s.position)
          from public.itinerary_stops s
          left join public.destinations dest on dest.id = s.destination_id
          left join public.attractions attr on attr.id = s.attraction_id
          where s.day_id = d.id
        ), '[]'::jsonb)
      )) order by d.position)
      from public.itinerary_days d where d.itinerary_id = i.id
    ), '[]'::jsonb),
    'expenses', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', e.id, 'category', e.category, 'label', e.label, 'amount', e.amount,
        'currency', e.currency, 'paid', e.paid, 'date', e.spent_on
      )) order by e.created_at, e.id)
      from public.expenses e where e.itinerary_id = i.id
    ), '[]'::jsonb)
  ))
  from public.itineraries i
  where i.id = p_id;
$$;

create function public.get_itinerary(p_id uuid) returns jsonb
  language sql stable security invoker set search_path = ''
as $$ select public.itinerary_json(p_id); $$;

create function public.list_itineraries() returns jsonb
  language sql stable security invoker set search_path = ''
as $$
  select coalesce(jsonb_agg(public.itinerary_json(i.id) order by i.updated_at desc), '[]'::jsonb)
  from public.itineraries i
  where i.user_id = (select auth.uid());
$$;

/**
 * Replaces an itinerary's days, stops, expenses and leg-mode choices in one
 * transaction. Route summaries for legs that still exist are kept until they
 * expire; legs that no longer exist are removed.
 */
create function public.save_itinerary(p_trip jsonb) returns jsonb
  language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid := (p_trip ->> 'id')::uuid;
  v_uid uuid := (select auth.uid());
  v_day jsonb;
  v_day_pos integer := 0;
  v_stop jsonb;
  v_stop_pos integer;
  v_slug text;
  v_dest uuid;
  v_attr uuid;
  v_ext text;
  v_key text;
  v_mode text;
begin
  if v_uid is null then
    raise exception 'Sign in to sync trips' using errcode = '28000';
  end if;

  insert into public.itineraries (id, user_id, name, start_date, travelers, default_mode, notes, created_at, updated_at)
  values (
    v_id, v_uid, p_trip ->> 'name', (p_trip ->> 'startDate')::date, (p_trip ->> 'travelers')::smallint,
    p_trip ->> 'defaultMode', p_trip ->> 'notes', coalesce((p_trip ->> 'createdAt')::timestamptz, now()), now()
  )
  on conflict (id) do update set
    name = excluded.name,
    start_date = excluded.start_date,
    travelers = excluded.travelers,
    default_mode = excluded.default_mode,
    notes = excluded.notes,
    updated_at = now()
  where public.itineraries.user_id = v_uid;

  if not found then
    raise exception 'Itinerary not found' using errcode = 'P0002';
  end if;

  delete from public.itinerary_days where itinerary_id = v_id;
  delete from public.expenses where itinerary_id = v_id;

  for v_day in select value from jsonb_array_elements(p_trip -> 'days') loop
    insert into public.itinerary_days (id, itinerary_id, position, note)
    values ((v_day ->> 'id')::uuid, v_id, v_day_pos, v_day ->> 'note');

    v_stop_pos := 0;
    for v_stop in select value from jsonb_array_elements(v_day -> 'stops') loop
      v_slug := v_stop ->> 'placeSlug';
      select id into v_dest from public.destinations where slug = v_slug;
      v_attr := null;
      v_ext := null;
      if v_dest is null then
        select id into v_attr from public.attractions where slug = v_slug;
      end if;
      if v_dest is null and v_attr is null then
        if v_slug ~ '^wd-q[1-9][0-9]{0,11}$' then
          v_ext := v_slug;
        else
          raise exception 'Unknown place "%"', v_slug using errcode = '22023';
        end if;
      end if;
      insert into public.itinerary_stops (id, itinerary_id, day_id, position, destination_id, attraction_id, external_ref, note)
      values ((v_stop ->> 'id')::uuid, v_id, (v_day ->> 'id')::uuid, v_stop_pos, v_dest, v_attr, v_ext, v_stop ->> 'note');
      v_stop_pos := v_stop_pos + 1;
    end loop;
    v_day_pos := v_day_pos + 1;
  end loop;

  insert into public.expenses (id, itinerary_id, category, label, amount, currency, paid, spent_on)
  select (e ->> 'id')::uuid, v_id, e ->> 'category', e ->> 'label', (e ->> 'amount')::numeric,
         e ->> 'currency', coalesce((e ->> 'paid')::boolean, false), (e ->> 'date')::date
  from jsonb_array_elements(coalesce(p_trip -> 'expenses', '[]'::jsonb)) as e;

  -- Leg-mode overrides: upsert the chosen ones, clear the rest.
  update public.route_legs set mode_overridden = false
  where itinerary_id = v_id and not (coalesce(p_trip -> 'legModes', '{}'::jsonb) ? leg_key);

  for v_key, v_mode in select key, value #>> '{}' from jsonb_each(coalesce(p_trip -> 'legModes', '{}'::jsonb)) loop
    insert into public.route_legs (itinerary_id, leg_key, mode, mode_overridden)
    values (v_id, v_key, v_mode, true)
    on conflict (itinerary_id, leg_key) do update set
      mode_overridden = true,
      -- A different mode invalidates any cached route summary for this leg.
      provider = case when public.route_legs.mode = excluded.mode then public.route_legs.provider end,
      verification = case when public.route_legs.mode = excluded.mode then public.route_legs.verification end,
      duration_s = case when public.route_legs.mode = excluded.mode then public.route_legs.duration_s end,
      distance_m = case when public.route_legs.mode = excluded.mode then public.route_legs.distance_m end,
      geometry = case when public.route_legs.mode = excluded.mode then public.route_legs.geometry end,
      fetched_at = case when public.route_legs.mode = excluded.mode then public.route_legs.fetched_at end,
      expires_at = case when public.route_legs.mode = excluded.mode then public.route_legs.expires_at end,
      mode = excluded.mode;
  end loop;

  delete from public.route_legs where itinerary_id = v_id and not mode_overridden and (expires_at is null or expires_at <= now());

  return public.itinerary_json(v_id);
end;
$$;

revoke all on function public.save_itinerary(jsonb) from public, anon;
revoke all on function public.get_itinerary(uuid) from public, anon;
revoke all on function public.list_itineraries() from public, anon;
revoke all on function public.itinerary_json(uuid) from public, anon;
grant execute on function public.save_itinerary(jsonb) to authenticated;
grant execute on function public.get_itinerary(uuid) to authenticated;
grant execute on function public.list_itineraries() to authenticated;
grant execute on function public.itinerary_json(uuid) to authenticated;
