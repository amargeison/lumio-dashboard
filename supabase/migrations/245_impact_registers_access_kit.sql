-- DRAFT — for review; apply by hand in the SQL editor. Rollback: supabase/drafts/245_rollback.sql
--
-- 245_impact_registers_access_kit.sql
-- From the Lumio Test run of 30 Nov:
--
--   1. Weekend registers that work with QR check-in and Volunteers both off.
--        tp_staff_venues     which coaches run which weekend venues (HQ sets it)
--        tp_register_log     every mark, change and walk-in: who, when, what
--        tp_attendance.recorded_by
--        one weekend session per venue per day (created when a register is opened,
--        only on the venue's day, not on a "no session" date, only while running)
--      Three functions do the work, each checking the caller first:
--        impact_weekend_register(venue, date)   the list: that venue's families only
--        impact_weekend_mark(session, child, present)
--        impact_weekend_walk_in(session, guardian, email, children[])   (an email already
--          on file never changes that family: new children wait for HQ, tp_walk_ins,
--          impact_walk_in_resolve)
--      HQ may open and change any register; a coach only for their own venues, and
--      only up to 7 days after the session. Nobody takes a register for a future date.
--      Coaches can now read their venues (and "no session" dates) and their own
--      assignments; parents can read their own weekend venue and its dates.
--      "We're here": on the day, from 30 minutes before the start until the end, a family
--      can tell the coach which children are there (impact_weekend_here, one tap per
--      family per session). It marks nobody present: the register shows it as "Says
--      they're here" for the coach to confirm. Only confirmed children are attendance.
--
--   1b. Email and text opt-in now default to off for new families (existing rows
--       unchanged), with when and how email opt-in was given.
--
--   2. Office users. A new member role 'hq': full HQ rights for one org, invited by
--      email from People & access (impact_hqs_for('hq') now includes them), revocable.
--      Lumio admins stay as they are and can't be created from the browser.
--
--   3. Equipment & Kit: kit lists and inventory items, HQ-edited, coaches read them.
--
--   4. Settings log: new sections for the new edit screens (schools, coaches, families,
--      registers, equipment); a logo change is now one entry, not two (logoPath, icon
--      and favicon32 count as Organisation, not Other).
--
-- Apply after 244. One transaction: if anything fails, nothing changes. Safe to run twice.

begin;

-- ── 1. Weekend registers ────────────────────────────────────────────────────
create table if not exists tp_staff_venues (
  id          uuid primary key default gen_random_uuid(),
  hq_id       uuid not null references auth.users(id) on delete cascade,
  staff_id    uuid not null references tp_staff(id) on delete cascade,
  venue_id    uuid not null references tp_venues(id) on delete cascade,
  created_at  timestamptz not null default now(),
  unique (staff_id, venue_id)
);
create index if not exists idx_tp_staff_venues_venue on tp_staff_venues (venue_id);
alter table tp_staff_venues enable row level security;
drop policy if exists tp_staff_venues_hq on tp_staff_venues;
create policy tp_staff_venues_hq on tp_staff_venues for all to authenticated
  using (hq_id in (select impact_hqs_for('hq'))) with check (hq_id in (select impact_hqs_for('hq')));
drop policy if exists tp_staff_venues_coach on tp_staff_venues;
create policy tp_staff_venues_coach on tp_staff_venues for select to authenticated using (staff_id in (select impact_my_staff()));
revoke all on tp_staff_venues from public, anon, authenticated;
grant select, insert, delete on tp_staff_venues to authenticated;

-- The coach, the venue and the row are all in one org.
create or replace function tp_staff_venues_same_org() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from tp_staff where id = new.staff_id and hq_id = new.hq_id)
     or not exists (select 1 from tp_venues where id = new.venue_id and hq_id = new.hq_id) then
    raise exception 'That coach or venue isn’t in this organisation.';
  end if;
  return new;
end $$;
drop trigger if exists tp_staff_venues_same_org on tp_staff_venues;
create trigger tp_staff_venues_same_org before insert or update on tp_staff_venues for each row execute function tp_staff_venues_same_org();

alter table tp_attendance add column if not exists recorded_by uuid references auth.users(id) on delete set null;

-- One weekend session per venue per day (none exist yet on any org).
create unique index if not exists uq_tp_sessions_weekend_day on tp_sessions (hq_id, venue_id, session_date) where kind = 'weekend' and venue_id is not null;

create table if not exists tp_register_log (
  id          uuid primary key default gen_random_uuid(),
  hq_id       uuid not null references auth.users(id) on delete cascade,
  session_id  uuid not null references tp_sessions(id) on delete cascade,
  child_id    uuid references tp_children(id) on delete cascade,
  family_id   uuid references tp_families(id) on delete cascade,
  action      text not null check (action in ('present', 'absent', 'walk_in', 'opened', 'confirmed', 'walk_in_pending', 'walk_in_linked', 'walk_in_new', 'walk_in_dismissed')),
  was         boolean,                                                          -- the mark before, if any
  by_user     uuid references auth.users(id) on delete set null,
  by_staff    uuid references tp_staff(id) on delete set null,                 -- null = HQ
  at          timestamptz not null default now()
);
create index if not exists idx_tp_register_log_session on tp_register_log (session_id, at);
alter table tp_register_log enable row level security;
drop policy if exists tp_register_log_hq on tp_register_log;
create policy tp_register_log_hq on tp_register_log for select to authenticated using (hq_id in (select impact_hqs_for('hq')));
revoke all on tp_register_log from public, anon, authenticated;
grant select on tp_register_log to authenticated;

-- "We're here" taps: one per family per venue per day, kept with the time; never attendance.
create table if not exists tp_weekend_arrivals (
  id            uuid primary key default gen_random_uuid(),
  hq_id         uuid not null references auth.users(id) on delete cascade,
  family_id     uuid not null references tp_families(id) on delete cascade,
  venue_id      uuid not null references tp_venues(id) on delete cascade,
  session_date  date not null,
  child_ids     uuid[] not null check (cardinality(child_ids) between 1 and 12),
  by_user       uuid references auth.users(id) on delete set null,
  at            timestamptz not null default now(),
  unique (family_id, venue_id, session_date)
);
create index if not exists idx_tp_weekend_arrivals_venue on tp_weekend_arrivals (venue_id, session_date);
alter table tp_weekend_arrivals enable row level security;
drop policy if exists tp_weekend_arrivals_hq on tp_weekend_arrivals;
create policy tp_weekend_arrivals_hq on tp_weekend_arrivals for select to authenticated using (hq_id in (select impact_hqs_for('hq')));
drop policy if exists tp_weekend_arrivals_parent on tp_weekend_arrivals;
create policy tp_weekend_arrivals_parent on tp_weekend_arrivals for select to authenticated using (family_id in (select impact_my_families()));
revoke all on tp_weekend_arrivals from public, anon, authenticated;
grant select on tp_weekend_arrivals to authenticated;

-- A walk-in's sign-up is recorded as taken at the register.
alter table tp_community_signups drop constraint if exists tp_community_signups_channel_check;
alter table tp_community_signups add constraint tp_community_signups_channel_check check (channel in ('form', 'qr', 'import', 'hq', 'register'));

-- Today in the UK.
create or replace function impact_uk_today() returns date language sql stable as $$ select (now() at time zone 'Europe/London')::date $$;

-- Is this a session date for the venue? Its day ("Saturday", "Sat", "Saturdays"), running, no "no session" date.
create or replace function impact_weekend_day_ok(p_venue uuid, p_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from tp_venues v
    where v.id = p_venue and v.status = 'running'
      and lower(left(btrim(coalesce(v.session_day, '')), 3)) = lower(to_char(p_date, 'Dy'))
      and not exists (select 1 from tp_venue_exceptions e where e.venue_id = v.id and e.on_date = p_date))
$$;

-- Now (a function so the tests can set the clock).
create or replace function impact_now() returns timestamptz language sql stable as $$ select now() $$;

-- When a venue's session runs on a date, read from its time ("10am-11am", "1.30pm-2.30pm",
-- "11:00", "1-2pm"). No end given: the venue's session length, else an hour. No time: no row.
create or replace function impact_session_window(p_venue uuid, p_date date) returns table (starts timestamptz, ends timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v tp_venues; m text[]; hs int[] := '{}'; ms int[] := '{}'; ap text[] := '{}'; i int; h int; st timestamptz; en timestamptz;
begin
  select * into v from tp_venues where id = p_venue;
  if v.id is null then return; end if;
  for m in select regexp_matches(lower(coalesce(v.session_time, '')), '(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?', 'g') loop
    exit when cardinality(hs) = 2;
    if m[1]::int > 23 or coalesce(m[2], '0')::int > 59 then continue; end if;
    hs := hs || m[1]::int; ms := ms || coalesce(m[2], '0')::int; ap := ap || coalesce(m[3], '');
  end loop;
  if cardinality(hs) = 0 then return; end if;
  if cardinality(hs) = 2 and ap[1] = '' and ap[2] <> '' then ap[1] := ap[2]; end if;   -- "1-2pm"
  for i in 1 .. cardinality(hs) loop
    h := hs[i];
    if ap[i] = 'pm' and h < 12 then h := h + 12; elsif ap[i] = 'am' and h = 12 then h := 0; end if;
    hs[i] := h;
  end loop;
  st := (p_date + make_time(hs[1], ms[1], 0)) at time zone 'Europe/London';
  en := case when cardinality(hs) = 2 then (p_date + make_time(hs[2], ms[2], 0)) at time zone 'Europe/London' end;
  if en is null or en <= st then en := st + make_interval(mins => coalesce(nullif(v.session_minutes, 0), 60)); end if;
  starts := st; ends := en; return next;
end $$;

-- Who is asking about this venue: its org, and the staff id when it's a coach (null for HQ). No row = no access.
create or replace function impact_register_access(p_venue uuid) returns table (hq uuid, staff uuid)
language sql stable security definer set search_path = public as $$
  select v.hq_id, null::uuid from tp_venues v where v.id = p_venue and v.hq_id in (select impact_hqs_for('hq'))
  union all
  select v.hq_id, sv.staff_id from tp_venues v join tp_staff_venues sv on sv.venue_id = v.id and sv.hq_id = v.hq_id
  where v.id = p_venue and sv.staff_id in (select impact_my_staff()) and v.hq_id in (select impact_hqs_for('coach'))
    and not exists (select 1 from tp_venues v2 where v2.id = p_venue and v2.hq_id in (select impact_hqs_for('hq')))
  limit 1
$$;

-- The families on a venue's register: signed up there, said they're coming there, school
-- families who said "weekends too" (with no other venue), or already registered there.
create or replace function impact_venue_families(p_hq uuid, p_venue uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select f.id from tp_families f
  where f.hq_id = p_hq and f.erased_at is null and f.waitlisted_at is null and (
       f.community_venue_id = p_venue
    or (f.weekend_too is true and f.community_venue_id is null)
    or exists (select 1 from tp_weekend_intents i where i.family_id = f.id and i.venue_id = p_venue)
    or exists (select 1 from tp_attendance a join tp_sessions s on s.id = a.session_id join tp_children c on c.id = a.child_id
               where s.kind = 'weekend' and s.venue_id = p_venue and c.family_id = f.id))
$$;

create or replace function impact_weekend_register(p_venue uuid, p_date date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a record; v tp_venues; sid uuid; today date := impact_uk_today(); editable boolean;
begin
  select * into a from impact_register_access(p_venue);
  if a.hq is null then raise exception 'That venue could not be found.' using errcode = 'P0002'; end if;
  select * into v from tp_venues where id = p_venue;
  if p_date > today then raise exception 'A register can’t be taken before the day.' using errcode = '22023'; end if;
  select id into sid from tp_sessions where hq_id = a.hq and venue_id = p_venue and kind = 'weekend' and session_date = p_date;
  if sid is null then
    if not impact_weekend_day_ok(p_venue, p_date) then raise exception 'There’s no session at this venue on that date.' using errcode = '22023'; end if;
    if a.staff is not null and p_date < today - 7 then raise exception 'Registers can be taken up to 7 days after the session.' using errcode = '22023'; end if;
    insert into tp_sessions (hq_id, kind, venue_id, session_date, lead_staff_id) values (a.hq, 'weekend', p_venue, p_date, a.staff)
      on conflict (hq_id, venue_id, session_date) where kind = 'weekend' and venue_id is not null do nothing
      returning id into sid;
    if sid is null then select id into sid from tp_sessions where hq_id = a.hq and venue_id = p_venue and kind = 'weekend' and session_date = p_date; end if;
    insert into tp_register_log (hq_id, session_id, action, by_user, by_staff) values (a.hq, sid, 'opened', auth.uid(), a.staff);
  end if;
  editable := a.staff is null or p_date >= today - 7;
  return jsonb_build_object(
    'session_id', sid, 'date', p_date, 'editable', editable,
    'venue', jsonb_build_object('id', v.id, 'name', v.name, 'day', v.session_day, 'time', v.session_time, 'minutes', v.session_minutes, 'status', v.status),
    'ends', (select w.ends from impact_session_window(p_venue, p_date) w),
    'families', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'guardian_name', f.guardian_name, 'phone', f.phone, 'emergency_contact', f.emergency_contact,
        'source', f.source, 'weekend_too', f.weekend_too, 'here', f.community_venue_id = p_venue,
        'here_at', (select w.at from tp_weekend_arrivals w where w.family_id = f.id and w.venue_id = p_venue and w.session_date = p_date),
        'children', coalesce((
          select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'year_group', c.year_group, 'medical_notes', c.medical_notes, 'send', c.send,
                   'photo_consent', coalesce(c.photo_consent, false) and coalesce(f.consent_photo, false),
                   'present', (select t.present from tp_attendance t where t.session_id = sid and t.child_id = c.id),
                   'says_here', exists (select 1 from tp_weekend_arrivals w where w.family_id = f.id and w.venue_id = p_venue and w.session_date = p_date and c.id = any (w.child_ids))) order by c.name)
          from tp_children c where c.family_id = f.id and c.hq_id = a.hq), '[]'::jsonb)
      ) order by f.guardian_name)
      from tp_families f where f.id in (select impact_venue_families(a.hq, p_venue))), '[]'::jsonb),
    'last', (select max(s.session_date) from tp_sessions s where s.hq_id = a.hq and s.venue_id = p_venue and s.kind = 'weekend'
             and exists (select 1 from tp_attendance t where t.session_id = s.id)));
end $$;

create or replace function impact_weekend_mark(p_session uuid, p_child uuid, p_present boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s tp_sessions; a record; c tp_children; prev boolean;
begin
  select * into s from tp_sessions where id = p_session and kind = 'weekend';
  if s.id is null then raise exception 'That register could not be found.' using errcode = 'P0002'; end if;
  select * into a from impact_register_access(s.venue_id);
  if a.hq is null or a.hq <> s.hq_id then raise exception 'That register could not be found.' using errcode = 'P0002'; end if;
  if a.staff is not null and s.session_date < impact_uk_today() - 7 then raise exception 'This register can no longer be changed (7 days have passed).' using errcode = '42501'; end if;
  select * into c from tp_children where id = p_child and hq_id = s.hq_id;
  if c.id is null or c.family_id not in (select impact_venue_families(s.hq_id, s.venue_id)) then raise exception 'That child isn’t on this register.' using errcode = 'P0002'; end if;
  if p_present is null then raise exception 'Choose present or absent.' using errcode = '22023'; end if;
  select present into prev from tp_attendance where session_id = p_session and child_id = p_child;
  if prev is not distinct from p_present then return jsonb_build_object('ok', true, 'unchanged', true); end if;
  insert into tp_attendance (hq_id, session_id, child_id, present, via, recorded_at, recorded_by)
    values (s.hq_id, p_session, p_child, p_present, 'register', now(), auth.uid())
    on conflict (session_id, child_id) do update set present = excluded.present, via = 'register', recorded_at = now(), recorded_by = auth.uid();
  insert into tp_register_log (hq_id, session_id, child_id, family_id, action, was, by_user, by_staff)
    values (s.hq_id, p_session, p_child, c.family_id,
            case when not p_present then 'absent'
                 when exists (select 1 from tp_weekend_arrivals w where w.family_id = c.family_id and w.venue_id = s.venue_id and w.session_date = s.session_date and p_child = any (w.child_ids)) then 'confirmed'
                 else 'present' end, prev, auth.uid(), a.staff);
  return jsonb_build_object('ok', true);
end $$;

-- "We're here", from the family app: which of their children are at today's session.
-- Their venue's day, running, not a "no session" date, from 30 minutes before the start
-- until the end; the family is on that venue's register; once per session.
create or replace function impact_weekend_here(p_venue uuid, p_children uuid[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare fam uuid; hq uuid; w record; today date := (impact_now() at time zone 'Europe/London')::date; kids uuid[];
begin
  select f.id, f.hq_id into fam, hq from tp_families f where f.id in (select impact_my_families()) and f.erased_at is null
    and f.id in (select impact_venue_families(f.hq_id, p_venue)) and exists (select 1 from tp_venues v where v.id = p_venue and v.hq_id = f.hq_id) limit 1;
  if fam is null then raise exception 'That venue could not be found.' using errcode = 'P0002'; end if;
  if not impact_weekend_day_ok(p_venue, today) then raise exception 'There’s no session at your venue today.' using errcode = '22023'; end if;
  select * into w from impact_session_window(p_venue, today);
  if w.starts is null or impact_now() < w.starts - interval '30 minutes' or impact_now() > w.ends then
    raise exception 'You can say you’re here from 30 minutes before the session until it ends.' using errcode = '22023';
  end if;
  select coalesce(array_agg(c.id), '{}') into kids from tp_children c where c.family_id = fam and c.id = any (coalesce(p_children, '{}'));
  if cardinality(kids) = 0 or cardinality(kids) <> cardinality(array(select distinct x from unnest(p_children) x)) then
    raise exception 'Tick which of your children are here.' using errcode = '22023';
  end if;
  insert into tp_weekend_arrivals (hq_id, family_id, venue_id, session_date, child_ids, by_user)
    values (hq, fam, p_venue, today, kids, auth.uid())
    on conflict (family_id, venue_id, session_date) do nothing;
  if not found then raise exception 'You’ve already told the coach you’re here.' using errcode = '23505'; end if;
  return jsonb_build_object('ok', true, 'at', impact_now());
end $$;

-- A family not on the list, at the register. A new email: saved as a community family at
-- this venue, consent given in person (recorded with the date and who took it), not opted
-- in to email, each child marked present. An email already on file is NEVER changed from
-- here: the coach gets back only the first names of that family's children already on this
-- venue's register (to mark present the usual way), and any other child goes into a pending
-- walk-in for HQ to link to that family or save as a new one. Nothing about the matched
-- family (name, email, phone) is returned.
create table if not exists tp_walk_ins (
  id                  uuid primary key default gen_random_uuid(),
  hq_id               uuid not null references auth.users(id) on delete cascade,
  session_id          uuid not null references tp_sessions(id) on delete cascade,
  venue_id            uuid not null references tp_venues(id) on delete cascade,
  matched_family_id   uuid references tp_families(id) on delete set null,
  guardian_name       text not null check (char_length(guardian_name) between 2 and 200),
  email               text not null check (char_length(email) <= 320),
  child_names         text[] not null check (cardinality(child_names) between 1 and 8),
  status              text not null default 'pending' check (status in ('pending', 'linked', 'new', 'dismissed')),
  created_by          uuid references auth.users(id) on delete set null,
  created_staff       uuid references tp_staff(id) on delete set null,
  created_at          timestamptz not null default now(),
  resolved_family_id  uuid references tp_families(id) on delete set null,
  resolved_by         uuid references auth.users(id) on delete set null,
  resolved_at         timestamptz
);
create index if not exists idx_tp_walk_ins_pending on tp_walk_ins (hq_id) where status = 'pending';
alter table tp_walk_ins enable row level security;
drop policy if exists tp_walk_ins_hq on tp_walk_ins;
create policy tp_walk_ins_hq on tp_walk_ins for select to authenticated using (hq_id in (select impact_hqs_for('hq')));
revoke all on tp_walk_ins from public, anon, authenticated;
grant select on tp_walk_ins to authenticated;

create or replace function impact_weekend_walk_in(p_session uuid, p_guardian text, p_email text, p_children text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s tp_sessions; a record; fam uuid; kid uuid; n text; who text; v_email text := lower(btrim(coalesce(p_email, ''))); v_guardian text := btrim(coalesce(p_guardian, ''));
        names text[] := '{}'; on_list boolean; known jsonb := '[]'::jsonb; pending text[] := '{}'; wid uuid;
begin
  select * into s from tp_sessions where id = p_session and kind = 'weekend';
  if s.id is null then raise exception 'That register could not be found.' using errcode = 'P0002'; end if;
  select * into a from impact_register_access(s.venue_id);
  if a.hq is null or a.hq <> s.hq_id then raise exception 'That register could not be found.' using errcode = 'P0002'; end if;
  if a.staff is not null and s.session_date < impact_uk_today() - 7 then raise exception 'This register can no longer be changed (7 days have passed).' using errcode = '42501'; end if;
  if char_length(v_guardian) not between 2 and 200 then raise exception 'Add the parent’s name.' using errcode = '22023'; end if;
  if v_email !~ '^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$' or char_length(v_email) > 320 then raise exception 'Add the parent’s email address.' using errcode = '22023'; end if;
  foreach n in array coalesce(p_children, '{}') loop
    n := btrim(coalesce(n, ''));
    continue when n = '';
    if char_length(n) > 200 then raise exception 'A child’s name is too long.' using errcode = '22023'; end if;
    if not lower(n) = any (select lower(x) from unnest(names) x) then names := names || n; end if;
  end loop;
  if cardinality(names) = 0 or cardinality(names) > 8 then raise exception 'Add each child’s name (up to 8).' using errcode = '22023'; end if;
  select coalesce((select name from tp_staff where id = a.staff), 'HQ') into who;

  select f.id into fam from tp_families f where f.hq_id = s.hq_id and lower(f.email) = v_email and f.erased_at is null order by f.created_at limit 1;
  if fam is not null then
    on_list := fam in (select impact_venue_families(s.hq_id, s.venue_id));
    -- Children of that family already on this register: first names only, to mark the usual way.
    if on_list then
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'first_name', split_part(btrim(c.name), ' ', 1)) order by c.name), '[]'::jsonb) into known
      from tp_children c where c.family_id = fam and c.hq_id = s.hq_id;
    end if;
    -- Every typed name not matching one of those children waits for HQ.
    select coalesce(array_agg(x), '{}') into pending from unnest(names) x
    where not on_list or not exists (select 1 from tp_children c where c.family_id = fam and c.hq_id = s.hq_id
                                      and lower(split_part(btrim(c.name), ' ', 1)) = lower(split_part(btrim(x), ' ', 1)));
    if cardinality(pending) > 0 then
      insert into tp_walk_ins (hq_id, session_id, venue_id, matched_family_id, guardian_name, email, child_names, created_by, created_staff)
        values (s.hq_id, p_session, s.venue_id, fam, v_guardian, v_email, pending, auth.uid(), a.staff) returning id into wid;
      insert into tp_register_log (hq_id, session_id, action, by_user, by_staff) values (s.hq_id, p_session, 'walk_in_pending', auth.uid(), a.staff);
    end if;
    return jsonb_build_object('ok', true, 'matched', true, 'children', known, 'pending', cardinality(pending));
  end if;

  insert into tp_families (hq_id, guardian_name, email, consent_data, consent_at, opt_in_email, opt_in_sms, opt_in_app, source, community_venue_id, signed_up_at, notes)
  values (s.hq_id, v_guardian, v_email, true, now(), false, false, true, 'community', s.venue_id, now(),
          format('Walk-in at the weekend register on %s: consent given in person, recorded by %s.', to_char(s.session_date, 'DD Mon YYYY'), who))
  returning id into fam;
  insert into tp_community_signups (hq_id, family_id, venue_id, channel, consent_text_version) values (s.hq_id, fam, s.venue_id, 'register', 'in-person');
  foreach n in array names loop
    insert into tp_children (hq_id, family_id, name, fee_status) values (s.hq_id, fam, n, 'unknown') returning id into kid;
    insert into tp_attendance (hq_id, session_id, child_id, present, via, recorded_at, recorded_by) values (s.hq_id, p_session, kid, true, 'register', now(), auth.uid());
    insert into tp_register_log (hq_id, session_id, child_id, family_id, action, by_user, by_staff) values (s.hq_id, p_session, kid, fam, 'walk_in', auth.uid(), a.staff);
  end loop;
  return jsonb_build_object('ok', true, 'matched', false, 'family_id', fam, 'children_added', cardinality(names));
end $$;

-- HQ: a pending walk-in becomes children of the matched family ('link'), a new community
-- family at that venue ('new'), or is dismissed. Its children are marked present at the
-- session it came from. Logged.
create or replace function impact_walk_in_resolve(p_walk_in uuid, p_action text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare w tp_walk_ins; fam uuid; kid uuid; n text; s tp_sessions;
begin
  select * into w from tp_walk_ins where id = p_walk_in and hq_id in (select impact_hqs_for('hq')) for update;
  if w.id is null then raise exception 'That walk-in could not be found.' using errcode = 'P0002'; end if;
  if w.status <> 'pending' then raise exception 'That walk-in has already been dealt with.' using errcode = '23505'; end if;
  select * into s from tp_sessions where id = w.session_id;
  if p_action = 'dismiss' then
    update tp_walk_ins set status = 'dismissed', resolved_by = auth.uid(), resolved_at = now() where id = w.id;
    insert into tp_register_log (hq_id, session_id, action, by_user) values (w.hq_id, w.session_id, 'walk_in_dismissed', auth.uid());
    return jsonb_build_object('ok', true);
  elsif p_action = 'link' then
    if w.matched_family_id is null or not exists (select 1 from tp_families where id = w.matched_family_id and hq_id = w.hq_id and erased_at is null) then
      raise exception 'That family is no longer on file: save it as a new family instead.' using errcode = '22023';
    end if;
    fam := w.matched_family_id;
  elsif p_action = 'new' then
    insert into tp_families (hq_id, guardian_name, email, consent_data, consent_at, opt_in_email, opt_in_sms, opt_in_app, source, community_venue_id, signed_up_at, notes)
    values (w.hq_id, w.guardian_name, w.email, true, w.created_at, false, false, true, 'community', w.venue_id, w.created_at,
            format('Walk-in at the weekend register on %s: consent given in person. Saved as a new family by HQ.', to_char(s.session_date, 'DD Mon YYYY')))
    returning id into fam;
    insert into tp_community_signups (hq_id, family_id, venue_id, channel, consent_text_version) values (w.hq_id, fam, w.venue_id, 'register', 'in-person');
  else
    raise exception 'Choose link, new or dismiss.' using errcode = '22023';
  end if;
  foreach n in array w.child_names loop
    select id into kid from tp_children where family_id = fam and hq_id = w.hq_id and lower(name) = lower(n) limit 1;
    if kid is null then insert into tp_children (hq_id, family_id, name, fee_status) values (w.hq_id, fam, n, 'unknown') returning id into kid; end if;
    insert into tp_attendance (hq_id, session_id, child_id, present, via, recorded_at, recorded_by) values (w.hq_id, w.session_id, kid, true, 'register', now(), auth.uid())
      on conflict (session_id, child_id) do update set present = true, via = 'register', recorded_at = now(), recorded_by = auth.uid();
    insert into tp_register_log (hq_id, session_id, child_id, family_id, action, by_user) values (w.hq_id, w.session_id, kid, fam, case when p_action = 'link' then 'walk_in_linked' else 'walk_in_new' end, auth.uid());
  end loop;
  update tp_walk_ins set status = case when p_action = 'link' then 'linked' else 'new' end, resolved_family_id = fam, resolved_by = auth.uid(), resolved_at = now() where id = w.id;
  return jsonb_build_object('ok', true, 'family_id', fam);
end $$;

revoke all on function impact_uk_today() from public, anon;
revoke all on function impact_now() from public, anon;
revoke all on function impact_session_window(uuid, date) from public, anon;
revoke all on function impact_weekend_here(uuid, uuid[]) from public, anon;
grant execute on function impact_now() to authenticated;
grant execute on function impact_session_window(uuid, date) to authenticated;
grant execute on function impact_weekend_here(uuid, uuid[]) to authenticated;
revoke all on function impact_weekend_day_ok(uuid, date) from public, anon;
revoke all on function impact_register_access(uuid) from public, anon;
revoke all on function impact_venue_families(uuid, uuid) from public, anon, authenticated;
revoke all on function impact_weekend_register(uuid, date) from public, anon;
revoke all on function impact_weekend_mark(uuid, uuid, boolean) from public, anon;
revoke all on function impact_weekend_walk_in(uuid, text, text, text[]) from public, anon;
revoke all on function impact_walk_in_resolve(uuid, text) from public, anon;
grant execute on function impact_uk_today() to authenticated;
grant execute on function impact_weekend_day_ok(uuid, date) to authenticated;
grant execute on function impact_register_access(uuid) to authenticated;
grant execute on function impact_weekend_register(uuid, date) to authenticated;
grant execute on function impact_weekend_mark(uuid, uuid, boolean) to authenticated;
grant execute on function impact_weekend_walk_in(uuid, text, text, text[]) to authenticated;
grant execute on function impact_walk_in_resolve(uuid, text) to authenticated;

-- Coaches see their assigned venues (as well as those of their sessions) and their "no session" dates.
create or replace function impact_coach_venues() returns setof uuid
language sql stable security definer set search_path = public as $$
  select venue_id from tp_sessions where venue_id is not null and id in (select impact_coach_sessions())
  union
  select venue_id from tp_staff_venues where staff_id in (select impact_my_staff())
$$;
drop policy if exists tp_venue_exceptions_coach on tp_venue_exceptions;
create policy tp_venue_exceptions_coach on tp_venue_exceptions for select to authenticated using (venue_id in (select impact_coach_venues()));

-- Parents see their own weekend venue and its dates.
create or replace function impact_parent_venues() returns setof uuid
language sql stable security definer set search_path = public as $$
  select community_venue_id from tp_families where id in (select impact_my_families()) and community_venue_id is not null
$$;
revoke all on function impact_parent_venues() from public, anon;
grant execute on function impact_parent_venues() to authenticated;
drop policy if exists tp_venues_parent on tp_venues;
create policy tp_venues_parent on tp_venues for select to authenticated using (id in (select impact_parent_venues()));
drop policy if exists tp_venue_exceptions_parent on tp_venue_exceptions;
create policy tp_venue_exceptions_parent on tp_venue_exceptions for select to authenticated using (venue_id in (select impact_parent_venues()));

-- ── 1b. Email and text consent: opt-in, not opt-out ─────────────────────────
-- New families are no longer opted in to email or texts unless something sets it (the
-- /join tick-boxes, an import's opt-in column or its "already opted in" confirmation,
-- Mailchimp's subscriber status). Existing rows are unchanged. The app stays on (it's
-- the family's own app). When and how email opt-in was given is kept with it.
alter table tp_families alter column opt_in_email set default false;
alter table tp_families alter column opt_in_sms set default false;
alter table tp_families add column if not exists email_opt_in_at timestamptz;
alter table tp_families add column if not exists email_opt_in_source text check (email_opt_in_source is null or char_length(email_opt_in_source) <= 200);

-- ── 2. Office users ('hq') ──────────────────────────────────────────────────
alter table impact_members drop constraint if exists impact_members_role_check;
alter table impact_members add constraint impact_members_role_check check (role in ('coach', 'parent', 'school', 'admin', 'website', 'hq'));
alter table impact_members drop constraint if exists impact_members_target_ok;
alter table impact_members add constraint impact_members_target_ok check (
  (role = 'coach' and staff_id is not null) or (role = 'parent' and family_id is not null) or (role = 'school' and school_id is not null)
  or (role in ('admin', 'website', 'hq') and staff_id is null and family_id is null and school_id is null));
alter table impact_invites drop constraint if exists impact_invites_role_check;
alter table impact_invites add constraint impact_invites_role_check check (role in ('coach', 'parent', 'school', 'website', 'hq'));
alter table impact_invites drop constraint if exists impact_invites_target_ok;
alter table impact_invites add constraint impact_invites_target_ok check (
  (role = 'coach' and staff_id is not null) or (role = 'parent' and family_id is not null) or (role = 'school' and school_id is not null)
  or (role in ('website', 'hq') and staff_id is null and family_id is null and school_id is null));

create or replace function impact_hqs_for(p_role text default null) returns setof uuid
language sql stable security definer set search_path = public as $$
  select auth.uid() where (p_role is null or p_role = 'hq') and exists (select 1 from impact_orgs where hq_id = auth.uid())
  union
  select hq_id from impact_members
  where user_id = auth.uid() and accepted_at is not null and revoked_at is null
    and (p_role is null or role = p_role or (p_role = 'hq' and role in ('admin', 'hq')))
$$;

-- ── 3. Equipment & Kit ──────────────────────────────────────────────────────
create table if not exists tp_kit_lists (
  id          uuid primary key default gen_random_uuid(),
  hq_id       uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 120),
  items       text[] not null default '{}' check (cardinality(items) <= 80),
  notes       text check (notes is null or char_length(notes) <= 2000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table if not exists tp_kit_items (
  id            uuid primary key default gen_random_uuid(),
  hq_id         uuid not null references auth.users(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 160),
  category      text not null default 'Other' check (char_length(btrim(category)) between 1 and 80),
  quantity      int not null default 0 check (quantity between 0 and 100000),
  min_quantity  int check (min_quantity is null or min_quantity between 0 and 100000),
  location      text check (location is null or char_length(location) <= 160),
  venue_id      uuid references tp_venues(id) on delete set null,
  status        text not null default 'in-stock' check (status in ('in-stock', 'running-low', 'to-order', 'repair')),
  notes         text check (notes is null or char_length(notes) <= 2000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_tp_kit_lists_hq on tp_kit_lists (hq_id);
create index if not exists idx_tp_kit_items_hq on tp_kit_items (hq_id, category);
alter table tp_kit_lists enable row level security;
alter table tp_kit_items enable row level security;
drop policy if exists tp_kit_lists_hq on tp_kit_lists;
create policy tp_kit_lists_hq on tp_kit_lists for all to authenticated using (hq_id in (select impact_hqs_for('hq'))) with check (hq_id in (select impact_hqs_for('hq')));
drop policy if exists tp_kit_items_hq on tp_kit_items;
create policy tp_kit_items_hq on tp_kit_items for all to authenticated using (hq_id in (select impact_hqs_for('hq'))) with check (hq_id in (select impact_hqs_for('hq')));
drop policy if exists tp_kit_lists_coach on tp_kit_lists;
create policy tp_kit_lists_coach on tp_kit_lists for select to authenticated using (hq_id in (select impact_hqs_for('coach')));
revoke all on tp_kit_lists, tp_kit_items from public, anon, authenticated;
grant select, insert, update, delete on tp_kit_lists, tp_kit_items to authenticated;

create or replace function tp_kit_items_same_org() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.venue_id is not null and not exists (select 1 from tp_venues where id = new.venue_id and hq_id = new.hq_id) then
    raise exception 'That venue isn’t in this organisation.';
  end if;
  return new;
end $$;
drop trigger if exists tp_kit_items_same_org on tp_kit_items;
create trigger tp_kit_items_same_org before insert or update on tp_kit_items for each row execute function tp_kit_items_same_org();

-- ── 4. Settings log ─────────────────────────────────────────────────────────
alter table impact_settings_log drop constraint if exists impact_settings_log_section_check;
alter table impact_settings_log add constraint impact_settings_log_section_check check (section in (
  'organisation', 'people', 'modules', 'messaging', 'booklet', 'venues', 'data', 'integrations', 'ai', 'other',
  'schools', 'coaches', 'families', 'registers', 'equipment'));

create or replace function impact_settings_section(k text) returns text language sql immutable as $$
  select case
    when k = 'modules' then 'modules'
    when k in ('messaging', 'sms') then 'messaging'
    when k in ('ai') then 'ai'
    when k in ('termDates', 'sessionDefaults') then 'venues'
    when k in ('integrations', 'twilio') then 'integrations'
    when k in ('org', 'orgUpper', 'legal', 'portal', 'hq', 'email', 'phone', 'address', 'town', 'domain', 'website',
               'logo', 'logoDark', 'logoAlt', 'logoPath', 'favicon', 'favicon32', 'faviconAlt', 'icon', 'colours', 'tagline', 'hashtag', 'socialHandle',
               'shortName', 'charityNumber', 'charityStatus', 'companyNumber', 'privacyUrl', 'safeguarding', 'social',
               'volunteer', 'volunteers', 'volunteerUpper', 'volunteersUpper') then 'organisation'
    else 'other' end
$$;

commit;

notify pgrst, 'reload schema';

-- Check after applying:
--   select count(*) from pg_proc where proname in ('impact_weekend_register', 'impact_weekend_mark', 'impact_weekend_walk_in', 'impact_weekend_here');   → 4
--   select to_regclass('tp_staff_venues'), to_regclass('tp_register_log'), to_regclass('tp_weekend_arrivals'), to_regclass('tp_walk_ins'), to_regclass('tp_kit_lists'), to_regclass('tp_kit_items');
