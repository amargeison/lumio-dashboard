-- DRAFT — for review; apply by hand in the SQL editor. Rollback: supabase/drafts/246_rollback.sql
--
-- 246_impact_consent_levels.sql
-- Service and marketing email, agreed 30 Nov:
--
--   1. Two levels of opting out, each recorded with its date:
--        marketing_unsubscribed_at   new: the newsletter/marketing unsubscribe link.
--                                    Turns off marketing only (and opt_in_email).
--        unsubscribed_at             as now: "Stop these emails" in a service email.
--                                    Turns off all non-essential email, service and
--                                    marketing. (Every existing unsubscribe stays at
--                                    this, the stronger level.)
--      Sign-in codes, invites and replies always go; nothing here touches them.
--
--   2. Data consent given by the parent themselves: data_consent_self_at (+ _source).
--      Set by the database, never by a school-supplied record or an import:
--        a /join or QR sign-up ('join', 'qr'), a walk-in at a register ('walk_in'),
--        activating the family app, or ticking data consent in it ('app').
--      Existing families get it from their sign-ups and accepted family logins.
--      School programme emails (and any service email to a school family) need it.
--
--   3. One-off messages: marketing (as now) or service, with a reason from a fixed
--      list (and a note for "other"), and who sent it.
--
--   4. A fix to 245: its tp_venues_parent policy let a parent read their whole venue row,
--      HQ's notes, access and storage notes included (230 closed those to coaches for the
--      same reason). It goes. Coaches and parents get their weekend venues from
--      impact_weekend_venues() instead: name, day, time, length, status and address only.
--
-- Apply after 245. One transaction: if anything fails, nothing changes. Safe to run twice.

begin;

-- ── 1. Two levels of opting out ─────────────────────────────────────────────
alter table tp_families add column if not exists marketing_unsubscribed_at timestamptz;

-- ── 2. Data consent the parent gave themselves ──────────────────────────────
alter table tp_families add column if not exists data_consent_self_at timestamptz;
alter table tp_families add column if not exists data_consent_self_source text;
alter table tp_families drop constraint if exists tp_families_data_consent_self_source_check;
alter table tp_families add constraint tp_families_data_consent_self_source_check
  check (data_consent_self_source is null or data_consent_self_source in ('join', 'qr', 'walk_in', 'app'));

-- The browser can't set these (HQ edits families directly; a school record isn't the parent).
create or replace function tp_families_self_consent_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'service_role');
        is_parent boolean;
begin
  is_parent := auth.uid() is not null and exists (select 1 from impact_members m where m.user_id = auth.uid() and m.family_id = new.id
                 and m.role = 'parent' and m.accepted_at is not null and m.revoked_at is null);
  if v_role <> 'service_role' and not coalesce(current_setting('impact.self_consent', true), '') = 'on' then
    if tg_op = 'INSERT' then new.data_consent_self_at := null; new.data_consent_self_source := null;
    else new.data_consent_self_at := old.data_consent_self_at; new.data_consent_self_source := old.data_consent_self_source; end if;
  end if;
  -- The parent ticking data consent in their own app.
  if tg_op = 'UPDATE' and is_parent and new.consent_data is true and new.data_consent_self_at is null then
    new.data_consent_self_at := now(); new.data_consent_self_source := 'app';
  end if;
  -- Data consent withdrawn: the parent's own consent goes with it.
  if new.consent_data is not true then new.data_consent_self_at := null; new.data_consent_self_source := null; end if;
  return new;
end $$;
drop trigger if exists tp_families_self_consent_guard on tp_families;
create trigger tp_families_self_consent_guard before insert or update on tp_families
  for each row execute function tp_families_self_consent_guard();

-- A /join, QR or register sign-up is the parent's own consent.
create or replace function tp_signups_self_consent() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.channel in ('form', 'qr', 'register') then
    perform set_config('impact.self_consent', 'on', true);
    update tp_families set data_consent_self_at = coalesce(data_consent_self_at, new.created_at),
      data_consent_self_source = coalesce(data_consent_self_source, case new.channel when 'form' then 'join' when 'qr' then 'qr' else 'walk_in' end)
    where id = new.family_id and consent_data is true;
    perform set_config('impact.self_consent', '', true);
  end if;
  return new;
end $$;
drop trigger if exists tp_signups_self_consent on tp_community_signups;
create trigger tp_signups_self_consent after insert on tp_community_signups
  for each row execute function tp_signups_self_consent();

-- Activating the family app: the parent's own login, accepted, with data consent on file.
create or replace function impact_members_self_consent() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'parent' and new.family_id is not null and new.accepted_at is not null and new.revoked_at is null
     and (tg_op = 'INSERT' or old.accepted_at is null or old.revoked_at is not null) then
    perform set_config('impact.self_consent', 'on', true);
    update tp_families set data_consent_self_at = coalesce(data_consent_self_at, new.accepted_at), data_consent_self_source = coalesce(data_consent_self_source, 'app')
    where id = new.family_id and consent_data is true;
    perform set_config('impact.self_consent', '', true);
  end if;
  return new;
end $$;
drop trigger if exists impact_members_self_consent on impact_members;
create trigger impact_members_self_consent after insert or update of accepted_at, revoked_at on impact_members
  for each row execute function impact_members_self_consent();

revoke all on function tp_families_self_consent_guard() from public, anon, authenticated;
revoke all on function tp_signups_self_consent() from public, anon, authenticated;
revoke all on function impact_members_self_consent() from public, anon, authenticated;

-- Existing families: their earliest sign-up of their own, else their app activation.
select set_config('impact.self_consent', 'on', true);
update tp_families f set data_consent_self_at = x.at, data_consent_self_source = x.src
from (
  select distinct on (family_id) family_id, created_at as at, case channel when 'form' then 'join' when 'qr' then 'qr' else 'walk_in' end as src
  from tp_community_signups where channel in ('form', 'qr', 'register') order by family_id, created_at
) x
where f.id = x.family_id and f.consent_data is true and f.data_consent_self_at is null;
update tp_families f set data_consent_self_at = m.accepted_at, data_consent_self_source = 'app'
from impact_members m
where m.family_id = f.id and m.role = 'parent' and m.accepted_at is not null and m.revoked_at is null
  and f.consent_data is true and f.data_consent_self_at is null;
select set_config('impact.self_consent', '', true);

-- ── 3. One-off messages: marketing or service ───────────────────────────────
alter table impact_campaigns add column if not exists purpose text not null default 'marketing';
alter table impact_campaigns add column if not exists service_reason text;
alter table impact_campaigns add column if not exists service_note text;
alter table impact_campaigns add column if not exists sent_by uuid references auth.users(id) on delete set null;
alter table impact_campaigns drop constraint if exists impact_campaigns_purpose_check;
alter table impact_campaigns add constraint impact_campaigns_purpose_check check (
  (purpose = 'marketing' and service_reason is null)
  or (purpose = 'service' and coalesce(service_reason, '') in ('cancellation', 'venue_time_change', 'safety', 'other')
      and (service_reason <> 'other' or char_length(btrim(coalesce(service_note, ''))) between 3 and 300)));
alter table impact_campaigns drop constraint if exists impact_campaigns_service_note_check;
alter table impact_campaigns add constraint impact_campaigns_service_note_check check (service_note is null or char_length(service_note) <= 300);

-- ── 4. Weekend venues for coaches and parents, without HQ's notes ──────────
drop policy if exists tp_venues_parent on tp_venues;

-- The venues the caller runs (a coach, 245's tp_staff_venues) or comes to (a parent's
-- weekend venue), with "no session" dates from a week ago on. No notes of any kind.
create or replace function impact_weekend_venues(p_hq uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  with mine as (
    select sv.venue_id as id, 'coach'::text as as_role from tp_staff_venues sv
    where sv.staff_id in (select impact_my_staff()) and sv.hq_id in (select impact_hqs_for('coach'))
    union
    select f.community_venue_id, 'parent' from tp_families f
    where f.id in (select impact_my_families()) and f.community_venue_id is not null and f.erased_at is null and f.waitlisted_at is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', v.id, 'hq_id', v.hq_id, 'name', v.name, 'session_day', v.session_day, 'session_time', v.session_time, 'session_minutes', v.session_minutes,
    'status', v.status, 'address', v.address, 'postcode', v.postcode, 'town', v.town, 'as', m.as_role,
    'no_session', coalesce((select jsonb_agg(e.on_date order by e.on_date) from tp_venue_exceptions e
                            where e.venue_id = v.id and e.on_date >= (now() at time zone 'Europe/London')::date - 7), '[]'::jsonb)
  ) order by v.name), '[]'::jsonb)
  from (select distinct on (id) id, as_role from mine order by id, as_role) m
  join tp_venues v on v.id = m.id
  where p_hq is null or v.hq_id = p_hq
$$;
revoke all on function impact_weekend_venues(uuid) from public, anon;
grant execute on function impact_weekend_venues(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Check after applying:
--   select count(*) filter (where data_consent_self_at is not null), count(*) from tp_families;
--   select column_name from information_schema.columns where table_name = 'impact_campaigns' and column_name in ('purpose', 'service_reason', 'service_note', 'sent_by');  → 4
