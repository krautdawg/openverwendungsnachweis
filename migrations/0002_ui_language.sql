-- The interface language a user chose with the language switch (de or en). null = none chosen; the request decides
-- (cookie, then the host's default, EN_HOSTS).
alter table app_user add column ui_language text check (ui_language in ('de', 'en'));
