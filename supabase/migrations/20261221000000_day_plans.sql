-- Rich day plans: AI notes, traveller instructions, times, durations, completion, reservations, meals
-- and trip-level instructions. Columns the schema already models stay relational; everything else the
-- validated Trip document carries lives in a `details` jsonb per row, merged back by itinerary_json.
-- Existing rows default to '{}', so older itineraries load unchanged.

alter table public.itineraries
  add column details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 65536);

alter table public.itinerary_days
  add column details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 65536);

alter table public.itinerary_stops
  add column details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 16384);

create or replace function public.itinerary_json(p_id uuid) returns jsonb
  language sql stable security invoker set search_path = ''
as $$
  select i.details || jsonb_strip_nulls(jsonb_build_object(
    'id', i.id,
    'name', i.name,
    'startDate', i.start_date,
    'travelers', i.travelers,
    'rooms', i.rooms,
    'defaultMode', i.default_mode,
    'notes', i.notes,
    'createdAt', to_char(i.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'updatedAt', to_char(i.updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'legModes', coalesce((
      select jsonb_object_agg(l.leg_key, l.mode) from public.route_legs l
      where l.itinerary_id = i.id and l.mode_overridden
    ), '{}'::jsonb),
    'days', coalesce((
      select jsonb_agg(d.details || jsonb_strip_nulls(jsonb_build_object(
        'id', d.id,
        'note', d.note,
        'stay', coalesce(stay.slug, d.stay_external_ref),
        'stops', coalesce((
          select jsonb_agg(s.details || jsonb_strip_nulls(jsonb_build_object(
            'id', s.id, 'placeSlug', coalesce(dest.slug, attr.slug, s.external_ref), 'note', s.note
          )) order by s.position)
          from public.itinerary_stops s
          left join public.destinations dest on dest.id = s.destination_id
          left join public.attractions attr on attr.id = s.attraction_id
          where s.day_id = d.id
        ), '[]'::jsonb)
      )) order by d.position)
      from public.itinerary_days d
      left join public.destinations stay on stay.id = d.stay_destination_id
      where d.itinerary_id = i.id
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

create or replace function public.save_itinerary(p_trip jsonb) returns jsonb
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
  v_stay_dest uuid;
  v_stay_ext text;
  v_key text;
  v_mode text;
  v_trip_details jsonb := p_trip - array[
    'id', 'name', 'startDate', 'travelers', 'rooms', 'defaultMode', 'notes', 'createdAt', 'updatedAt', 'legModes', 'days', 'expenses'
  ];
begin
  if v_uid is null then
    raise exception 'Sign in to sync trips' using errcode = '28000';
  end if;

  insert into public.itineraries (id, user_id, name, start_date, travelers, rooms, default_mode, notes, details, created_at, updated_at)
  values (
    v_id, v_uid, p_trip ->> 'name', (p_trip ->> 'startDate')::date, (p_trip ->> 'travelers')::smallint,
    (p_trip ->> 'rooms')::smallint, p_trip ->> 'defaultMode', p_trip ->> 'notes', v_trip_details, coalesce((p_trip ->> 'createdAt')::timestamptz, now()), now()
  )
  on conflict (id) do update set
    name = excluded.name,
    start_date = excluded.start_date,
    travelers = excluded.travelers,
    rooms = excluded.rooms,
    default_mode = excluded.default_mode,
    notes = excluded.notes,
    details = excluded.details,
    updated_at = now()
  where public.itineraries.user_id = v_uid;

  if not found then
    raise exception 'Itinerary not found' using errcode = 'P0002';
  end if;

  delete from public.itinerary_days where itinerary_id = v_id;
  delete from public.expenses where itinerary_id = v_id;

  for v_day in select value from jsonb_array_elements(p_trip -> 'days') loop
    v_slug := v_day ->> 'stay';
    v_stay_dest := null;
    v_stay_ext := null;
    if v_slug is not null then
      select id into v_stay_dest from public.destinations where slug = v_slug;
      if v_stay_dest is null then
        if v_slug ~ '^wd-q[1-9][0-9]{0,11}$' then
          v_stay_ext := v_slug;
        else
          raise exception 'A stay must be a town, not "%"', v_slug using errcode = '22023';
        end if;
      end if;
    end if;

    insert into public.itinerary_days (id, itinerary_id, position, note, stay_destination_id, stay_external_ref, details)
    values ((v_day ->> 'id')::uuid, v_id, v_day_pos, v_day ->> 'note', v_stay_dest, v_stay_ext,
            v_day - array['id', 'note', 'stay', 'stops']);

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
      insert into public.itinerary_stops (id, itinerary_id, day_id, position, destination_id, attraction_id, external_ref, note, details)
      values ((v_stop ->> 'id')::uuid, v_id, (v_day ->> 'id')::uuid, v_stop_pos, v_dest, v_attr, v_ext, v_stop ->> 'note',
              v_stop - array['id', 'placeSlug', 'note']);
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
