-- 250 — Which of our iPhone apps a push token belongs to.
--
--   lumio_push_devices.app   'coach'  Lumio Tennis Coach (com.lumiosports.tenniscoach)
--                            'impact' Lumio Impact       (com.lumiosports.impact)
--
-- Apple only delivers a notification to a token under the bundle id of the app that
-- registered it (the APNs topic). Until now there was one app, so every row is
-- Tennis Coach's: the default keeps them so. The server sends each token under its
-- own app's topic, and looks devices up by app, so Tennis Coach news never goes to a
-- phone's Impact app or the other way round.
--
-- Must be applied BEFORE the push code that writes and reads this column is deployed
-- (branch impact-push): that code saves { app } on every registration and filters by it.
--
-- Safe to run twice.

alter table lumio_push_devices
  add column if not exists app text not null default 'coach';

alter table lumio_push_devices drop constraint if exists lumio_push_devices_app_check;
alter table lumio_push_devices add constraint lumio_push_devices_app_check check (app in ('coach', 'impact'));

-- The lookups: a coach's or a family's devices, in one app.
create index if not exists idx_push_devices_user_app  on lumio_push_devices (user_id, app) where disabled_at is null;
create index if not exists idx_push_devices_email_app on lumio_push_devices (email, app)   where disabled_at is null;
