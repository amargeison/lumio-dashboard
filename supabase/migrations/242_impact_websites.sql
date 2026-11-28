-- DRAFT — for review; apply by hand in the SQL editor. Rollback: supabase/drafts/242_rollback.sql
--
-- 242_impact_websites.sql
-- The Website editor, phase 1 (design: "Website editor: Ten Project and Ten Project
-- Foundation"). Each site belongs to one organisation. Editing happens in the portal;
-- Publish writes plain files to the server (done by the app, not here).
--
--   1. impact_members and impact_invites gain the role 'website' ("Website editor"): a
--      member who sees only the Website section. Like admin, it points at nothing
--      (no coach, family or school).
--   2. impact_site_hqs(): the orgs whose sites the caller may see and edit. Only the org's
--      HQ, its admins and its website editors, and only while the org's website module is
--      on. The module is OFF unless settings.modules.website is true (every other module
--      is on unless switched off).
--   3. impact_sites: one row per site. Set up and changed only with the service key:
--      its design, inbox, fallback phone, address, blocked links and portal buttons are
--      Lumio's to set. Editors can read it.
--   4. impact_site_pages: each page's address, menu label, draft blocks and search text.
--      Editors write it with their own session; the published version is set by the
--      server only. Pages are archived, never deleted (their history must stay).
--   5. impact_site_versions: every saved or published version of a page. Append-only.
--   6. impact_media: the org's image library, shared by websites and newsletters (a site
--      image names its site). Added by the server only, after it has re-encoded the
--      image and the uploader has ticked photo consent, which is recorded with who
--      uploaded it. Editors can change only alt text and archive.
--   7. impact_site_publishes: the publish log. Written by the server only. Append-only.
--   8. Block content checks in the database: a list of known blocks, of bounded size; no
--      link that isn't http(s), mailto or tel; nothing linking to the site's blocked
--      addresses. The app checks each block's fields in full before saving.
--   9. Private bucket impact-media (WebP only, 5 MB). No storage policies: the server
--      uploads and reads with the service key, as with logos and exports.
--  10. Settings: the org's social links (settings.social) are logged as Organisation.
--  11. Redaction, service key only, logged in impact_redactions (who, when, counts; never
--      the image or the phrase):
--      impact_media_withdraw  "Withdraw photo": every reference becomes a "photo removed"
--                             placeholder and the image is marked withdrawn. The server
--                             then deletes the files and republishes.
--      impact_redact_text     an erasure request: a phrase becomes [removed] everywhere.
--
-- Append-only means: no UPDATE or DELETE, even with the service key. Only the database's
-- own follow-on actions may touch those rows (an org's login being deleted removes its
-- rows; a deleted user's id becomes null), and the two redaction functions in 11.
--
-- Apply after 241. One transaction: if anything fails, nothing changes. Safe to run twice.

begin;

-- ── 1. The Website editor role ──────────────────────────────────────────────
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

-- ── 2. Who may see and edit an org's sites ─────────────────────────────────
create or replace function impact_site_hqs() returns setof uuid
language sql stable security definer set search_path = public as $$
  select o.hq_id from impact_orgs o
  where (o.hq_id in (select impact_hqs_for('hq')) or o.hq_id in (select impact_hqs_for('website')))
    and (o.settings -> 'modules' -> 'website') = 'true'::jsonb
$$;
revoke all on function impact_site_hqs() from public, anon;
grant execute on function impact_site_hqs() to authenticated;

-- ── 8. Block checks (used by the tables below) ──────────────────────────────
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

-- Null when the blocks' links are acceptable, else what's wrong. Checks every "url" value,
-- every [label](target) link written in text, and every web address against the blocked list.
create or replace function impact_site_link_problem(p_blocks jsonb, p_blocked text[]) returns text
language plpgsql immutable set search_path = public as $$
declare s text; h text; b text; scheme text;
begin
  for s in select v #>> '{}' from jsonb_path_query(p_blocks, 'lax $.**.url') v where jsonb_typeof(v) = 'string' loop
    if s <> '' and s !~* '^(https?://|mailto:|tel:)' then return 'Links must start https://, http://, mailto: or tel:'; end if;
  end loop;
  for s in select v #>> '{}' from jsonb_path_query(p_blocks, 'strict $.**') v where jsonb_typeof(v) = 'string' loop
    for scheme in select lower(m[1]) from regexp_matches(s, '\]\(\s*([a-zA-Z][a-zA-Z0-9+.-]*):', 'g') m loop
      if scheme not in ('http', 'https', 'mailto', 'tel') then return 'Links must start https://, http://, mailto: or tel:'; end if;
    end loop;
    for h in select lower(m[1]) from regexp_matches(s, 'https?://([^/\s:?#)\]]+)', 'gi') m loop
      foreach b in array coalesce(p_blocked, '{}'::text[]) loop
        if h = b or h like '%.' || b then return 'This site can’t link to ' || b; end if;
      end loop;
    end loop;
  end loop;
  return null;
end $$;

-- ── 3. Sites ────────────────────────────────────────────────────────────────
create table if not exists impact_sites (
  id               uuid primary key default gen_random_uuid(),
  hq_id            uuid not null references auth.users(id) on delete cascade,
  slug             text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),   -- the site's folder name on the server
  name             text not null check (char_length(name) between 1 and 80),
  colour           text not null default '#444444' check (colour ~ '^#[0-9a-fA-F]{6}$'),  -- the strip on every editor screen
  note             text check (char_length(note) <= 80),                               -- e.g. 'a separate charity'
  public_url       text not null check (public_url ~ '^https://[a-z0-9.-]+(:[0-9]+)?/([a-z0-9._~-]+/)*$'),  -- ends with '/'
  noindex          boolean not null default true,                                      -- preview: kept out of search engines
  design           jsonb not null default '{}'::jsonb check (jsonb_typeof(design) = 'object' and pg_column_size(design) <= 16384),
  contact_to       text check (contact_to ~ '^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$'),
  contact_from     text check (contact_from ~ '^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$'),   -- null: the org's verified sender
  contact_fallback text check (contact_fallback ~ '^[0-9 +()-]{6,30}$'),              -- phone offered when a form can't send
  form_origins     text[] not null default '{}' check (array_to_string(form_origins, ' ') ~ '^(https://[a-z0-9.-]+(:[0-9]+)?( |$))*$'),
  blocked_hosts    text[] not null default '{}' check (array_to_string(blocked_hosts, ' ') ~ '^([a-z0-9][a-z0-9.-]*( |$))*$'),
  portal_links     boolean not null default false,                                     -- Join / Parent app buttons allowed
  live_publish_id  uuid,                                                               -- set by the server (FK below)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists idx_impact_sites_hq on impact_sites (hq_id);
alter table impact_sites enable row level security;
drop policy if exists impact_sites_read on impact_sites;
create policy impact_sites_read on impact_sites for select to authenticated using (hq_id in (select impact_site_hqs()));
revoke all on impact_sites from public, anon, authenticated;
grant select on impact_sites to authenticated;

-- ── 4. Pages ────────────────────────────────────────────────────────────────
create table if not exists impact_site_pages (
  id                   uuid primary key default gen_random_uuid(),
  hq_id                uuid not null references auth.users(id) on delete cascade,
  site_id              uuid not null references impact_sites(id) on delete cascade,
  -- '' is the home page. One lowercase segment; never 'media' or 'assets' (the export's own folders).
  path                 text not null default '' check ((path = '' or path ~ '^[a-z0-9]+(-[a-z0-9]+)*$') and char_length(path) <= 60 and path not in ('media', 'assets')),
  title                text not null check (char_length(title) between 1 and 60),       -- menu label
  menu_order           int not null default 0 check (menu_order between 0 and 999),
  in_menu              boolean not null default true,
  hidden               boolean not null default false,                                 -- not published
  draft                jsonb not null default '[]'::jsonb check (impact_site_blocks_ok(draft)),
  seo_title            text not null default '' check (char_length(seo_title) <= 60),
  seo_description      text not null default '' check (char_length(seo_description) <= 160),
  published_version_id uuid,                                                           -- set by the server (FK below)
  updated_by           uuid references auth.users(id) on delete set null,
  updated_at           timestamptz not null default now(),
  created_at           timestamptz not null default now(),
  archived_at          timestamptz
);
create unique index if not exists uq_impact_site_pages_path on impact_site_pages (site_id, path) where archived_at is null;
create index if not exists idx_impact_site_pages_hq on impact_site_pages (hq_id, site_id);
alter table impact_site_pages enable row level security;
drop policy if exists impact_site_pages_read on impact_site_pages;
create policy impact_site_pages_read on impact_site_pages for select to authenticated using (hq_id in (select impact_site_hqs()));
drop policy if exists impact_site_pages_add on impact_site_pages;
create policy impact_site_pages_add on impact_site_pages for insert to authenticated with check (hq_id in (select impact_site_hqs()));
drop policy if exists impact_site_pages_edit on impact_site_pages;
create policy impact_site_pages_edit on impact_site_pages for update to authenticated
  using (hq_id in (select impact_site_hqs())) with check (hq_id in (select impact_site_hqs()));
revoke all on impact_site_pages from public, anon, authenticated;
grant select on impact_site_pages to authenticated;
grant insert (hq_id, site_id, path, title, menu_order, in_menu, hidden, draft, seo_title, seo_description) on impact_site_pages to authenticated;
grant update (path, title, menu_order, in_menu, hidden, draft, seo_title, seo_description, archived_at) on impact_site_pages to authenticated;

-- ── 5. Versions (append-only) ───────────────────────────────────────────────
create table if not exists impact_site_versions (
  id              uuid primary key default gen_random_uuid(),
  hq_id           uuid not null references auth.users(id) on delete cascade,
  site_id         uuid not null references impact_sites(id) on delete cascade,
  page_id         uuid not null references impact_site_pages(id) on delete cascade,
  kind            text not null check (kind in ('save', 'publish', 'restore')),
  path            text not null check (char_length(path) <= 60),
  title           text not null check (char_length(title) between 1 and 60),
  blocks          jsonb not null check (impact_site_blocks_ok(blocks)),
  seo_title       text not null default '' check (char_length(seo_title) <= 60),
  seo_description text not null default '' check (char_length(seo_description) <= 160),
  restored_from   uuid references impact_site_versions(id) on delete set null,
  created_by      uuid default auth.uid() references auth.users(id) on delete set null,   -- null = Lumio
  created_at      timestamptz not null default now()
);
create index if not exists idx_impact_site_versions_page on impact_site_versions (page_id, created_at desc);
create index if not exists idx_impact_site_versions_hq on impact_site_versions (hq_id, site_id);
alter table impact_site_versions enable row level security;
drop policy if exists impact_site_versions_read on impact_site_versions;
create policy impact_site_versions_read on impact_site_versions for select to authenticated using (hq_id in (select impact_site_hqs()));
-- An editor saves a version as themselves. Publish and restore versions are the server's.
drop policy if exists impact_site_versions_add on impact_site_versions;
create policy impact_site_versions_add on impact_site_versions for insert to authenticated
  with check (hq_id in (select impact_site_hqs()) and created_by = auth.uid() and kind = 'save');
revoke all on impact_site_versions from public, anon, authenticated;
grant select on impact_site_versions to authenticated;
grant insert (hq_id, site_id, page_id, kind, path, title, blocks, seo_title, seo_description) on impact_site_versions to authenticated;

-- ── 6. Image library (one per org; shared by websites and newsletters) ─────
-- site_id set: a website's image, seen by that site's editors. site_id null: an org image
-- (e.g. a newsletter's), seen by the HQ and admins only.
create table if not exists impact_media (
  id                uuid primary key default gen_random_uuid(),
  hq_id             uuid not null references auth.users(id) on delete cascade,
  site_id           uuid references impact_sites(id) on delete cascade,
  path              text not null unique check (path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.webp$'),   -- '<hq id>/<media id>.webp'
  alt               text not null check (char_length(btrim(alt)) between 1 and 250),
  width             int not null check (width between 1 and 2000),
  height            int not null check (height between 1 and 10000),
  bytes             int not null check (bytes between 1 and 5242880),
  consent_confirmed boolean not null check (consent_confirmed),   -- "Everyone identifiable in this photo has given photo consent"
  uploaded_by       uuid references auth.users(id) on delete set null,
  uploaded_at       timestamptz not null default now(),
  archived_at       timestamptz,
  withdrawn_at      timestamptz,                                  -- consent withdrawn: the file is gone everywhere (see 11)
  withdrawn_by      uuid references auth.users(id) on delete set null
);
create index if not exists idx_impact_media_hq on impact_media (hq_id, site_id, uploaded_at desc);
alter table impact_media enable row level security;
drop policy if exists impact_media_read on impact_media;
create policy impact_media_read on impact_media for select to authenticated
  using (hq_id in (select impact_hqs_for('hq')) or (site_id is not null and hq_id in (select impact_site_hqs())));
drop policy if exists impact_media_edit on impact_media;
create policy impact_media_edit on impact_media for update to authenticated
  using (withdrawn_at is null and (hq_id in (select impact_hqs_for('hq')) or (site_id is not null and hq_id in (select impact_site_hqs()))))
  with check (hq_id in (select impact_hqs_for('hq')) or (site_id is not null and hq_id in (select impact_site_hqs())));
revoke all on impact_media from public, anon, authenticated;
grant select on impact_media to authenticated;
grant update (alt, archived_at) on impact_media to authenticated;

-- ── 7. Publish log (append-only) ────────────────────────────────────────────
create table if not exists impact_site_publishes (
  id           uuid primary key default gen_random_uuid(),
  hq_id        uuid not null references auth.users(id) on delete cascade,
  site_id      uuid not null references impact_sites(id) on delete cascade,
  kind         text not null check (kind in ('publish', 'restore', 'rollback')),   -- rollback = back to an earlier release
  ok           boolean not null,
  release      text check (release ~ '^[0-9]{8}T[0-9]{6}Z-[a-z0-9]{6}$'),          -- the release folder's name
  pages        jsonb not null default '[]'::jsonb check (jsonb_typeof(pages) = 'array' and pg_column_size(pages) <= 65536),  -- [{ page, version, path, title }]
  note         text check (char_length(note) <= 200),
  error        text check (char_length(error) <= 500),
  rollback_of  uuid references impact_site_publishes(id) on delete set null,
  by_user      uuid references auth.users(id) on delete set null,
  at           timestamptz not null default now()
);
create index if not exists idx_impact_site_publishes_site on impact_site_publishes (hq_id, site_id, at desc);
alter table impact_site_publishes enable row level security;
drop policy if exists impact_site_publishes_read on impact_site_publishes;
create policy impact_site_publishes_read on impact_site_publishes for select to authenticated using (hq_id in (select impact_site_hqs()));
revoke all on impact_site_publishes from public, anon, authenticated;
grant select on impact_site_publishes to authenticated;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'impact_sites_live_publish_fk') then
    alter table impact_sites add constraint impact_sites_live_publish_fk foreign key (live_publish_id) references impact_site_publishes(id) on delete set null;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'impact_site_pages_published_fk') then
    alter table impact_site_pages add constraint impact_site_pages_published_fk foreign key (published_version_id) references impact_site_versions(id) on delete set null;
  end if;
end $$;

-- ── Guards ──────────────────────────────────────────────────────────────────
-- Append-only: a statement can't change or remove these rows, whoever runs it. Only the
-- database's own follow-on actions can (a cascade, or a deleted user's id set to null),
-- which run one trigger level down.
--
-- The one exception is redaction (11): impact_media_withdraw and impact_redact_text, which
-- only the service key can run, may rewrite the content of versions and publish-log rows.
-- Never who made them, when, or what kind they are. The exception needs both the
-- transaction flag those functions set and that the update runs as their owner, so a
-- browser session or a plain service-key update can't use it.
create or replace function impact_site_append_only() returns trigger
language plpgsql set search_path = public as $$
begin
  if pg_trigger_depth() > 1 then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('impact.redaction', true), '') = 'on'
     and current_user not in ('authenticated', 'anon', 'service_role') then
    -- Separate IFs: a row only has its own table's fields.
    if tg_table_name = 'impact_site_versions' then
      if (new.id, new.hq_id, new.site_id, new.page_id, new.kind, new.path, new.restored_from, new.created_by, new.created_at)
         is not distinct from (old.id, old.hq_id, old.site_id, old.page_id, old.kind, old.path, old.restored_from, old.created_by, old.created_at) then
        return new;
      end if;
    elsif tg_table_name = 'impact_site_publishes' then
      if (new.id, new.hq_id, new.site_id, new.kind, new.ok, new.release, new.error, new.rollback_of, new.by_user, new.at)
         is not distinct from (old.id, old.hq_id, old.site_id, old.kind, old.ok, old.release, old.error, old.rollback_of, old.by_user, old.at) then
        return new;
      end if;
    end if;
  end if;
  raise exception 'Website history can’t be changed or deleted.' using errcode = '42501';
end $$;
drop trigger if exists impact_site_versions_append_only on impact_site_versions;
create trigger impact_site_versions_append_only before update or delete on impact_site_versions
  for each row execute function impact_site_append_only();
drop trigger if exists impact_site_publishes_append_only on impact_site_publishes;
create trigger impact_site_publishes_append_only before update or delete on impact_site_publishes
  for each row execute function impact_site_append_only();

-- Pages and versions: the page's site must be in the same org, the page must stay where
-- it is, and the links must pass the site's checks. Pages also record who changed them.
create or replace function impact_site_content_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_blocked text[]; v_problem text;
begin
  select blocked_hosts into v_blocked from impact_sites where id = new.site_id and hq_id = new.hq_id;
  if not found then raise exception 'That site isn’t in this organisation.' using errcode = '42501'; end if;
  if tg_table_name = 'impact_site_pages' then
    if tg_op = 'UPDATE' and (new.hq_id <> old.hq_id or new.site_id <> old.site_id) then raise exception 'A page can’t move to another site.' using errcode = '42501'; end if;
    v_problem := impact_site_link_problem(new.draft, v_blocked);
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.updated_by);
  else
    if not exists (select 1 from impact_site_pages where id = new.page_id and site_id = new.site_id and hq_id = new.hq_id) then
      raise exception 'That page isn’t on this site.' using errcode = '42501';
    end if;
    v_problem := impact_site_link_problem(new.blocks, v_blocked);
  end if;
  if v_problem is not null then raise exception '%', v_problem using errcode = '23514'; end if;
  return new;
end $$;
revoke all on function impact_site_content_guard() from public, anon, authenticated;
drop trigger if exists impact_site_pages_guard on impact_site_pages;
create trigger impact_site_pages_guard before insert or update on impact_site_pages
  for each row execute function impact_site_content_guard();
drop trigger if exists impact_site_versions_guard on impact_site_versions;
create trigger impact_site_versions_guard before insert on impact_site_versions
  for each row execute function impact_site_content_guard();

-- Media: a site image's site must be in the same org; an edit can't move it, and only
-- the withdrawal function (11) can mark it withdrawn.
create or replace function impact_media_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.site_id is not null and not exists (select 1 from impact_sites where id = new.site_id and hq_id = new.hq_id) then
    raise exception 'That site isn’t in this organisation.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.hq_id <> old.hq_id or new.site_id is distinct from old.site_id or new.path <> old.path) then
    raise exception 'An image can’t move to another site.' using errcode = '42501';
  end if;
  if (tg_op = 'INSERT' and new.withdrawn_at is not null)
     or (tg_op = 'UPDATE' and (new.withdrawn_at, new.withdrawn_by) is distinct from (old.withdrawn_at, old.withdrawn_by)
         and coalesce(current_setting('impact.redaction', true), '') <> 'on' and pg_trigger_depth() = 1) then
    raise exception 'Only “Withdraw photo” can withdraw an image.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function impact_media_guard() from public, anon, authenticated;
drop trigger if exists impact_media_guard on impact_media;
create trigger impact_media_guard before insert or update on impact_media
  for each row execute function impact_media_guard();

-- ── 9. Image storage ────────────────────────────────────────────────────────
-- Private originals (already re-encoded: WebP, no metadata). The server serves them to the
-- editor and copies them into published site folders. Public copies for email come in 243.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('impact-media', 'impact-media', false, 5242880, array['image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/webp'];

-- ── 11. Withdrawing a photo, and erasing a phrase ───────────────────────────
-- Both are run by the server with the service key, for a named HQ or admin, and logged in
-- impact_redactions with who and when. The log never holds the image or the phrase.
create table if not exists impact_redactions (
  id        uuid primary key default gen_random_uuid(),
  hq_id     uuid not null references auth.users(id) on delete cascade,
  kind      text not null check (kind in ('photo', 'text')),
  media_id  uuid,                                                  -- photo: which library record (its file is gone)
  counts    jsonb not null default '{}'::jsonb check (jsonb_typeof(counts) = 'object' and pg_column_size(counts) <= 4096),
  by_user   uuid references auth.users(id) on delete set null,
  at        timestamptz not null default now()
);
create index if not exists idx_impact_redactions_hq on impact_redactions (hq_id, at desc);
alter table impact_redactions enable row level security;
drop policy if exists impact_redactions_hq_reads on impact_redactions;
create policy impact_redactions_hq_reads on impact_redactions for select to authenticated using (hq_id in (select impact_hqs_for('hq')));
revoke all on impact_redactions from public, anon, authenticated;
grant select on impact_redactions to authenticated;
drop trigger if exists impact_redactions_append_only on impact_redactions;
create trigger impact_redactions_append_only before update or delete on impact_redactions
  for each row execute function impact_site_append_only();

-- Every reference to one image, anywhere in a block tree, becomes the "photo removed"
-- placeholder: { media: null, photoRemoved: true }, with its alt text and caption emptied
-- (they may describe the person).
create or replace function impact_jsonb_drop_media(j jsonb, p_media text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare k text; v jsonb; o jsonb;
begin
  if jsonb_typeof(j) = 'object' then
    if j ->> 'media' = p_media then
      j := j || jsonb_build_object('media', null, 'photoRemoved', true);
      if j ? 'alt' then j := j || '{"alt": ""}'::jsonb; end if;
      if j ? 'caption' then j := j || '{"caption": ""}'::jsonb; end if;
    end if;
    o := '{}'::jsonb;
    for k, v in select * from jsonb_each(j) loop o := o || jsonb_build_object(k, impact_jsonb_drop_media(v, p_media)); end loop;
    return o;
  elsif jsonb_typeof(j) = 'array' then
    select coalesce(jsonb_agg(impact_jsonb_drop_media(e, p_media) order by i), '[]'::jsonb) into o from jsonb_array_elements(j) with ordinality t(e, i);
    return o;
  end if;
  return j;
end $$;

-- Every text value in a block tree with the pattern replaced by [removed]. Keys are left alone.
create or replace function impact_jsonb_redact(j jsonb, p_re text) returns jsonb
language plpgsql immutable set search_path = public as $$
declare k text; v jsonb; o jsonb;
begin
  if jsonb_typeof(j) = 'string' then return to_jsonb(regexp_replace(j #>> '{}', p_re, '[removed]', 'gi')); end if;
  if jsonb_typeof(j) = 'object' then
    o := '{}'::jsonb;
    for k, v in select * from jsonb_each(j) loop o := o || jsonb_build_object(k, impact_jsonb_redact(v, p_re)); end loop;
    return o;
  elsif jsonb_typeof(j) = 'array' then
    select coalesce(jsonb_agg(impact_jsonb_redact(e, p_re) order by i), '[]'::jsonb) into o from jsonb_array_elements(j) with ordinality t(e, i);
    return o;
  end if;
  return j;
end $$;

-- Whether p_by is the org's own login or an accepted admin of it.
create or replace function impact_is_hq_of(p_by uuid, p_hq uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_by = p_hq or exists (select 1 from impact_members where user_id = p_by and hq_id = p_hq and role = 'admin'
                                and accepted_at is not null and revoked_at is null)
$$;
revoke all on function impact_is_hq_of(uuid, uuid) from public, anon, authenticated;

-- "Withdraw photo". The database part: every page draft and version stops pointing at the
-- image, and the record is marked withdrawn. The server then deletes the file from the
-- bucket and from every kept release folder (and any public email copy), and republishes
-- the live release. Returns the file's path and the sites to republish.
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

-- Erasure request: a phrase (e.g. a child's name) replaced by [removed], ignoring case,
-- in every page draft, version, publish-log entry and image alt text of this org. The
-- server then republishes the affected sites and rebuilds their kept releases.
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

-- ── 10. Settings: social links are part of Organisation ─────────────────────
-- As in 240, with 'social' added.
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

commit;

notify pgrst, 'reload schema';

-- Check (read-only):
--   select table_name from information_schema.tables where table_name in ('impact_sites', 'impact_site_pages', 'impact_site_versions', 'impact_site_publishes', 'impact_media', 'impact_redactions') order by 1;
--     → 6 rows
--   select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'impact-media';
--   select conname, pg_get_constraintdef(oid) from pg_constraint where conname in ('impact_members_role_check', 'impact_invites_role_check');
--   select tgname from pg_trigger where tgname like 'impact_site%' or tgname like 'impact_media%' or tgname like 'impact_redactions%' order by 1;
--   select p.proname, has_function_privilege('authenticated', p.oid, 'execute') as browser from pg_proc p
--    where proname in ('impact_media_withdraw', 'impact_redact_text', 'impact_site_hqs');   → browser false, false, true
