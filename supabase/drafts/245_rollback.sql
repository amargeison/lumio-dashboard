-- Rollback for 245_impact_registers_access_kit.sql. Stops, changing nothing, while any
-- office user, office invite or weekend register taken with it still exists.
begin;

do $$ begin
  if exists (select 1 from impact_members where role = 'hq') or exists (select 1 from impact_invites where role = 'hq') then
    raise exception 'Office users exist: revoke and remove them first.';
  end if;
  if exists (select 1 from tp_register_log) or exists (select 1 from tp_community_signups where channel = 'register') or exists (select 1 from tp_weekend_arrivals) or exists (select 1 from tp_walk_ins) then
    raise exception 'Weekend registers have been taken with 245: they can''t be rolled back.';
  end if;
end $$;

drop function if exists impact_weekend_walk_in(uuid, text, text, text[]);
drop function if exists impact_weekend_here(uuid, uuid[]);
drop function if exists impact_walk_in_resolve(uuid, text);
drop function if exists impact_weekend_mark(uuid, uuid, boolean);
drop function if exists impact_weekend_register(uuid, date);
drop function if exists impact_venue_families(uuid, uuid);
drop function if exists impact_register_access(uuid);
drop function if exists impact_weekend_day_ok(uuid, date);
drop function if exists impact_uk_today();
drop function if exists impact_session_window(uuid, date);
drop function if exists impact_now();
drop policy if exists tp_venues_parent on tp_venues;
drop policy if exists tp_venue_exceptions_parent on tp_venue_exceptions;
drop policy if exists tp_venue_exceptions_coach on tp_venue_exceptions;
drop function if exists impact_parent_venues();

create or replace function impact_coach_venues() returns setof uuid
language sql stable security definer set search_path = public as $$
  select venue_id from tp_sessions where venue_id is not null and id in (select impact_coach_sessions())
$$;

drop table if exists tp_register_log;
drop table if exists tp_weekend_arrivals;
drop table if exists tp_walk_ins;
drop table if exists tp_staff_venues;
drop function if exists tp_staff_venues_same_org();
drop index if exists uq_tp_sessions_weekend_day;
alter table tp_attendance drop column if exists recorded_by;
-- Back to opt-out defaults; the opt-in record columns are dropped with what's in them.
alter table tp_families alter column opt_in_email set default true;
alter table tp_families alter column opt_in_sms set default true;
alter table tp_families drop column if exists email_opt_in_source;
alter table tp_families drop column if exists email_opt_in_at;
alter table tp_community_signups drop constraint if exists tp_community_signups_channel_check;
alter table tp_community_signups add constraint tp_community_signups_channel_check check (channel in ('form', 'qr', 'import', 'hq'));

alter table impact_members drop constraint if exists impact_members_role_check;
alter table impact_members add constraint impact_members_role_check check (role in ('coach', 'parent', 'school', 'admin', 'website'));
alter table impact_members drop constraint if exists impact_members_target_ok;
alter table impact_members add constraint impact_members_target_ok check (
  (role = 'coach' and staff_id is not null) or (role = 'parent' and family_id is not null) or (role = 'school' and school_id is not null)
  or (role in ('admin', 'website') and staff_id is null and family_id is null and school_id is null));
alter table impact_invites drop constraint if exists impact_invites_role_check;
alter table impact_invites add constraint impact_invites_role_check check (role in ('coach', 'parent', 'school', 'website'));
alter table impact_invites drop constraint if exists impact_invites_target_ok;
alter table impact_invites add constraint impact_invites_target_ok check (
  (role = 'coach' and staff_id is not null) or (role = 'parent' and family_id is not null) or (role = 'school' and school_id is not null)
  or (role = 'website' and staff_id is null and family_id is null and school_id is null));
create or replace function impact_hqs_for(p_role text default null) returns setof uuid
language sql stable security definer set search_path = public as $$
  select auth.uid() where (p_role is null or p_role = 'hq') and exists (select 1 from impact_orgs where hq_id = auth.uid())
  union
  select hq_id from impact_members
  where user_id = auth.uid() and accepted_at is not null and revoked_at is null
    and (p_role is null or role = p_role or (p_role = 'hq' and role = 'admin'))
$$;

-- Kit lists and items are dropped with what's in them.
drop table if exists tp_kit_items;
drop table if exists tp_kit_lists;
drop function if exists tp_kit_items_same_org();

delete from impact_settings_log where section in ('schools', 'coaches', 'families', 'registers', 'equipment');
alter table impact_settings_log drop constraint if exists impact_settings_log_section_check;
alter table impact_settings_log add constraint impact_settings_log_section_check check (section in (
  'organisation', 'people', 'modules', 'messaging', 'booklet', 'venues', 'data', 'integrations', 'ai', 'other'));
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

commit;

notify pgrst, 'reload schema';
