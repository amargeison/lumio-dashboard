-- DRAFT — for review; apply by hand in the SQL editor. Rollback: supabase/drafts/247_rollback.sql
--
-- 247_impact_parent_consents.sql
-- The family app shows the family's own consent record (agreed 30 Nov):
--
--   1. impact_parent_consents(): for the signed-in parent's own family only, read-only:
--        "Stop these emails" (unsubscribed_at) and the newsletter unsubscribe
--        (marketing_unsubscribed_at), each with its date; email opt-in with when and how
--        it was given; data consent the parent gave themselves (246); and the health
--        consent from their sign-up (/join records it as "+health" on the consent version).
--      Parents still can't read tp_families or tp_community_signups directly.
--
--   2. When email opt-in is turned on, the date and how are recorded, whoever turns it on:
--      the family in their app ("Opted in by the family in the app"), HQ in the portal
--      ("Turned on by HQ"), or the server (an import or /join sets its own source). Turned
--      off, the date is cleared (the newsletter unsubscribe keeps its own date).
--
-- Apply after 246. One transaction: if anything fails, nothing changes. Safe to run twice.

begin;

-- ── 1. A parent's own consent record ────────────────────────────────────────
create or replace function impact_parent_consents() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'family_id', f.id,
    'unsubscribed_at', f.unsubscribed_at,
    'marketing_unsubscribed_at', f.marketing_unsubscribed_at,
    'opt_in_email', f.opt_in_email, 'email_opt_in_at', f.email_opt_in_at, 'email_opt_in_source', f.email_opt_in_source,
    'data_consent_self_at', f.data_consent_self_at, 'data_consent_self_source', f.data_consent_self_source,
    'health_consent_at', (select min(s.created_at) from tp_community_signups s where s.family_id = f.id and s.consent_text_version like '%+health%')
  )), '[]'::jsonb)
  from tp_families f
  where f.id in (select impact_my_families()) and f.erased_at is null
$$;
revoke all on function impact_parent_consents() from public, anon;
grant execute on function impact_parent_consents() to authenticated;

-- ── 2. When and how email opt-in was given ──────────────────────────────────
create or replace function tp_families_email_opt_in_record() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_role text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', 'service_role');
begin
  if new.opt_in_email is true and (tg_op = 'INSERT' or old.opt_in_email is not true) then
    -- A source given with the change (an import's confirmation, /join) is kept as it is.
    if new.email_opt_in_at is null or (tg_op = 'UPDATE' and new.email_opt_in_at is not distinct from old.email_opt_in_at) then
      new.email_opt_in_at := now();
      new.email_opt_in_source := case
        when v_role = 'service_role' then coalesce(new.email_opt_in_source, 'Set by Lumio')
        when exists (select 1 from impact_members m where m.user_id = auth.uid() and m.family_id = new.id and m.role = 'parent'
                     and m.accepted_at is not null and m.revoked_at is null) then 'Opted in by the family in the app'
        else 'Turned on by HQ' end;
    end if;
  elsif new.opt_in_email is not true and tg_op = 'UPDATE' and old.opt_in_email is true then
    new.email_opt_in_at := null; new.email_opt_in_source := null;
  end if;
  return new;
end $$;
revoke all on function tp_families_email_opt_in_record() from public, anon, authenticated;
drop trigger if exists tp_families_email_opt_in_record on tp_families;
create trigger tp_families_email_opt_in_record before insert or update of opt_in_email, email_opt_in_at, email_opt_in_source on tp_families
  for each row execute function tp_families_email_opt_in_record();

commit;

notify pgrst, 'reload schema';

-- Check after applying:
--   select count(*) from pg_proc where proname in ('impact_parent_consents', 'tp_families_email_opt_in_record');   → 2
