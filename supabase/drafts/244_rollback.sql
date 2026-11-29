-- Rollback for 244_impact_site_import.sql. Only safe while no imported (consent-pending)
-- photos and no pages using the new blocks exist: it stops first if any do, and changes
-- nothing.

begin;

do $$ begin
  if exists (select 1 from impact_media where consent_pending or source = 'import') then
    raise exception 'Imported photos exist: withdraw or confirm them first.';
  end if;
  if exists (select 1 from impact_site_pages where draft::text ~ '"type": ?"(hero|quote|callout|logos)"')
     or exists (select 1 from impact_site_versions where blocks::text ~ '"type": ?"(hero|quote|callout|logos)"') then
    raise exception 'Pages use the new blocks: they can''t be rolled back.';
  end if;
  if exists (select 1 from impact_sites where pg_column_size(design) > 16384) then
    raise exception 'A site design is over 16 KB.';
  end if;
end $$;

alter table impact_media drop constraint if exists impact_media_consent_state;
alter table impact_media add constraint impact_media_consent_confirmed_check check (consent_confirmed);
alter table impact_media drop constraint if exists impact_media_source_check;
alter table impact_media drop constraint if exists impact_media_imported_from_check;
alter table impact_media drop constraint if exists impact_media_consent_note_check;
alter table impact_media drop column if exists consent_confirmed_at;
alter table impact_media drop column if exists consent_confirmed_by;
alter table impact_media drop column if exists consent_note;
alter table impact_media drop column if exists consent_pending;
alter table impact_media drop column if exists imported_from;
alter table impact_media drop column if exists source;

create or replace function impact_site_blocks_ok(b jsonb) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(jsonb_typeof(b) = 'array' and jsonb_array_length(b) <= 100 and pg_column_size(b) <= 262144
    and not exists (
      select 1 from jsonb_array_elements(b) e
      where jsonb_typeof(e) <> 'object'
         or jsonb_typeof(e -> 'id') is distinct from 'string' or char_length(e ->> 'id') not between 1 and 40
         or coalesce(e ->> 'type', '') not in ('heading', 'text', 'image', 'button', 'cards', 'faq', 'stats', 'form', 'sessions', 'notice', 'social')
         or pg_column_size(e) > 32768), false)
$$;

alter table impact_sites drop constraint if exists impact_sites_design_check;
alter table impact_sites add constraint impact_sites_design_check check (jsonb_typeof(design) = 'object' and pg_column_size(design) <= 16384);

commit;

notify pgrst, 'reload schema';
