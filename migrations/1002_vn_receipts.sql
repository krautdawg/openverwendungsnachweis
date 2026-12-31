-- One row of receipt is one payment of one bill. It counts whole or not at all; what counts is checked at commit.
create table import_run (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  layout text not null check (layout in ('table', 'bank', 'datev')),
  file_name text not null check (length(file_name) between 1 and 255),
  file_sha256 text not null check (file_sha256 ~ '^[0-9a-f]{64}$'),
  mapping jsonb not null default '{}',
  status text not null default 'preview' check (status in ('preview', 'committed', 'undone')),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index import_run_org_idx on import_run (organization_id, created_at);

create table receipt (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  own_no text check (length(own_no) between 1 and 60),             -- number on the paper or in the books
  kind text not null default 'bill' check (kind in ('bill', 'staff', 'other')),
  payee text check (length(payee) between 1 and 200),
  reason text check (length(reason) between 1 and 500),
  invoice_no text check (length(invoice_no) between 1 and 100),
  invoice_on date,
  service_from date,
  service_to date,
  paid_on date,
  amount_cents bigint not null check (amount_cents <> 0),          -- this payment with VAT; below zero = credit note or refund
  net_cents bigint,                                                -- its part without VAT; null = not known
  invoice_cents bigint,                                            -- total of the bill, if it is paid in parts
  credit_of uuid references receipt(id),
  payment_proof text check (payment_proof in ('file', 'paper', 'statement')),
  object_count smallint check (object_count >= 0),                 -- things bought with this bill; 0 = none, null = not answered
  object_place text check (length(object_place) <= 200),
  object_until date,                                               -- end of the commitment period
  split_note text check (length(split_note) <= 500),               -- the key and why
  note text check (length(note) <= 2000),
  state text not null default 'open' check (state in ('open', 'counted', 'left_out')),
  left_out_reason text check (length(left_out_reason) between 3 and 500),
  agent_draft boolean not null default false,                      -- entered by an agent, not yet confirmed by a person
  import_run_id uuid references import_run(id),
  import_row integer,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint receipt_net check (net_cents is null or (net_cents <> 0 and sign(net_cents) = sign(amount_cents) and abs(net_cents) <= abs(amount_cents))),
  constraint receipt_service check (service_to >= service_from),
  constraint receipt_credit check (credit_of is null or (amount_cents < 0 and credit_of <> id)),
  constraint receipt_left_out check ((state = 'left_out') = (left_out_reason is not null)),
  constraint receipt_incomplete check (state <> 'counted' or (num_nulls(paid_on, payee, reason) = 0 and not agent_draft))
);
create index receipt_org_idx on receipt (organization_id, paid_on);
create index receipt_open_idx on receipt (organization_id) where state = 'open';
create index receipt_twin_idx on receipt (organization_id, paid_on, amount_cents);
create index receipt_credit_idx on receipt (credit_of) where credit_of is not null;
create trigger zz_bump_updated_at before update on receipt for each row execute function ov_bump_updated_at();

-- The part of a receipt that belongs to one budget line.
create table allocation (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  receipt_id uuid not null references receipt(id) on delete cascade,
  project_id uuid not null,
  line_id uuid not null,
  line_kind text not null default 'expense' check (line_kind = 'expense'),
  basis text not null check (basis in ('gross', 'net')),
  cents bigint not null check (cents <> 0),
  share_bp integer check (share_bp between 1 and 10000),           -- the share as typed, in hundredths of a percent
  unique (receipt_id, line_id),
  foreign key (line_id, project_id, line_kind) references budget_line (id, project_id, kind)
);
create index allocation_line_idx on allocation (line_id);
create index allocation_project_idx on allocation (project_id);

-- A person's reason why a receipt counts although something is unusual. Falls away when the receipt changes.
create table receipt_reason (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  receipt_id uuid not null references receipt(id) on delete cascade,
  rule text not null check (rule in ('period', 'duplicate', 'invoice', 'payment')),
  funding_id uuid references funding(id) on delete cascade,        -- the funder whose period the payment misses: each one is answered for itself
  reason text not null check (length(reason) between 3 and 500),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  constraint reason_funding check ((rule = 'period') = (funding_id is not null)),
  unique nulls not distinct (receipt_id, rule, funding_id)
);

create table receipt_file (
  organization_id uuid not null references organization(id),
  receipt_id uuid not null references receipt(id) on delete cascade,
  file_id uuid not null references file(id),
  role text not null check (role in ('bill', 'payment', 'other')),
  primary key (receipt_id, file_id)
);

create table income (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  project_id uuid not null references project(id),
  line_id uuid not null,
  line_kind text not null default 'income' check (line_kind = 'income'),
  funding_id uuid references funding(id),                          -- set = a payout of this grant
  received_on date not null,
  cents bigint not null check (cents <> 0),                        -- below zero = paid back
  payer text not null check (length(payer) between 1 and 200),
  reason text not null check (length(reason) between 1 and 500),
  spent_on date,                                                   -- the day a person says the payout was used up
  file_id uuid references file(id),
  import_run_id uuid references import_run(id),
  import_row integer,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint income_spent check (spent_on is null or funding_id is not null),
  foreign key (line_id, project_id, line_kind) references budget_line (id, project_id, kind)
);
create index income_project_idx on income (project_id, received_on);
create trigger zz_bump_updated_at before update on income for each row execute function ov_bump_updated_at();

create table import_row (
  organization_id uuid not null references organization(id),
  run_id uuid not null references import_run(id) on delete cascade,
  row_no integer not null,
  raw jsonb not null,
  parsed jsonb,
  errors jsonb not null default '[]',
  decision text not null default 'skip' check (decision in ('new', 'match', 'income', 'skip')),
  match_id uuid references receipt(id) on delete set null,
  result jsonb,                                                    -- what the commit wrote and what stood there before
  primary key (run_id, row_no)
);
create table import_mapping (
  organization_id uuid not null references organization(id),
  layout text not null check (layout in ('table', 'bank', 'datev')),
  signature text not null check (length(signature) = 64),          -- SHA-256 of the header row
  mapping jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (organization_id, layout, signature)
);

-- The hard rules of a counted receipt. Locks the receipt, then its projects: two people never fill the same receipt twice.
create function vn_check_receipt(rid uuid) returns void language plpgsql as $$
declare r receipt; used numeric; whole numeric; bad text;
begin
  select * into r from receipt where id = rid for no key update; -- compatible with the key share a new allocation takes, else two savers deadlock
  if not found or r.state <> 'counted' then return; end if;
  perform 1 from project where id in (select project_id from allocation where receipt_id = rid) order by id for share;
  if not exists (select 1 from allocation where receipt_id = rid) then bad := 'receipt_unassigned';
  elsif exists (select 1 from allocation where receipt_id = rid and sign(cents) <> sign(r.amount_cents)) then bad := 'allocation_sign';
  elsif exists (select 1 from allocation a join project p on p.id = a.project_id where a.receipt_id = rid and (p.vat_basis is null or (p.vat_basis <> 'mixed' and p.vat_basis <> a.basis))) then bad := 'allocation_basis';
  elsif r.net_cents is null and exists (select 1 from allocation where receipt_id = rid and basis = 'net') then bad := 'allocation_net';
  elsif exists (select 1 from allocation a left join funding f on f.project_id = a.project_id where a.receipt_id = rid and (f.id is null or vn_period(f.id) is null)) then bad := 'receipt_period_missing';
  elsif exists (select 1 from allocation a join funding f on f.project_id = a.project_id where a.receipt_id = rid and not r.paid_on <@ vn_period(f.id)
                and not exists (select 1 from receipt_reason x where x.receipt_id = rid and x.rule = 'period' and x.funding_id = f.id)) then bad := 'receipt_period';
  else
    -- All shares together at most the whole receipt, gross and net in one sum, without rounding: sum(gross part * net) + sum(net part * gross) <= gross * net.
    select sum(case basis when 'gross' then abs(cents)::numeric * abs(coalesce(r.net_cents, r.amount_cents)) else abs(cents)::numeric * abs(r.amount_cents) end) into used from allocation where receipt_id = rid;
    whole := abs(r.amount_cents)::numeric * abs(coalesce(r.net_cents, r.amount_cents));
    if used > whole then bad := 'receipt_over_allocated'; end if;
  end if;
  if bad is not null then raise exception 'receipt % cannot count: %', rid, bad using errcode = 'check_violation', constraint = bad; end if;
end $$;

create function vn_recheck_receipt() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'receipt' then perform vn_check_receipt(new.id);
  else
    if tg_op <> 'INSERT' then perform vn_check_receipt(old.receipt_id); end if;
    if tg_op <> 'DELETE' then perform vn_check_receipt(new.receipt_id); end if;
  end if;
  return null;
end $$;
create constraint trigger receipt_check after insert or update on receipt deferrable initially deferred for each row execute function vn_recheck_receipt();
create constraint trigger allocation_check after insert or update or delete on allocation deferrable initially deferred for each row execute function vn_recheck_receipt();
create constraint trigger reason_check after update or delete on receipt_reason deferrable initially deferred for each row execute function vn_recheck_receipt();

-- A new period, basis or funder is measured against every counted receipt of the project.
create function vn_recheck_project() returns trigger language plpgsql as $$
declare pid uuid; r uuid;
begin
  pid := case tg_table_name when 'project' then (to_jsonb(new)->>'id')::uuid when 'funding' then (to_jsonb(new)->>'project_id')::uuid
         else (select project_id from funding where id = (to_jsonb(new)->>'funding_id')::uuid) end;
  perform 1 from project where id = pid for no key update;
  for r in select distinct a.receipt_id from allocation a join receipt x on x.id = a.receipt_id where a.project_id = pid and x.state = 'counted' order by 1 loop
    perform vn_check_receipt(r);
  end loop;
  return null;
end $$;
create constraint trigger project_check after update of vat_basis on project deferrable initially deferred for each row execute function vn_recheck_project();
create constraint trigger funding_check after insert or update of project_id on funding deferrable initially deferred for each row execute function vn_recheck_project();
create constraint trigger condition_check after insert or update on funding_condition deferrable initially deferred for each row when (new.key = 'period') execute function vn_recheck_project();
