-- DRAFT — for review; apply by hand in the SQL editor. Rollback: supabase/drafts/244_rollback.sql
--
-- 244_impact_site_import.sql
-- Bringing existing websites into the editor (Ten Project Foundation, Ten Project).
--
--   1. Imported photos. impact_media today requires the uploader's photo-consent tick.
--      A photo brought in from a live site has no such tick yet, so:
--        source           'upload' (as now) or 'import' (brought in from a live site)
--        imported_from    where it came from (the page address), for the record
--        consent_pending  true: nobody has confirmed photo consent yet (shown in the
--                         library with consent_note, e.g. "Harry to confirm photo consent")
--        consent_note     who is to confirm it
--        consent_confirmed_by / _at   who confirmed it later, and when
--      Every image is either consent-confirmed or consent-pending, never neither; the
--      server sets these (editors still change only alt text and archive). The app
--      won't publish a pending photo to a site that search engines can see.
--   2. Four more blocks the imported sites need, all fixed fields like the others (no
--      free HTML): hero, quote, callout, logos.
--   3. A site's design (set by Lumio only, service key) may now be up to 64 KB: the
--      imported sites carry their own stylesheet.
--
-- Apply after 243. One transaction: if anything fails, nothing changes. Safe to run twice.

begin;

-- ── 1. Imported photos ──────────────────────────────────────────────────────
alter table impact_media add column if not exists source text not null default 'upload';
alter table impact_media add column if not exists imported_from text;
alter table impact_media add column if not exists consent_pending boolean not null default false;
alter table impact_media add column if not exists consent_note text;
alter table impact_media add column if not exists consent_confirmed_by uuid references auth.users(id) on delete set null;
alter table impact_media add column if not exists consent_confirmed_at timestamptz;

alter table impact_media drop constraint if exists impact_media_source_check;
alter table impact_media add constraint impact_media_source_check check (source in ('upload', 'import'));
alter table impact_media drop constraint if exists impact_media_imported_from_check;
alter table impact_media add constraint impact_media_imported_from_check check (imported_from is null or (imported_from ~ '^https://' and char_length(imported_from) <= 500));
alter table impact_media drop constraint if exists impact_media_consent_note_check;
alter table impact_media add constraint impact_media_consent_note_check check (consent_note is null or char_length(consent_note) <= 120);
-- Was: consent_confirmed must be true. Now: confirmed, or (imported and) pending, never both.
alter table impact_media drop constraint if exists impact_media_consent_confirmed_check;
alter table impact_media drop constraint if exists impact_media_consent_state;
alter table impact_media add constraint impact_media_consent_state check (
  (consent_confirmed and not consent_pending) or (not consent_confirmed and consent_pending and source = 'import'));

-- The browser still changes only alt text and archive (242's column grants are unchanged):
-- consent is set by the server, which records who confirmed it.

-- ── 2. Blocks ───────────────────────────────────────────────────────────────
create or replace function impact_site_blocks_ok(b jsonb) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(b) = 'array' and jsonb_array_length(b) <= 100 and pg_column_size(b) <= 262144
    and not exists (
      select 1 from jsonb_array_elements(b) e
      where jsonb_typeof(e) <> 'object'
         or jsonb_typeof(e -> 'id') is distinct from 'string' or char_length(e ->> 'id') not between 1 and 40
         or coalesce(e ->> 'type', '') not in ('heading', 'text', 'image', 'button', 'cards', 'faq', 'stats', 'form', 'sessions', 'notice', 'social',
                                               'hero', 'quote', 'callout', 'logos')
         or pg_column_size(e) > 32768), false)
$$;

-- ── 3. Design size ──────────────────────────────────────────────────────────
alter table impact_sites drop constraint if exists impact_sites_design_check;
alter table impact_sites add constraint impact_sites_design_check check (jsonb_typeof(design) = 'object' and pg_column_size(design) <= 65536);

commit;

notify pgrst, 'reload schema';
