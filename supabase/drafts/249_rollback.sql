-- Rollback for 249_lumio_settings_email_logo.sql. Emails and Settings → Help then show no
-- help links, and new email logos fall back to the org's name. Logo copies already made
-- stay where they are (emails already sent still show them).
begin;
drop table if exists lumio_settings;
update storage.buckets set allowed_mime_types = array['image/webp'] where id = 'impact-media-public';
commit;
notify pgrst, 'reload schema';
