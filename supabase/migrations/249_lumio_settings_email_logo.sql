-- DRAFT — for review; apply by hand in the SQL editor. Rollback: supabase/drafts/249_rollback.sql
--
-- 249_lumio_settings_email_logo.sql (agreed 1 Dec)
--
--   1. Lumio-wide settings: values that apply to every org unless an org has its own.
--      The first is the help links in office-user and website-editor invites and in
--      Settings → Help:
--
--        impact.help   { "gettingStarted": "<https url>", "faq": "<https url>" }
--
--      An org can have its own later (its settings' "help" field, the same two keys), used
--      in place of these. Only the server reads this table (the service role): no browser
--      access. Change a value here and it's used within five minutes; nothing to deploy.
--
--   2. The org's logo at the top of its invite and welcome emails is a PNG copy in the public
--      bucket impact-media-public (PNG, not WebP: Outlook on Windows doesn't show WebP).
--      The bucket took WebP only; it now takes PNG too. Nothing else about it changes.
--
-- Independent of 248. One transaction: if anything fails, nothing changes. Safe to run twice
-- (a value already set is left as it is).

begin;

create table if not exists lumio_settings (
  key         text primary key check (key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$'),
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);
alter table lumio_settings enable row level security;
revoke all on lumio_settings from public, anon, authenticated;

insert into lumio_settings (key, value) values ('impact.help', jsonb_build_object(
  'gettingStarted', 'https://claude.ai/artifact/KLsc9xoyu2NwYATgHA84C7',
  'faq', 'https://claude.ai/artifact/4UaiJghfSADqzK9KRdbRWU'))
on conflict (key) do nothing;

-- ── 2. PNG in the public email-image bucket ─────────────────────────────────
update storage.buckets set allowed_mime_types = array['image/webp', 'image/png']
where id = 'impact-media-public' and not ('image/png' = any (coalesce(allowed_mime_types, '{}')));

commit;

notify pgrst, 'reload schema';

-- Check after applying:
--   select key, value from lumio_settings;   → impact.help with the two links
--   select allowed_mime_types from storage.buckets where id = 'impact-media-public';   → {image/webp,image/png}
-- To change a link later:
--   update lumio_settings set value = jsonb_set(value, '{faq}', '"https://…"'), updated_at = now() where key = 'impact.help';
