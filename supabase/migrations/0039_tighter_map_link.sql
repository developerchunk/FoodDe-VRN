-- =============================================================================
-- 0039 — Only real Google Maps hosts in a restaurant's map link
--
-- 0038's rule let "google.<anything>" through, so a link such as
-- https://google.com.evil.io/maps passed. The host must now be exactly one of
-- maps.app.goo.gl, goo.gl/maps, google.com / google.co.in (with or without
-- www) or maps.google.com / maps.google.co.in. The admin form holds the same
-- rule (KitchensPage MAP_LINK).
-- =============================================================================

begin;

alter table public.kitchens drop constraint if exists kitchens_map_url_google;
alter table public.kitchens add constraint kitchens_map_url_google check (
  map_url is null
  or map_url ~* '^https://(maps\.app\.goo\.gl/|goo\.gl/maps/|(www\.)?google\.(com|co\.in)/maps([/?]|$)|maps\.google\.(com|co\.in)([/?]|$))'
);

commit;
