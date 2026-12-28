-- Newer Supabase projects no longer grant table privileges to the API roles
-- by default. Without these grants Postgres refuses the request before Row
-- Level Security runs ("permission denied for table itineraries"). The
-- policies in 20261215000000_atlas_schema.sql still decide which rows each
-- person can see or change.

grant usage on schema public to anon, authenticated;

grant select on
  public.countries,
  public.destinations,
  public.attractions,
  public.attraction_media,
  public.attraction_facts,
  public.place_catalog
to anon, authenticated;

grant select, insert, update, delete on
  public.itineraries,
  public.itinerary_days,
  public.itinerary_stops,
  public.route_legs,
  public.expenses,
  public.user_preferences
to authenticated;
