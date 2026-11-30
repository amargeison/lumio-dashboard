-- Rollback for 246_impact_consent_levels.sql. A marketing-only unsubscribe becomes a full
-- one (unsubscribed_at), so nobody who opted out starts getting email again; the record of
-- parent-given consent and the message purposes are dropped.
begin;

update tp_families set unsubscribed_at = coalesce(unsubscribed_at, marketing_unsubscribed_at) where marketing_unsubscribed_at is not null;

drop function if exists impact_weekend_venues(uuid);
-- (245's tp_venues_parent policy is not put back: it showed parents HQ's venue notes.)
drop trigger if exists impact_members_self_consent on impact_members;
drop trigger if exists tp_signups_self_consent on tp_community_signups;
drop trigger if exists tp_families_self_consent_guard on tp_families;
drop function if exists impact_members_self_consent();
drop function if exists tp_signups_self_consent();
drop function if exists tp_families_self_consent_guard();

alter table tp_families drop constraint if exists tp_families_data_consent_self_source_check;
alter table tp_families drop column if exists data_consent_self_source;
alter table tp_families drop column if exists data_consent_self_at;
alter table tp_families drop column if exists marketing_unsubscribed_at;

alter table impact_campaigns drop constraint if exists impact_campaigns_service_note_check;
alter table impact_campaigns drop constraint if exists impact_campaigns_purpose_check;
alter table impact_campaigns drop column if exists sent_by;
alter table impact_campaigns drop column if exists service_note;
alter table impact_campaigns drop column if exists service_reason;
alter table impact_campaigns drop column if exists purpose;

commit;

notify pgrst, 'reload schema';
