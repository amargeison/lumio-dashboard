-- DRAFT — for review; apply by hand in the SQL editor, after 242. Rollback: supabase/drafts/243_rollback.sql
--
-- 243_impact_weekly_newsletter.sql
-- The full weekly newsletter: what it needs stored that the portal doesn't have yet.
--
--   1. Venues (tp_venues) gain:
--        town        e.g. 'Hemel Hempstead' (address and postcode already exist)
--        status      'running' | 'coming_soon' | 'paused'. "No session this week" is not a
--                    status: it is a dated exception (2), so it ends by itself.
--        partner_id  the venue's partner (3)
--      Already there and used as they are: session_day, session_time, inclusive (the
--      inclusive-session flag), external_url (the booking link, e.g. ClubSpark; now
--      https only). external_partner (free text) is left alone; partner_id replaces it.
--   2. tp_venue_exceptions: a venue's dates with no session ("No session this week").
--   3. impact_partners: name, logo (from the image library), short description, link.
--      Which venues: each venue names its partner.
--   4. impact_reviews: real reviews an HQ types in: quote, first name, venue, date, and a
--      permission tick (required). The AI may choose one; it never writes or edits one.
--   5. impact_campaigns gains layout ('sections' as now, or 'weekly') and content (the
--      weekly newsletter's own parts). Sessions, reviews and partners are not copied in:
--      they are read from the records above when the email is built.
--   6. Images in email need public addresses that don't expire: impact_media gains
--      public_path, a copy in the public bucket impact-media-public, made by the server
--      on send under a random name. Withdrawing the photo removes it.
--   7. Withdraw photo and erase text (242) now also cover newsletters, partners and reviews.
--   8. Settings: settings.newsletter (register link, "why come" list) is logged as Messaging.
--
-- Additive: no existing row is changed. One transaction. Safe to run twice.

begin;

-- ── 3. Partners (before venues, which point at them) ────────────────────────
create table if not exists impact_partners (
  id            uuid primary key default gen_random_uuid(),
  hq_id         uuid not null references auth.users(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 120),
  description   text not null default '' check (char_length(description) <= 600),
  url           text check (url ~ '^https://[^\s<>"]+$' and char_length(url) <= 300),
  logo_media_id uuid references impact_media(id) on delete set null,
  created_by    uuid default auth.uid() references auth.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  archived_at   timestamptz
);
create unique index if not exists uq_impact_partners_name on impact_partners (hq_id, lower(name)) where archived_at is null;
alter table impact_partners enable row level security;
drop policy if exists impact_partners_hq on impact_partners;
create policy impact_partners_hq on impact_partners for all to authenticated
  using (hq_id in (select impact_hqs_for('hq'))) with check (hq_id in (select impact_hqs_for('hq')));
revoke all on impact_partners from public, anon, authenticated;
grant select on impact_partners to authenticated;
grant insert (hq_id, name, description, url, logo_media_id) on impact_partners to authenticated;
grant update (name, description, url, logo_media_id, archived_at) on impact_partners to authenticated;

-- ── 1. Venues ───────────────────────────────────────────────────────────────
alter table tp_venues add column if not exists town text check (char_length(town) <= 80);
alter table tp_venues add column if not exists status text not null default 'running' check (status in ('running', 'coming_soon', 'paused'));
alter table tp_venues add column if not exists partner_id uuid references impact_partners(id) on delete set null;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tp_venues_booking_url_https') then
    alter table tp_venues add constraint tp_venues_booking_url_https check (external_url is null or external_url ~ '^https://[^\s<>"]+$');
  end if;
end $$;

-- ── 2. Dates with no session ────────────────────────────────────────────────
create table if not exists tp_venue_exceptions (
  id         uuid primary key default gen_random_uuid(),
  hq_id      uuid not null references auth.users(id) on delete cascade,
  venue_id   uuid not null references tp_venues(id) on delete cascade,
  on_date    date not null,
  kind       text not null default 'no_session' check (kind in ('no_session')),
  note       text check (char_length(note) <= 200),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (venue_id, on_date)
);
create index if not exists idx_tp_venue_exceptions_hq on tp_venue_exceptions (hq_id, on_date);
alter table tp_venue_exceptions enable row level security;
drop policy if exists tp_venue_exceptions_hq on tp_venue_exceptions;
create policy tp_venue_exceptions_hq on tp_venue_exceptions for all to authenticated
  using (hq_id in (select impact_hqs_for('hq'))) with check (hq_id in (select impact_hqs_for('hq')));
revoke all on tp_venue_exceptions from public, anon, authenticated;
grant select, delete on tp_venue_exceptions to authenticated;
grant insert (hq_id, venue_id, on_date, kind, note) on tp_venue_exceptions to authenticated;

-- ── 4. Reviews ──────────────────────────────────────────────────────────────
create table if not exists impact_reviews (
  id          uuid primary key default gen_random_uuid(),
  hq_id       uuid not null references auth.users(id) on delete cascade,
  quote       text not null check (char_length(btrim(quote)) between 2 and 1000),
  first_name  text not null check (first_name ~ '^[^\s]{1,40}$'),     -- first name only
  venue_id    uuid references tp_venues(id) on delete set null,
  review_date date,
  permission  boolean not null check (permission),                  -- "They're happy for us to share this"
  created_by  uuid default auth.uid() references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists idx_impact_reviews_hq on impact_reviews (hq_id, created_at desc);
alter table impact_reviews enable row level security;
drop policy if exists impact_reviews_hq on impact_reviews;
create policy impact_reviews_hq on impact_reviews for all to authenticated
  using (hq_id in (select impact_hqs_for('hq'))) with check (hq_id in (select impact_hqs_for('hq')));
revoke all on impact_reviews from public, anon, authenticated;
grant select on impact_reviews to authenticated;
grant insert (hq_id, quote, first_name, venue_id, review_date, permission) on impact_reviews to authenticated;
grant update (quote, first_name, venue_id, review_date, permission, archived_at) on impact_reviews to authenticated;

-- A partner, venue or review must be in the same org as what it points at.
create or replace function impact_same_org_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'impact_partners' then
    if new.logo_media_id is not null and not exists (select 1 from impact_media where id = new.logo_media_id and hq_id = new.hq_id and withdrawn_at is null) then
      raise exception 'That image isn’t in this organisation’s library.' using errcode = '42501';
    end if;
    new.updated_at := now();
  elsif tg_table_name = 'tp_venues' then
    if new.partner_id is not null and not exists (select 1 from impact_partners where id = new.partner_id and hq_id = new.hq_id) then
      raise exception 'That partner isn’t in this organisation.' using errcode = '42501';
    end if;
  else
    if new.venue_id is not null and not exists (select 1 from tp_venues where id = new.venue_id and hq_id = new.hq_id) then
      raise exception 'That venue isn’t in this organisation.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'UPDATE' and new.hq_id <> old.hq_id then raise exception 'A record can’t move to another organisation.' using errcode = '42501'; end if;
  return new;
end $$;
revoke all on function impact_same_org_guard() from public, anon, authenticated;
drop trigger if exists impact_partners_same_org on impact_partners;
create trigger impact_partners_same_org before insert or update on impact_partners for each row execute function impact_same_org_guard();
drop trigger if exists tp_venues_partner_same_org on tp_venues;
create trigger tp_venues_partner_same_org before insert or update of partner_id, hq_id on tp_venues for each row execute function impact_same_org_guard();
drop trigger if exists tp_venue_exceptions_same_org on tp_venue_exceptions;
create trigger tp_venue_exceptions_same_org before insert or update on tp_venue_exceptions for each row execute function impact_same_org_guard();
drop trigger if exists impact_reviews_same_org on impact_reviews;
create trigger impact_reviews_same_org before insert or update on impact_reviews for each row execute function impact_same_org_guard();

-- ── 5. The weekly newsletter's own parts ────────────────────────────────────
alter table impact_campaigns add column if not exists layout text not null default 'sections' check (layout in ('sections', 'weekly'));
alter table impact_campaigns add column if not exists content jsonb not null default '{}'::jsonb
  check (jsonb_typeof(content) = 'object' and pg_column_size(content) <= 65536);

-- ── 6. Public copies of images, for email ───────────────────────────────────
alter table impact_media add column if not exists public_path text unique check (public_path ~ '^[0-9a-f-]{36}/[0-9a-f]{32}\.webp$');
alter table impact_media add column if not exists public_at timestamptz;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('impact-media-public', 'impact-media-public', true, 5242880, array['image/webp'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/webp'];
-- Only the server sets public_path (no browser grant on it), and a withdrawn image can't get one.
create or replace function impact_media_public_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.public_path is not null and new.withdrawn_at is not null then
    raise exception 'A withdrawn photo can’t be published.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists impact_media_public_guard on impact_media;
create trigger impact_media_public_guard before insert or update of public_path, withdrawn_at on impact_media
  for each row execute function impact_media_public_guard();

-- ── 7. Withdraw photo and erase text, now everywhere ────────────────────────
-- As in 242, plus newsletters (sent ones too: their email shows the placeholder once the
-- public copy is gone), partners' logos and the public copy.
create or replace function impact_media_withdraw(p_media uuid, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m impact_media%rowtype; n_pages int; n_versions int; n_campaigns int; n_partners int; v_sites uuid[]; ref text := '%' || p_media::text || '%';
begin
  select * into m from impact_media where id = p_media for update;
  if not found then raise exception 'No such image.' using errcode = 'P0002'; end if;
  if p_by is null or not impact_is_hq_of(p_by, m.hq_id) then raise exception 'Only the organisation’s HQ can withdraw a photo.' using errcode = '42501'; end if;
  if m.withdrawn_at is not null then return jsonb_build_object('alreadyWithdrawn', true, 'path', m.path, 'publicPath', m.public_path); end if;
  perform set_config('impact.redaction', 'on', true);

  select coalesce(array_agg(distinct site_id), '{}') into v_sites from (
    select site_id from impact_site_pages where hq_id = m.hq_id and draft::text like ref
    union select site_id from impact_site_versions where hq_id = m.hq_id and blocks::text like ref) s;
  update impact_site_pages set draft = impact_jsonb_drop_media(draft, p_media::text) where hq_id = m.hq_id and draft::text like ref;
  get diagnostics n_pages = row_count;
  update impact_site_versions set blocks = impact_jsonb_drop_media(blocks, p_media::text) where hq_id = m.hq_id and blocks::text like ref;
  get diagnostics n_versions = row_count;
  update impact_campaigns set content = impact_jsonb_drop_media(content, p_media::text), sections = impact_jsonb_drop_media(sections, p_media::text)
   where hq_id = m.hq_id and (content::text like ref or sections::text like ref);
  get diagnostics n_campaigns = row_count;
  update impact_partners set logo_media_id = null where hq_id = m.hq_id and logo_media_id = p_media;
  get diagnostics n_partners = row_count;
  -- public_path is returned below for the server to delete, then cleared here.
  update impact_media set withdrawn_at = now(), withdrawn_by = p_by, alt = 'Photo removed', archived_at = coalesce(archived_at, now()), public_path = null where id = p_media;

  insert into impact_redactions (hq_id, kind, media_id, counts, by_user)
  values (m.hq_id, 'photo', p_media, jsonb_build_object('pages', n_pages, 'versions', n_versions, 'newsletters', n_campaigns, 'partners', n_partners,
          'sites', cardinality(v_sites), 'publicCopy', m.public_path is not null), p_by);
  perform set_config('impact.redaction', 'off', true);
  return jsonb_build_object('path', m.path, 'publicPath', m.public_path, 'sites', to_jsonb(v_sites), 'pages', n_pages, 'versions', n_versions, 'newsletters', n_campaigns, 'partners', n_partners);
end $$;
revoke all on function impact_media_withdraw(uuid, uuid) from public, anon, authenticated;
grant execute on function impact_media_withdraw(uuid, uuid) to service_role;

create or replace function impact_redact_text(p_hq uuid, p_phrase text, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_phrase text := btrim(coalesce(p_phrase, ''));
  v_re text; v_sites uuid[]; n_pages int; n_versions int; n_publishes int; n_media int; n_campaigns int; n_reviews int; n_partners int;
begin
  if p_by is null or not impact_is_hq_of(p_by, p_hq) then raise exception 'Only the organisation’s HQ can erase text.' using errcode = '42501'; end if;
  if char_length(v_phrase) not between 3 and 200 then raise exception 'The text to erase must be 3 to 200 characters.' using errcode = '22023'; end if;
  v_re := regexp_replace(v_phrase, '([.^$*+?()\[\]{}|\\/-])', '\\\1', 'g');
  perform set_config('impact.redaction', 'on', true);

  select coalesce(array_agg(distinct site_id), '{}') into v_sites from (
    select site_id from impact_site_pages where hq_id = p_hq and (draft::text || title || seo_title || seo_description) ~* v_re
    union select site_id from impact_site_versions where hq_id = p_hq and (blocks::text || title || seo_title || seo_description) ~* v_re) s;
  update impact_site_pages set draft = impact_jsonb_redact(draft, v_re), title = regexp_replace(title, v_re, '[removed]', 'gi'),
         seo_title = regexp_replace(seo_title, v_re, '[removed]', 'gi'), seo_description = regexp_replace(seo_description, v_re, '[removed]', 'gi')
   where hq_id = p_hq and (draft::text || title || seo_title || seo_description) ~* v_re;
  get diagnostics n_pages = row_count;
  update impact_site_versions set blocks = impact_jsonb_redact(blocks, v_re), title = regexp_replace(title, v_re, '[removed]', 'gi'),
         seo_title = regexp_replace(seo_title, v_re, '[removed]', 'gi'), seo_description = regexp_replace(seo_description, v_re, '[removed]', 'gi')
   where hq_id = p_hq and (blocks::text || title || seo_title || seo_description) ~* v_re;
  get diagnostics n_versions = row_count;
  update impact_site_publishes set pages = impact_jsonb_redact(pages, v_re), note = regexp_replace(note, v_re, '[removed]', 'gi')
   where hq_id = p_hq and (pages::text || coalesce(note, '')) ~* v_re;
  get diagnostics n_publishes = row_count;
  update impact_media set alt = regexp_replace(alt, v_re, '[removed]', 'gi') where hq_id = p_hq and alt ~* v_re;
  get diagnostics n_media = row_count;
  update impact_campaigns set subject = regexp_replace(subject, v_re, '[removed]', 'gi'), preheader = regexp_replace(preheader, v_re, '[removed]', 'gi'),
         sections = impact_jsonb_redact(sections, v_re), content = impact_jsonb_redact(content, v_re)
   where hq_id = p_hq and (coalesce(subject, '') || coalesce(preheader, '') || sections::text || content::text) ~* v_re;
  get diagnostics n_campaigns = row_count;
  -- A review's first name can't be '[removed]' (one word, no brackets needed): it becomes 'Removed'.
  update impact_reviews set quote = regexp_replace(quote, v_re, '[removed]', 'gi'),
         first_name = case when first_name ~* v_re then 'Removed' else first_name end
   where hq_id = p_hq and (quote || ' ' || first_name) ~* v_re;
  get diagnostics n_reviews = row_count;
  update impact_partners set description = regexp_replace(description, v_re, '[removed]', 'gi') where hq_id = p_hq and description ~* v_re;
  get diagnostics n_partners = row_count;

  insert into impact_redactions (hq_id, kind, counts, by_user)
  values (p_hq, 'text', jsonb_build_object('pages', n_pages, 'versions', n_versions, 'publishes', n_publishes, 'images', n_media,
          'newsletters', n_campaigns, 'reviews', n_reviews, 'partners', n_partners, 'sites', cardinality(v_sites)), p_by);
  perform set_config('impact.redaction', 'off', true);
  return jsonb_build_object('sites', to_jsonb(v_sites), 'pages', n_pages, 'versions', n_versions, 'publishes', n_publishes, 'images', n_media,
         'newsletters', n_campaigns, 'reviews', n_reviews, 'partners', n_partners);
end $$;
revoke all on function impact_redact_text(uuid, text, uuid) from public, anon, authenticated;
grant execute on function impact_redact_text(uuid, text, uuid) to service_role;

-- ── 8. Settings: the newsletter's settings are part of Messaging ────────────
create or replace function impact_settings_section(k text) returns text language sql immutable as $$
  select case
    when k = 'modules' then 'modules'
    when k in ('messaging', 'sms', 'newsletter') then 'messaging'
    when k in ('ai') then 'ai'
    when k in ('termDates', 'sessionDefaults') then 'venues'
    when k in ('integrations', 'twilio') then 'integrations'
    when k in ('org', 'orgUpper', 'legal', 'portal', 'hq', 'email', 'phone', 'address', 'town', 'domain', 'website',
               'logo', 'logoDark', 'logoAlt', 'favicon', 'faviconAlt', 'colours', 'tagline', 'hashtag', 'socialHandle', 'social',
               'shortName', 'charityNumber', 'charityStatus', 'privacyUrl', 'safeguarding',
               'volunteer', 'volunteers', 'volunteerUpper', 'volunteersUpper') then 'organisation'
    else 'other' end
$$;

commit;

notify pgrst, 'reload schema';

-- Check (read-only):
--   select table_name from information_schema.tables where table_name in ('impact_partners', 'impact_reviews', 'tp_venue_exceptions') order by 1;   → 3 rows
--   select column_name from information_schema.columns where table_name = 'tp_venues' and column_name in ('town', 'status', 'partner_id');            → 3 rows
--   select column_name from information_schema.columns where table_name = 'impact_campaigns' and column_name in ('layout', 'content');             → 2 rows
--   select column_name from information_schema.columns where table_name = 'impact_media' and column_name in ('public_path', 'public_at');          → 2 rows
--   select id, public, allowed_mime_types from storage.buckets where id = 'impact-media-public';                                                 → public true
