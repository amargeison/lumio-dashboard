-- Rollback for 247_impact_parent_consents.sql. Opt-in dates already recorded are kept.
begin;
drop trigger if exists tp_families_email_opt_in_record on tp_families;
drop function if exists tp_families_email_opt_in_record();
drop function if exists impact_parent_consents();
commit;
notify pgrst, 'reload schema';
