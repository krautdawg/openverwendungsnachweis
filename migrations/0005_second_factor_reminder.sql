-- "Later" on the reminder to set up a second factor: it stays away until then. null = show it while there is no factor.
alter table app_user add column mfa_remind_after timestamptz;
