-- DRAFT — for review; apply by hand in the SQL editor. Rollback: supabase/drafts/248_rollback.sql
--
-- 248_impact_weekends_too_venue.sql
-- School families who said "weekends too" but have no venue yet (agreed 1 Dec):
--
--   1. They come off every venue's register. impact_venue_families() no longer includes
--      them at every venue. A venue's register is: families signed up there, families who
--      said they're coming there, and families with a child marked PRESENT at a weekend
--      session there (an absent mark alone no longer puts a family on a register).
--
--   2. Until they pick a venue, every register shows them in a separate list,
--      "Weekends too, no venue yet" ('unplaced' in impact_weekend_register(); the portal
--      shows it collapsed). That list carries the least needed to spot a child: first name,
--      surname initial and year group (the parent's name the same way). No phone, emergency
--      contact, medical notes or photo flag. The coach sees those for one child by opening
--      them (impact_register_child(), logged as 'child_opened') or once they're marked
--      present (the family is then on the main list, with full details as for anyone there).
--      Only Present can be marked from this list. That present mark puts the family on that
--      venue's register and takes them off "no venue yet" everywhere. A walk-in whose email
--      matches one of these families is treated as on the list (first names back to the
--      coach), not sent to HQ.
--      "No venue yet" means: weekends too, no venue, not waitlisted or erased, hasn't said
--      they're coming to a venue, and no child marked present at any weekend session.
--
--   3. The family app asks them to pick a venue:
--        impact_parent_venue_choices()  for the parent's own families with no venue yet:
--                                       their org's venues that aren't paused (name, day,
--                                       time, length, status, address, town, postcode, the
--                                       same fields as impact_weekend_venues(); no notes)
--        impact_parent_pick_venue(venue)  sets community_venue_id for that family, once.
--                                       After that, HQ changes it in the portal. Source stays
--                                       'school', so the school consent rules still apply.
--      Picking a venue also means that venue's session reminders (service) and "missed you"
--      (marketing, opt-in only) apply to them, as for any family with a venue.
--
-- Apply after 247. One transaction: if anything fails, nothing changes. Safe to run twice.
-- The current portal reads only the main list, so between applying this and the golive the
-- "no venue yet" families won't show on registers at all: apply just before the golive.

begin;

-- ── 1. Venue registers: no longer every "weekends too" family ───────────────
create or replace function impact_venue_families(p_hq uuid, p_venue uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select f.id from tp_families f
  where f.hq_id = p_hq and f.erased_at is null and f.waitlisted_at is null and (
       f.community_venue_id = p_venue
    or exists (select 1 from tp_weekend_intents i where i.family_id = f.id and i.venue_id = p_venue)
    or exists (select 1 from tp_attendance a join tp_sessions s on s.id = a.session_id join tp_children c on c.id = a.child_id
               where s.kind = 'weekend' and s.venue_id = p_venue and c.family_id = f.id and a.present is true))
$$;

-- ── 2. "Weekends too, no venue yet" ─────────────────────────────────────────
create or replace function impact_unplaced_families(p_hq uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select f.id from tp_families f
  where f.hq_id = p_hq and f.erased_at is null and f.waitlisted_at is null
    and f.weekend_too is true and f.community_venue_id is null
    and not exists (select 1 from tp_weekend_intents i where i.family_id = f.id)
    and not exists (select 1 from tp_attendance a join tp_sessions s on s.id = a.session_id join tp_children c on c.id = a.child_id
                    where s.kind = 'weekend' and a.present is true and c.family_id = f.id)
$$;

-- On a venue's register: the "no venue yet" families not already on its main list.
create or replace function impact_venue_unplaced(p_hq uuid, p_venue uuid) returns setof uuid
language sql stable security definer set search_path = public as $$
  select u from impact_unplaced_families(p_hq) u
  where u not in (select impact_venue_families(p_hq, p_venue))
$$;

-- "Daniel Mbeki" → "Daniel M."; one word stays as it is.
create or replace function impact_short_name(p_name text) returns text
language sql immutable set search_path = public as $$
  select case when array_length(w, 1) > 1 then w[1] || ' ' || upper(left(w[array_length(w, 1)], 1)) || '.' else coalesce(w[1], '') end
  from (select regexp_split_to_array(btrim(coalesce(p_name, '')), '\s+') as w) x
$$;

-- Opening a child on the "no venue yet" list is logged.
alter table tp_register_log drop constraint if exists tp_register_log_action_check;
alter table tp_register_log add constraint tp_register_log_action_check
  check (action in ('present', 'absent', 'walk_in', 'opened', 'confirmed', 'walk_in_pending', 'walk_in_linked', 'walk_in_new', 'walk_in_dismissed', 'child_opened'));

-- ── 3. The register, marking and walk-ins see the "no venue yet" list ─────
-- Unchanged from 245 apart from the 'unplaced' list (built as its own, shorter list).
create or replace function impact_weekend_register(p_venue uuid, p_date date) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a record; v tp_venues; sid uuid; today date := impact_uk_today(); editable boolean; fams jsonb; spare jsonb;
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
  select coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id, 'guardian_name', f.guardian_name, 'phone', f.phone, 'emergency_contact', f.emergency_contact,
        'source', f.source, 'weekend_too', f.weekend_too, 'here', f.community_venue_id = p_venue,
        'here_at', (select w.at from tp_weekend_arrivals w where w.family_id = f.id and w.venue_id = p_venue and w.session_date = p_date),
        'children', coalesce((
          select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'year_group', c.year_group, 'medical_notes', c.medical_notes, 'send', c.send,
                   'photo_consent', coalesce(c.photo_consent, false) and coalesce(f.consent_photo, false),
                   'present', (select t.present from tp_attendance t where t.session_id = sid and t.child_id = c.id),
                   'says_here', exists (select 1 from tp_weekend_arrivals w where w.family_id = f.id and w.venue_id = p_venue and w.session_date = p_date and c.id = any (w.child_ids))) order by c.name)
          from tp_children c where c.family_id = f.id and c.hq_id = a.hq), '[]'::jsonb)
      ) order by f.guardian_name), '[]'::jsonb)
    into fams
  from tp_families f where f.id in (select impact_venue_families(a.hq, p_venue));
  -- "Weekends too, no venue yet": short names and year group only.
  select coalesce(jsonb_agg(jsonb_build_object(
        'id', f.id, 'guardian_name', impact_short_name(f.guardian_name),
        'children', coalesce((
          select jsonb_agg(jsonb_build_object('id', c.id, 'name', impact_short_name(c.name), 'year_group', c.year_group,
                   'present', (select t.present from tp_attendance t where t.session_id = sid and t.child_id = c.id)) order by c.name)
          from tp_children c where c.family_id = f.id and c.hq_id = a.hq), '[]'::jsonb)
      ) order by f.guardian_name), '[]'::jsonb)
    into spare
  from tp_families f where f.id in (select impact_venue_unplaced(a.hq, p_venue));
  return jsonb_build_object(
    'session_id', sid, 'date', p_date, 'editable', editable,
    'venue', jsonb_build_object('id', v.id, 'name', v.name, 'day', v.session_day, 'time', v.session_time, 'minutes', v.session_minutes, 'status', v.status),
    'ends', (select w.ends from impact_session_window(p_venue, p_date) w),
    'families', fams,
    'unplaced', spare,
    'last', (select max(s.session_date) from tp_sessions s where s.hq_id = a.hq and s.venue_id = p_venue and s.kind = 'weekend'
             and exists (select 1 from tp_attendance t where t.session_id = s.id)));
end $$;

-- Unchanged from 245 apart from also allowing a child on the "no venue yet" list (Present only).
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
  if c.id is null then raise exception 'That child isn’t on this register.' using errcode = 'P0002'; end if;
  if c.family_id not in (select impact_venue_families(s.hq_id, s.venue_id)) then
    if c.family_id not in (select impact_venue_unplaced(s.hq_id, s.venue_id)) then raise exception 'That child isn’t on this register.' using errcode = 'P0002'; end if;
    -- "No venue yet": only Present.
    if p_present is not true then raise exception 'Only Present can be marked for a family with no venue yet.' using errcode = '22023'; end if;
  end if;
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

-- Unchanged from 245 apart from on_list.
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
    -- On this register: the main list, or "weekends too, no venue yet".
    on_list := fam in (select impact_venue_families(s.hq_id, s.venue_id)) or fam in (select impact_venue_unplaced(s.hq_id, s.venue_id));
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

-- A child on the "no venue yet" list, opened by the coach: medical notes, SEND, photo flag
-- and the emergency contact. Same access and 7-day rule as marking. Logged.
create or replace function impact_register_child(p_session uuid, p_child uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s tp_sessions; a record; c tp_children; f tp_families;
begin
  select * into s from tp_sessions where id = p_session and kind = 'weekend';
  if s.id is null then raise exception 'That register could not be found.' using errcode = 'P0002'; end if;
  select * into a from impact_register_access(s.venue_id);
  if a.hq is null or a.hq <> s.hq_id then raise exception 'That register could not be found.' using errcode = 'P0002'; end if;
  if a.staff is not null and s.session_date < impact_uk_today() - 7 then raise exception 'This register can no longer be changed (7 days have passed).' using errcode = '42501'; end if;
  select * into c from tp_children where id = p_child and hq_id = s.hq_id;
  if c.id is null or c.family_id not in (select impact_venue_unplaced(s.hq_id, s.venue_id)) then raise exception 'That child isn’t on this list.' using errcode = 'P0002'; end if;
  select * into f from tp_families where id = c.family_id;
  insert into tp_register_log (hq_id, session_id, child_id, family_id, action, by_user, by_staff)
    values (s.hq_id, p_session, c.id, c.family_id, 'child_opened', auth.uid(), a.staff);
  return jsonb_build_object('id', c.id, 'medical_notes', c.medical_notes, 'send', c.send,
    'photo_consent', coalesce(c.photo_consent, false) and coalesce(f.consent_photo, false),
    'emergency_contact', f.emergency_contact);
end $$;

-- ── 4. The family app: pick a venue ─────────────────────────────────────────
create or replace function impact_parent_venue_choices() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'family_id', f.id, 'hq_id', f.hq_id,
    'venues', coalesce((select jsonb_agg(jsonb_build_object(
        'id', v.id, 'name', v.name, 'session_day', v.session_day, 'session_time', v.session_time, 'session_minutes', v.session_minutes,
        'status', v.status, 'address', v.address, 'town', v.town, 'postcode', v.postcode) order by v.name)
      from tp_venues v where v.hq_id = f.hq_id and v.status <> 'paused'), '[]'::jsonb)
  )), '[]'::jsonb)
  from tp_families f
  where f.id in (select impact_my_families()) and f.id in (select impact_unplaced_families(f.hq_id))
$$;

create or replace function impact_parent_pick_venue(p_venue uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v tp_venues; fam uuid;
begin
  select * into v from tp_venues where id = p_venue and status <> 'paused'
    and hq_id in (select f.hq_id from tp_families f where f.id in (select impact_my_families()));
  if v.id is null then raise exception 'That venue could not be found.' using errcode = 'P0002'; end if;
  select f.id into fam from tp_families f
  where f.id in (select impact_my_families()) and f.hq_id = v.hq_id and f.erased_at is null and f.waitlisted_at is null
    and f.weekend_too is true and f.community_venue_id is null
  limit 1 for update;
  if fam is null then raise exception 'Your venue is already set. To change it, contact the team.' using errcode = '23505'; end if;
  update tp_families set community_venue_id = v.id where id = fam and community_venue_id is null;
  return jsonb_build_object('ok', true, 'venue_id', v.id, 'name', v.name);
end $$;

revoke all on function impact_unplaced_families(uuid) from public, anon, authenticated;
revoke all on function impact_venue_unplaced(uuid, uuid) from public, anon, authenticated;
revoke all on function impact_register_child(uuid, uuid) from public, anon;
grant execute on function impact_register_child(uuid, uuid) to authenticated;
revoke all on function impact_parent_venue_choices() from public, anon;
revoke all on function impact_parent_pick_venue(uuid) from public, anon;
grant execute on function impact_parent_venue_choices() to authenticated;
grant execute on function impact_parent_pick_venue(uuid) to authenticated;

commit;

notify pgrst, 'reload schema';

-- Check after applying:
--   select count(*) from pg_proc where proname in ('impact_unplaced_families', 'impact_venue_unplaced', 'impact_parent_venue_choices', 'impact_parent_pick_venue', 'impact_register_child', 'impact_short_name');   → 6
