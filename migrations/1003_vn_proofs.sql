-- A proof of use is worked on as a draft, then frozen as a copy of its rows, then marked as filed. A filed one is corrected only by a new version.
create table proof (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  funding_id uuid not null references funding(id),
  kind text not null check (kind in ('final', 'interim')),
  from_on date not null,
  to_on date not null,
  version smallint not null default 1 check (version > 0),
  replaces_id uuid references proof(id),
  correction_reason text check (length(correction_reason) between 3 and 1000),
  report text check (length(report) <= 100000),                    -- Sachbericht, written by a person
  explanations jsonb not null default '{}',                        -- line id -> why it differs from the plan
  seen jsonb not null default '[]',                                -- notes a person has read before freezing
  plan_version_id uuid references plan_version(id),
  sha256 text check (sha256 ~ '^[0-9a-f]{64}$'),
  pdf_file_id uuid references file(id),
  xlsx_file_id uuid references file(id),
  frozen_at timestamptz,
  frozen_by uuid references app_user(id),
  filed_on date,
  filed_how text check (length(filed_how) between 1 and 200),
  reopened_at timestamptz,                                         -- a correction was started; the figures of the receipts are free again
  outcome text check (length(outcome) <= 5000),                    -- answer of the funder
  outcome_on date,
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint proof_period check (to_on >= from_on),
  constraint proof_correction check ((version = 1) = (replaces_id is null) and (version = 1) = (correction_reason is null)),
  constraint proof_incomplete check (frozen_at is null or num_nulls(plan_version_id, sha256, pdf_file_id, xlsx_file_id) = 0),
  constraint proof_order check ((filed_on is null or frozen_at is not null) and (filed_on is null) = (filed_how is null) and (reopened_at is null or filed_on is not null) and (outcome_on is null or filed_on is not null)),
  unique (funding_id, kind, from_on, version)
);
create unique index proof_one_draft on proof (funding_id, kind, from_on) where frozen_at is null;
create trigger zz_bump_updated_at before update on proof for each row execute function ov_bump_updated_at();

create table proof_row (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  proof_id uuid not null references proof(id) on delete cascade,
  side text not null check (side in ('expense', 'income')),
  position integer not null check (position > 0),                  -- within its line, by day
  line_id uuid not null references budget_line(id),
  receipt_id uuid references receipt(id),
  income_id uuid references income(id),
  day date not null,
  party text not null,
  reason text not null,
  own_no text,
  invoice_no text,
  invoice_on date,
  payment_cents bigint not null,                                   -- the whole payment, for a split receipt
  net_cents bigint,                                                -- its part without VAT, if known
  invoice_cents bigint,                                            -- total of the bill, if it is paid in parts
  basis text check (basis in ('gross', 'net')),
  cents bigint not null check (cents <> 0),                        -- what counts here
  note text,                                                       -- key of a split, reason for a day outside the period
  constraint proof_row_source check ((side = 'expense') = (receipt_id is not null) and (side = 'income') = (income_id is not null)),
  unique (proof_id, side, line_id, position)
);
create index proof_row_receipt_idx on proof_row (receipt_id) where receipt_id is not null;
create index proof_row_income_idx on proof_row (income_id) where income_id is not null;

-- What counts in a project between two days (null = all days), in the columns a proof copies. The only source of rows, sums and the check below.
create function vn_counting(pid uuid, from_on date, to_on date)
returns table (receipt_id uuid, income_id uuid, line_id uuid, day date, party text, reason text, own_no text, invoice_no text, invoice_on date, payment_cents bigint, net_cents bigint, invoice_cents bigint, basis text, cents bigint)
language sql stable as $$
  select r.id, null::uuid, a.line_id, r.paid_on, r.payee, r.reason, r.own_no, r.invoice_no, r.invoice_on, r.amount_cents, r.net_cents, r.invoice_cents, a.basis, a.cents
  from allocation a join receipt r on r.id = a.receipt_id where a.project_id = pid and r.state = 'counted' and r.paid_on between coalesce(from_on, '-infinity') and coalesce(to_on, 'infinity')
  union all
  select null, i.id, i.line_id, i.received_on, i.payer, i.reason, null, null, null, i.cents, null, null, null, i.cents
  from income i where i.project_id = pid and i.received_on between coalesce(from_on, '-infinity') and coalesce(to_on, 'infinity');
$$;

-- A credit note of a receipt that has a share here, given back here less than that share asks for or not assigned at all. Without it the expenses are too high.
-- Expected as in the point credit_short (shared/vn/points.ts): the credit shared like the receipt, each share rounded down.
create function vn_credit_open(pid uuid, from_on date, to_on date) returns boolean language sql stable as $$
  select exists (
    select 1 from receipt c join receipt p on p.id = c.credit_of
    where c.state <> 'left_out' and p.state <> 'left_out' and (c.paid_on is null or c.paid_on between coalesce(from_on, '-infinity') and coalesce(to_on, 'infinity'))
      and exists (select 1 from allocation a where a.receipt_id = p.id and a.project_id = pid)
      and (not exists (select 1 from allocation a where a.receipt_id = c.id)
        or (select coalesce(sum(abs(a.cents)), 0) from allocation a where a.receipt_id = c.id and a.project_id = pid)
         < (select sum(case when a.basis = 'net' and p.net_cents is not null and c.net_cents is not null then div(abs(c.net_cents)::numeric * abs(a.cents), abs(p.net_cents)) else div(abs(c.amount_cents)::numeric * abs(a.cents), abs(p.amount_cents)) end)
            from allocation a where a.receipt_id = p.id and a.project_id = pid)));
$$;

create function vn_proof_row_guard() returns trigger language plpgsql as $$
begin
  if current_setting('vn.purge', true) = 'on' then return case tg_op when 'DELETE' then old else new end; end if;
  -- Old and new proof: a row may not be moved out of a frozen one either.
  if exists (select 1 from proof where id in (case when tg_op <> 'INSERT' then old.proof_id end, case when tg_op <> 'DELETE' then new.proof_id end) and frozen_at is not null) then
    raise exception 'rows of a frozen proof do not change' using errcode = 'check_violation', constraint = 'proof_fixed';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end $$;
create trigger proof_row_guard before insert or update or delete on proof_row for each row execute function vn_proof_row_guard();

create function vn_proof_guard() returns trigger language plpgsql as $$
declare pid uuid; frozen_part text[] := array['filed_on', 'filed_how', 'reopened_at', 'outcome', 'outcome_on', 'updated_at'];
begin
  if current_setting('vn.purge', true) = 'on' then return case tg_op when 'DELETE' then old else new end; end if;
  if tg_op = 'DELETE' then
    if old.frozen_at is not null then raise exception 'a frozen proof stays' using errcode = 'check_violation', constraint = 'proof_fixed'; end if;
    return old;
  end if;
  if tg_op = 'INSERT' then
    if new.frozen_at is not null then raise exception 'a proof starts as a draft' using errcode = 'check_violation', constraint = 'proof_fixed'; end if;
    return new;
  end if;
  -- The day it was handed in is what a person says: it can be corrected, never taken back.
  if old.filed_on is not null and (new.filed_on is null or (to_jsonb(new) - frozen_part) <> (to_jsonb(old) - frozen_part) or (old.reopened_at is not null and new.reopened_at is distinct from old.reopened_at)) then
    raise exception 'a filed proof does not change' using errcode = 'check_violation', constraint = 'proof_fixed';
  end if;
  if old.frozen_at is not null and new.frozen_at is not null and old.filed_on is null
     and (to_jsonb(new) - array['filed_on', 'filed_how', 'updated_at']) <> (to_jsonb(old) - array['filed_on', 'filed_how', 'updated_at']) then
    raise exception 'a frozen proof does not change' using errcode = 'check_violation', constraint = 'proof_fixed';
  end if;
  if old.frozen_at is null and new.frozen_at is not null then
    select project_id into pid from funding where id = new.funding_id;
    perform 1 from project where id = pid for no key update;
    -- No receipt is undecided, every counted one has its proof of payment or the reason why it is missing, and the rows are exactly what counts.
    if exists (select 1 from allocation a join receipt r on r.id = a.receipt_id where a.project_id = pid and r.state = 'open' and (new.kind = 'final' or r.paid_on is null or r.paid_on between new.from_on and new.to_on)) then
      raise exception 'open receipts' using errcode = 'check_violation', constraint = 'proof_open_receipts';
    end if;
    if exists (select 1 from allocation a join receipt r on r.id = a.receipt_id where a.project_id = pid and r.state = 'counted' and r.payment_proof is null and not exists (select 1 from receipt_reason x where x.receipt_id = r.id and x.rule = 'payment') and (new.kind = 'final' or r.paid_on between new.from_on and new.to_on)) then
      raise exception 'proof of payment missing' using errcode = 'check_violation', constraint = 'proof_payment_missing';
    end if;
    if vn_credit_open(pid, case new.kind when 'interim' then new.from_on end, case new.kind when 'interim' then new.to_on end) then
      raise exception 'credit note missing' using errcode = 'check_violation', constraint = 'proof_credit_open';
    end if;
    if exists (
      (select * from vn_counting(pid, case new.kind when 'interim' then new.from_on end, case new.kind when 'interim' then new.to_on end)
       except all select receipt_id, income_id, line_id, day, party, reason, own_no, invoice_no, invoice_on, payment_cents, net_cents, invoice_cents, basis, cents from proof_row where proof_id = new.id)
      union all
      (select receipt_id, income_id, line_id, day, party, reason, own_no, invoice_no, invoice_on, payment_cents, net_cents, invoice_cents, basis, cents from proof_row where proof_id = new.id
       except all select * from vn_counting(pid, case new.kind when 'interim' then new.from_on end, case new.kind when 'interim' then new.to_on end))) then
      raise exception 'rows differ from what counts' using errcode = 'check_violation', constraint = 'proof_rows';
    end if;
  end if;
  return new;
end $$;
create trigger proof_guard before insert or update or delete on proof for each row execute function vn_proof_guard();

-- What stands in a frozen proof keeps its figures until a correction is started.
create function vn_in_proof(rid uuid, iid uuid, pid uuid default null) returns boolean language sql stable as $$
  select exists (select 1 from proof_row r join proof p on p.id = r.proof_id join budget_line l on l.id = r.line_id
    where (r.receipt_id = rid or r.income_id = iid) and (pid is null or l.project_id = pid) and p.frozen_at is not null and p.reopened_at is null);
$$;
create function vn_receipt_lock() returns trigger language plpgsql as $$
declare rid uuid;
begin
  if current_setting('vn.purge', true) = 'on' then return case tg_op when 'DELETE' then old else new end; end if;
  if tg_table_name = 'income' then
    perform 1 from project where id = old.project_id for share;
    if tg_op = 'UPDATE' and (new.project_id, new.line_id, new.funding_id, new.received_on, new.cents, new.payer, new.reason) is not distinct from (old.project_id, old.line_id, old.funding_id, old.received_on, old.cents, old.payer, old.reason) then return new; end if;
    if vn_in_proof(null, old.id) then raise exception 'in a frozen proof' using errcode = 'check_violation', constraint = 'receipt_in_proof'; end if;
    return case tg_op when 'DELETE' then old else new end;
  end if;
  if tg_table_name = 'receipt' then
    rid := old.id;
    if tg_op = 'UPDATE' and (new.payee, new.reason, new.own_no, new.invoice_no, new.invoice_on, new.paid_on, new.amount_cents, new.net_cents, new.invoice_cents, new.kind, new.state) is not distinct from
       (old.payee, old.reason, old.own_no, old.invoice_no, old.invoice_on, old.paid_on, old.amount_cents, old.net_cents, old.invoice_cents, old.kind, old.state) then return new; end if;
  else
    -- Only the shares of the project in that proof are fixed: the rest of the receipt may still go to another project.
    if tg_op <> 'INSERT' then
      perform 1 from project where id = old.project_id for share;
      if vn_in_proof(old.receipt_id, null, old.project_id) then raise exception 'in a frozen proof' using errcode = 'check_violation', constraint = 'receipt_in_proof'; end if;
    end if;
    if tg_op <> 'DELETE' then
      perform 1 from project where id = new.project_id for share;
      if vn_in_proof(new.receipt_id, null, new.project_id) then raise exception 'in a frozen proof' using errcode = 'check_violation', constraint = 'receipt_in_proof'; end if;
    end if;
    return case tg_op when 'DELETE' then old else new end;
  end if;
  perform 1 from project where id in (select project_id from allocation where receipt_id = rid) order by id for share;
  if vn_in_proof(rid, null) then raise exception 'in a frozen proof' using errcode = 'check_violation', constraint = 'receipt_in_proof'; end if;
  return case tg_op when 'DELETE' then old else new end;
end $$;
create trigger receipt_lock before update or delete on receipt for each row execute function vn_receipt_lock();
create trigger allocation_lock before insert or update or delete on allocation for each row execute function vn_receipt_lock();
create trigger income_lock before update or delete on income for each row execute function vn_receipt_lock();

-- A plan that a frozen proof was measured against stays as it is, names of its lines included.
create function vn_plan_lock() returns trigger language plpgsql as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end; vids uuid[];
begin
  if current_setting('vn.purge', true) = 'on' then return case tg_op when 'DELETE' then old else new end; end if;
  if tg_table_name = 'budget_line' then
    if tg_op = 'UPDATE' and o - 'position' = n - 'position' then return new; end if;
    select array_agg(plan_version_id) into vids from plan_amount where line_id = (o->>'id')::uuid;
  elsif tg_table_name = 'plan_version' then vids := array[(o->>'id')::uuid];
  else vids := array[(o->>'plan_version_id')::uuid, (n->>'plan_version_id')::uuid];
  end if;
  if exists (select 1 from proof where plan_version_id = any(vids) and frozen_at is not null) then
    raise exception 'the plan of a frozen proof stays' using errcode = 'check_violation', constraint = 'plan_fixed';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end $$;
create trigger plan_version_lock before update or delete on plan_version for each row execute function vn_plan_lock();
create trigger plan_amount_lock before insert or update or delete on plan_amount for each row execute function vn_plan_lock();
create trigger budget_line_lock before update on budget_line for each row execute function vn_plan_lock();
