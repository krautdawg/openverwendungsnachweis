-- A project (Vorhaben) has one financing plan; each funder's notice for it is one funding. Money is whole cents, legal days are dates.
create table project (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  name text not null check (length(name) between 1 and 200),
  vat_basis text check (vat_basis in ('gross', 'net', 'mixed')),   -- null = not answered: nothing counts
  completed_on date,                                               -- purpose fulfilled; null = not known
  note text check (length(note) <= 5000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index project_org_idx on project (organization_id);
create trigger zz_bump_updated_at before update on project for each row execute function ov_bump_updated_at();

create table project_access (
  organization_id uuid not null references organization(id),
  user_id uuid not null references app_user(id) on delete cascade,
  project_id uuid not null references project(id) on delete cascade,
  until date,                                                      -- last day of access; null = open end
  created_at timestamptz not null default now(),
  primary key (user_id, project_id)
);

create table funding (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  project_id uuid not null references project(id),
  funder text not null check (length(funder) between 1 and 200),
  funder_kind text not null check (funder_kind in ('federal', 'state', 'municipal', 'foundation', 'lottery', 'other')),
  reference text check (length(reference) between 1 and 100),      -- file number, also the project mark on every receipt
  financing text check (financing in ('share', 'deficit', 'fixed', 'full')), -- null = not known
  amount_cents bigint not null check (amount_cents > 0),
  duties text check (length(duties) <= 10000),                     -- further duties of the notice in own words
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index funding_project_idx on funding (project_id);
create trigger zz_bump_updated_at before update on funding for each row execute function ov_bump_updated_at();

-- Every paper a rule can rest on: the notice, a changed notice, a written consent, an extension.
create table funding_letter (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  funding_id uuid not null references funding(id) on delete cascade,
  kind text not null check (kind in ('notice', 'amendment', 'consent', 'extension', 'other')),
  letter_on date not null,
  note text check (length(note) <= 2000),
  file_id uuid references file(id),
  created_at timestamptz not null default now(),
  unique (id, funding_id)
);
create index funding_letter_idx on funding_letter (funding_id);

-- One rule value of one funding with its source. Never changed: a new value replaces the row, the old one stays readable.
create table funding_condition (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  funding_id uuid not null references funding(id) on delete cascade,
  key text not null check (key in ('period', 'overrun', 'proof_due', 'interim', 'spend', 'inventory', 'retention', 'layout')),
  value jsonb not null check (jsonb_typeof(value) = 'object'),
  template text check (length(template) between 1 and 60),         -- key of the template it was filled from
  letter_id uuid,
  place text check (length(place) between 1 and 200),              -- where it stands: "Nr. 4, Seite 2"
  confirmed_at timestamptz,                                        -- a person compared it with the letter; before that it proves nothing
  confirmed_by uuid references app_user(id),
  replaced_at timestamptz,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  foreign key (letter_id, funding_id) references funding_letter (id, funding_id),
  constraint condition_source check (confirmed_at is null or (letter_id is not null and place is not null)),
  constraint condition_period check (key <> 'period' or ((value->>'from') is not null and (value->>'to') is not null and (value->>'from')::date <= (value->>'to')::date))
);
create unique index condition_current on funding_condition (funding_id, key) where replaced_at is null;

create function vn_condition_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if current_setting('vn.purge', true) = 'on' or pg_trigger_depth() > 1 then return old; end if; -- deeper than 1: its whole funding is deleted
    raise exception 'a rule is replaced, not deleted' using errcode = 'check_violation', constraint = 'condition_fixed';
  end if;
  if old.replaced_at is not null or (to_jsonb(new) - array['letter_id', 'place', 'confirmed_at', 'confirmed_by', 'replaced_at']) <> (to_jsonb(old) - array['letter_id', 'place', 'confirmed_at', 'confirmed_by', 'replaced_at'])
     or (old.confirmed_at is not null and (new.letter_id, new.place, new.confirmed_at, new.confirmed_by) is distinct from (old.letter_id, old.place, old.confirmed_at, old.confirmed_by)) then
    raise exception 'a rule is replaced, not changed' using errcode = 'check_violation', constraint = 'condition_fixed';
  end if;
  return new;
end $$;
create trigger condition_guard before update or delete on funding_condition for each row execute function vn_condition_guard();

-- The confirmed grant period, or null.
create function vn_period(fid uuid) returns daterange language sql stable as $$
  select daterange((value->>'from')::date, (value->>'to')::date, '[]') from funding_condition
  where funding_id = fid and key = 'period' and replaced_at is null and confirmed_at is not null;
$$;

create table budget_line (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  project_id uuid not null references project(id),
  kind text not null check (kind in ('expense', 'income')),
  label text not null check (length(label) between 1 and 200),
  position smallint not null check (position between 1 and 500),
  source text check (source in ('grant', 'public', 'third', 'own')), -- of an income line: the grants of this plan, other public money, third parties, own funds; null = not answered
  created_at timestamptz not null default now(),
  constraint line_source check (source is null or kind = 'income'),
  unique (project_id, kind, label),
  unique (id, project_id, kind)
);

create table plan_version (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  project_id uuid not null references project(id),
  version smallint not null check (version > 0),
  approved_on date not null,
  letter_id uuid references funding_letter(id),
  note text check (length(note) <= 2000),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  unique (project_id, version)
);
create table plan_amount (
  organization_id uuid not null references organization(id),
  plan_version_id uuid not null references plan_version(id) on delete cascade,
  line_id uuid not null references budget_line(id),
  cents bigint not null check (cents >= 0),
  primary key (plan_version_id, line_id)
);
