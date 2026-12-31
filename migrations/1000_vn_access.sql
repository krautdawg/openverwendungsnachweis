-- Settings of the product, access to single projects, built-in roles, purposes of files, kinds of jobs.
create table vn_settings (
  organization_id uuid primary key references organization(id),
  agent_scope text not null default 'figures' check (agent_scope in ('off', 'figures', 'names')), -- what agents and API keys may read
  agent_scope_by uuid references app_user(id),
  agent_scope_at timestamptz,
  digest_mail boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger zz_bump_updated_at before update on vn_settings for each row execute function ov_bump_updated_at();

create table digest_sent (
  organization_id uuid not null references organization(id),
  user_id uuid not null references app_user(id) on delete cascade,
  week_of date not null,                                           -- Monday
  sent_at timestamptz not null default now(),
  primary key (user_id, week_of)
);

alter table file drop constraint file_purpose_check;
alter table file add constraint file_purpose_check check (purpose in ('document', 'export', 'signature', 'grants'));
alter table job drop constraint job_kind_check;
alter table job add constraint job_kind_check check (kind in ('full_export', 'project_export'));

-- grants = every project; own_grants = only the projects in project_access. A lead does not see single salaries (field staff).
create or replace function ov_seed_builtin_roles(org uuid) returns void language sql as $$
  insert into role (organization_id, builtin_key, name, permissions, restricted_fields) values
  (org, 'admin', 'Vorstand',
    '{"grants":"write","own_grants":"write","persons":"write","communication":"write","documents":"write","settings":"write","audit":"read","exports":"write","api":"write"}', '{}'),
  (org, 'staff', 'Kassenführung',
    '{"grants":"write","own_grants":"write","persons":"write","communication":"none","documents":"write","settings":"none","audit":"none","exports":"none","api":"none"}', '{}'),
  (org, 'lead', 'Projektleitung',
    '{"grants":"none","own_grants":"write","persons":"none","communication":"none","documents":"none","settings":"none","audit":"none","exports":"none","api":"none"}', '{staff}'),
  (org, 'reader', 'Prüfung',
    '{"grants":"none","own_grants":"read","persons":"none","communication":"none","documents":"none","settings":"none","audit":"none","exports":"none","api":"none"}', '{}')
  on conflict (organization_id, builtin_key) do nothing;
$$;
alter table role disable trigger role_builtin_immutable;
update role set name = 'Vorstand', permissions = permissions || '{"grants":"write","own_grants":"write"}' where builtin_key = 'admin';
update role set name = 'Kassenführung', permissions = permissions || '{"grants":"write","own_grants":"write","communication":"none"}' where builtin_key = 'staff';
update role set name = 'Prüfung', permissions = '{"grants":"none","own_grants":"read","persons":"none","communication":"none","documents":"none","settings":"none","audit":"none","exports":"none","api":"none"}', restricted_fields = '{}' where builtin_key = 'reader';
alter table role enable trigger role_builtin_immutable;
select ov_seed_builtin_roles(id) from organization;
