-- Rollback for 243_impact_weekly_newsletter.sql. Run only with the weekly-newsletter app
-- code rolled back too. 242 stays as it is.
--
-- This LOSES what 243 stored: partners, reviews, no-session dates, venue towns, statuses
-- and partners, weekly newsletter content, and the record of public image copies.
--
-- Before running: empty the impact-media-public bucket (Storage in the dashboard), or the
-- last step fails and nothing is rolled back. Emails already sent then show no images.

begin;

-- Withdraw photo and erase text as 242 had them.
create or replace function impact_media_withdraw(p_media uuid, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m impact_media%rowtype; n_pages int; n_versions int; v_sites uuid[]; ref text := '%' || p_media::text || '%';
begin
  select * into m from impact_media where id = p_media for update;
  if not found then raise exception 'No such image.' using errcode = 'P0002'; end if;
  if p_by is null or not impact_is_hq_of(p_by, m.hq_id) then raise exception 'Only the organisation’s HQ can withdraw a photo.' using errcode = '42501'; end if;
  if m.withdrawn_at is not null then return jsonb_build_object('alreadyWithdrawn', true, 'path', m.path); end if;
  perform set_config('impact.redaction', 'on', true);
  select coalesce(array_agg(distinct site_id), '{}') into v_sites from (
    select site_id from impact_site_pages where hq_id = m.hq_id and draft::text like ref
    union select site_id from impact_site_versions where hq_id = m.hq_id and blocks::text like ref) s;
  update impact_site_pages set draft = impact_jsonb_drop_media(draft, p_media::text) where hq_id = m.hq_id and draft::text like ref;
  get diagnostics n_pages = row_count;
  update impact_site_versions set blocks = impact_jsonb_drop_media(blocks, p_media::text) where hq_id = m.hq_id and blocks::text like ref;
  get diagnostics n_versions = row_count;
  update impact_media set withdrawn_at = now(), withdrawn_by = p_by, alt = 'Photo removed', archived_at = coalesce(archived_at, now()) where id = p_media;
  insert into impact_redactions (hq_id, kind, media_id, counts, by_user)
  values (m.hq_id, 'photo', p_media, jsonb_build_object('pages', n_pages, 'versions', n_versions, 'sites', cardinality(v_sites)), p_by);
  perform set_config('impact.redaction', 'off', true);
  return jsonb_build_object('path', m.path, 'sites', to_jsonb(v_sites), 'pages', n_pages, 'versions', n_versions);
end $$;
revoke all on function impact_media_withdraw(uuid, uuid) from public, anon, authenticated;
grant execute on function impact_media_withdraw(uuid, uuid) to service_role;

create or replace function impact_redact_text(p_hq uuid, p_phrase text, p_by uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_phrase text := btrim(coalesce(p_phrase, ''));
  v_re text; v_sites uuid[]; n_pages int; n_versions int; n_publishes int; n_media int;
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
  insert into impact_redactions (hq_id, kind, counts, by_user)
  values (p_hq, 'text', jsonb_build_object('pages', n_pages, 'versions', n_versions, 'publishes', n_publishes, 'images', n_media, 'sites', cardinality(v_sites)), p_by);
  perform set_config('impact.redaction', 'off', true);
  return jsonb_build_object('sites', to_jsonb(v_sites), 'pages', n_pages, 'versions', n_versions, 'publishes', n_publishes, 'images', n_media);
end $$;
revoke all on function impact_redact_text(uuid, text, uuid) from public, anon, authenticated;
grant execute on function impact_redact_text(uuid, text, uuid) to service_role;

-- As 242 had it (no 'newsletter').
create or replace function impact_settings_section(k text) returns text language sql immutable as $$
  select case
    when k = 'modules' then 'modules'
    when k in ('messaging', 'sms') then 'messaging'
    when k in ('ai') then 'ai'
    when k in ('termDates', 'sessionDefaults') then 'venues'
    when k in ('integrations', 'twilio') then 'integrations'
    when k in ('org', 'orgUpper', 'legal', 'portal', 'hq', 'email', 'phone', 'address', 'town', 'domain', 'website',
               'logo', 'logoDark', 'logoAlt', 'favicon', 'faviconAlt', 'colours', 'tagline', 'hashtag', 'socialHandle', 'social',
               'shortName', 'charityNumber', 'charityStatus', 'privacyUrl', 'safeguarding',
               'volunteer', 'volunteers', 'volunteerUpper', 'volunteersUpper') then 'organisation'
    else 'other' end
$$;

drop trigger if exists impact_media_public_guard on impact_media;
drop function if exists impact_media_public_guard();
alter table impact_media drop column if exists public_path;
alter table impact_media drop column if exists public_at;

alter table impact_campaigns drop column if exists content;
alter table impact_campaigns drop column if exists layout;

drop trigger if exists tp_venues_partner_same_org on tp_venues;
alter table tp_venues drop constraint if exists tp_venues_booking_url_https;
alter table tp_venues drop column if exists partner_id;
alter table tp_venues drop column if exists status;
alter table tp_venues drop column if exists town;

drop table if exists impact_reviews;
drop table if exists tp_venue_exceptions;
drop table if exists impact_partners;
drop function if exists impact_same_org_guard();

-- Fails if the bucket still holds files (see the note at the top).
delete from storage.buckets where id = 'impact-media-public';

commit;

notify pgrst, 'reload schema';
