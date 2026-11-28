-- Rollback for 242_impact_websites.sql. Run only with the Website editor app code rolled
-- back too.
--
-- This LOSES what 242 stored: every site, page, version, image record, publish log and
-- redaction log row, and every Website editor membership and invite. Published files on the server
-- (/home/lumio/sites/…) are not touched; remove them by hand if wanted.
--
-- Before running: empty the impact-media bucket (Storage in the dashboard), or the
-- last step fails and nothing is rolled back.

begin;

-- Website editors lose access (their membership rows go; other roles are untouched).
delete from impact_invites where role = 'website';
delete from impact_members where role = 'website';

alter table impact_members drop constraint if exists impact_members_role_check;
alter table impact_members add constraint impact_members_role_check check (role in ('coach', 'parent', 'school', 'admin'));
alter table impact_members drop constraint if exists impact_members_target_ok;
alter table impact_members add constraint impact_members_target_ok check (
  (role = 'coach' and staff_id is not null) or (role = 'parent' and family_id is not null) or (role = 'school' and school_id is not null)
  or (role = 'admin' and staff_id is null and family_id is null and school_id is null));
alter table impact_invites drop constraint if exists impact_invites_role_check;
alter table impact_invites add constraint impact_invites_role_check check (role in ('coach', 'parent', 'school'));
alter table impact_invites drop constraint if exists impact_invites_target_ok;
alter table impact_invites add constraint impact_invites_target_ok check (
  (role = 'coach' and staff_id is not null) or (role = 'parent' and family_id is not null) or (role = 'school' and school_id is not null));

-- DROP TABLE doesn't run the append-only row triggers.
alter table if exists impact_sites drop constraint if exists impact_sites_live_publish_fk;
alter table if exists impact_site_pages drop constraint if exists impact_site_pages_published_fk;
drop table if exists impact_redactions;
drop table if exists impact_site_publishes;
drop table if exists impact_site_versions;
drop table if exists impact_media;
drop table if exists impact_site_pages;
drop table if exists impact_sites;

drop function if exists impact_media_withdraw(uuid, uuid);
drop function if exists impact_redact_text(uuid, text, uuid);
drop function if exists impact_is_hq_of(uuid, uuid);
drop function if exists impact_jsonb_drop_media(jsonb, text);
drop function if exists impact_jsonb_redact(jsonb, text);
drop function if exists impact_site_append_only();
drop function if exists impact_site_content_guard();
drop function if exists impact_media_guard();
drop function if exists impact_site_link_problem(jsonb, text[]);
drop function if exists impact_site_blocks_ok(jsonb);
drop function if exists impact_site_hqs();

-- As 240 had it (without 'social'). Saved social links stay in settings; later changes log as 'other'.
create or replace function impact_settings_section(k text) returns text language sql immutable as $$
  select case
    when k = 'modules' then 'modules'
    when k in ('messaging', 'sms') then 'messaging'
    when k in ('ai') then 'ai'
    when k in ('termDates', 'sessionDefaults') then 'venues'
    when k in ('integrations', 'twilio') then 'integrations'
    when k in ('org', 'orgUpper', 'legal', 'portal', 'hq', 'email', 'phone', 'address', 'town', 'domain', 'website',
               'logo', 'logoDark', 'logoAlt', 'favicon', 'faviconAlt', 'colours', 'tagline', 'hashtag', 'socialHandle',
               'shortName', 'charityNumber', 'charityStatus', 'privacyUrl', 'safeguarding',
               'volunteer', 'volunteers', 'volunteerUpper', 'volunteersUpper') then 'organisation'
    else 'other' end
$$;

-- Fails if the bucket still holds files (see the note at the top).
delete from storage.buckets where id = 'impact-media';

commit;

notify pgrst, 'reload schema';
