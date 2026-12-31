-- Worked example of design section 8 and the refusals, on an empty database after migrations 0001 to 1003. Run with psql -At; every must_fail line has to start with ok.
\set ON_ERROR_STOP 1
\pset pager off
\set QUIET 1
create function pg_temp.must_fail(q text, c text) returns text language plpgsql as $$
declare got text;
begin
  begin execute q; set constraints all immediate; exception when others then set constraints all deferred; get stacked diagnostics got = constraint_name; if got = c then return 'ok   ' || c; end if; return 'WRONG ' || c || ' got ' || coalesce(nullif(got, ''), sqlerrm); end;
  return 'NOT REFUSED ' || c;
end $$;
create function pg_temp.uid(k text) returns uuid language sql immutable as $$ select ('00000000-0000-7000-8000-' || substr(md5(k), 1, 12))::uuid $$;
insert into organization (id, name) values (pg_temp.uid('org'), 'Kulturverein Musterau e. V.');
select ov_seed_builtin_roles(pg_temp.uid('org'));
insert into app_user (id, organization_id, email, name) values (pg_temp.uid('u'), pg_temp.uid('org'), 'kasse@example.org', 'Kasse');
insert into file (id, organization_id, sha256, size_bytes, mime_type, name, purpose) values (pg_temp.uid('pdf'), pg_temp.uid('org'), repeat('a', 64), 1, 'application/pdf', 'n.pdf', 'grants');

-- Two projects, one funder each
insert into project (id, organization_id, name, vat_basis) values (pg_temp.uid('B'), pg_temp.uid('org'), 'Bund', 'gross'), (pg_temp.uid('S'), pg_temp.uid('org'), 'Stadt', 'gross');
insert into funding (id, organization_id, project_id, funder, funder_kind, financing, amount_cents) values
  (pg_temp.uid('fB'), pg_temp.uid('org'), pg_temp.uid('B'), 'Bundesamt Beispiel', 'federal', 'share', 720000), (pg_temp.uid('fS'), pg_temp.uid('org'), pg_temp.uid('S'), 'Stadt Musterau', 'municipal', null, 150000);
insert into funding_letter (id, organization_id, funding_id, kind, letter_on) values (pg_temp.uid('lB'), pg_temp.uid('org'), pg_temp.uid('fB'), 'notice', '2026-02-10'), (pg_temp.uid('lS'), pg_temp.uid('org'), pg_temp.uid('fS'), 'notice', '2026-04-20');
insert into funding_condition (organization_id, funding_id, key, value, letter_id, place, confirmed_at, confirmed_by) values
  (pg_temp.uid('org'), pg_temp.uid('fB'), 'period', '{"from":"2026-03-01","to":"2026-12-31"}', pg_temp.uid('lB'), 'Nr. 2', now(), pg_temp.uid('u')),
  (pg_temp.uid('org'), pg_temp.uid('fS'), 'period', '{"from":"2026-05-01","to":"2026-08-31"}', pg_temp.uid('lS'), 'Seite 1', now(), pg_temp.uid('u'));
create temp table ln (k text, project text, kind text, label text, pos int, cents bigint);
insert into ln values ('B1','B','expense','1 Personal',1,600000),('B2','B','expense','2 Honorare',2,200000),('B3','B','expense','3 Sachkosten',3,100000),('BZ','B','income','Zuwendung',1,720000),('BE','B','income','Eigenmittel',2,180000),
  ('S1','S','expense','1 Technik',1,150000),('S2','S','expense','2 Werbung',2,50000),('SZ','S','income','Zuwendung',1,150000),('SE','S','income','Eigenmittel',2,50000);
insert into budget_line (id, organization_id, project_id, kind, label, position) select pg_temp.uid(k), pg_temp.uid('org'), pg_temp.uid(project), kind, label, pos from ln;
insert into plan_version (id, organization_id, project_id, version, approved_on) values (pg_temp.uid('pB'), pg_temp.uid('org'), pg_temp.uid('B'), 1, '2026-02-10'), (pg_temp.uid('pS'), pg_temp.uid('org'), pg_temp.uid('S'), 1, '2026-04-20');
insert into plan_amount (organization_id, plan_version_id, line_id, cents) select pg_temp.uid('org'), pg_temp.uid('p' || project), pg_temp.uid(k), cents from ln;

-- The ten receipts of the sample list; the last column is the state after the import
create temp table rc (k text, paid date, inv date, payee text, reason text, cents bigint, alloc text, state text);
insert into rc values
  ('R01','2026-03-15','2026-03-15','Käthe Müster','Gehalt März mit Abgaben',300000,'B1=300000','counted'), ('R02','2026-04-15','2026-04-15','Käthe Müster','Gehalt April mit Abgaben',310000,'B1=310000','counted'),
  ('R03','2026-05-20','2026-05-12','Jörg Beispiel','Honorar Workshopleitung',238000,'B2=238000','counted'), ('R04','2026-06-12','2026-06-02','Bühnentechnik Muster GmbH','Miete Tonanlage',119000,'B3=35700 S1=83300','counted'),
  ('R05','2026-07-01','2026-06-25','Druckhaus Muster GmbH','Plakate',33333,'B3=11111 S2=22222','counted'), ('R06','2026-06-28','2026-06-28','Papier Probe e. K.','Bürobedarf',8990,'B3=8990 S2=4500','open'),
  ('R07',null,'2026-07-10','Zeltverleih Fiktiv','Pavillon',24000,'S1=24000','open'), ('R08','2027-01-15','2026-12-20','Druckhaus Muster GmbH','Dokumentation',15000,'B3=15000','open'),
  ('R09','2026-07-02','2026-07-02','Bühnentechnik Muster GmbH','Gutschrift Tonanlage',-11900,'B3=-3570 S1=-8330','counted'), ('R10','2026-07-01','2026-06-25','Druckhaus Muster GmbH','Plakate Sommerfest',33333,'S2=10000','open');
insert into receipt (id, organization_id, own_no, kind, payee, reason, invoice_on, paid_on, amount_cents, state, credit_of)
  select pg_temp.uid(k), pg_temp.uid('org'), k, case when k in ('R01','R02') then 'staff' else 'bill' end, payee, reason, inv, paid, cents, 'open', case k when 'R09' then pg_temp.uid('R04') end from rc;
insert into allocation (organization_id, receipt_id, project_id, line_id, basis, cents)
  select pg_temp.uid('org'), pg_temp.uid(rc.k), pg_temp.uid(left(a, 1)), pg_temp.uid(split_part(a, '=', 1)), 'gross', split_part(a, '=', 2)::bigint from rc, unnest(string_to_array(alloc, ' ')) a;
update receipt set state = 'counted' where own_no in (select k from rc where state = 'counted');
create view pg_temp.lines as select ln.k, ln.cents plan, coalesce(sum(a.cents) filter (where r.state = 'counted'), 0) counted, coalesce(sum(a.cents) filter (where r.state = 'open'), 0) open
  from ln left join allocation a on a.line_id = pg_temp.uid(ln.k) left join receipt r on r.id = a.receipt_id where ln.kind = 'expense' group by 1, 2 order by 1;
select 'import ' || k || ' plan ' || plan || ' counted ' || counted || ' open ' || open from pg_temp.lines;

-- What must not count
select pg_temp.must_fail('update receipt set state=''counted'' where own_no=''R06''', 'receipt_over_allocated');
select pg_temp.must_fail('update receipt set state=''counted'' where own_no=''R07''', 'receipt_incomplete');
select pg_temp.must_fail('update receipt set state=''counted'' where own_no=''R08''', 'receipt_period');
select pg_temp.must_fail('update allocation set cents=cents+1 where line_id=pg_temp.uid(''B3'') and receipt_id=pg_temp.uid(''R04'')', 'receipt_over_allocated');
select pg_temp.must_fail('update allocation set cents=-1 where line_id=pg_temp.uid(''B3'') and receipt_id=pg_temp.uid(''R04'')', 'allocation_sign');
select pg_temp.must_fail('update receipt set amount_cents=118999 where own_no=''R04''', 'receipt_over_allocated');
select pg_temp.must_fail('delete from allocation where receipt_id=pg_temp.uid(''R03'')', 'receipt_unassigned');
select pg_temp.must_fail('update allocation set basis=''net'' where receipt_id=pg_temp.uid(''R03'')', 'allocation_basis');
select pg_temp.must_fail('update project set vat_basis=''net'' where name=''Bund''', 'allocation_basis');
select pg_temp.must_fail('update project set vat_basis=null where name=''Bund''', 'allocation_basis');
select pg_temp.must_fail('update receipt set state=''left_out'' where own_no=''R08''', 'receipt_left_out');
select pg_temp.must_fail('update receipt set net_cents=119001 where own_no=''R04''', 'receipt_net');
select pg_temp.must_fail('update receipt set credit_of=pg_temp.uid(''R03'') where own_no=''R04''', 'receipt_credit');
select pg_temp.must_fail('update receipt set agent_draft=true where own_no=''R03''', 'receipt_incomplete');
select pg_temp.must_fail('update funding_condition set value=''{"from":"2026-04-01","to":"2026-12-31"}'' where funding_id=pg_temp.uid(''fB'')', 'condition_fixed');
select pg_temp.must_fail('delete from funding_condition', 'condition_fixed');
select pg_temp.must_fail('insert into funding_condition(organization_id,funding_id,key,value,confirmed_at) values (pg_temp.uid(''org''),pg_temp.uid(''fB''),''overrun'',''{"rule":"percent","percent":20}'',now())', 'condition_source');
select pg_temp.must_fail('insert into funding_condition(organization_id,funding_id,key,value) values (pg_temp.uid(''org''),pg_temp.uid(''fB''),''period'',''{"from":"2026-04-01"}'')', 'condition_period');
select pg_temp.must_fail('update funding_condition set replaced_at=now() where funding_id=pg_temp.uid(''fB'')', 'receipt_period_missing');
-- A shorter period in a changed notice hits receipts that count
select pg_temp.must_fail('do $x$ begin update funding_condition set replaced_at=now() where funding_id=pg_temp.uid(''fB'') and key=''period''; insert into funding_condition(organization_id,funding_id,key,value,letter_id,place,confirmed_at) values (pg_temp.uid(''org''),pg_temp.uid(''fB''),''period'',''{"from":"2026-04-01","to":"2026-12-31"}'',pg_temp.uid(''lB''),''x'',now()); end $x$', 'receipt_period');
-- A second funder without a recorded period stops every counted receipt of the project
select pg_temp.must_fail('insert into funding(organization_id,project_id,funder,funder_kind,amount_cents) values (pg_temp.uid(''org''),pg_temp.uid(''B''),''Stiftung'',''foundation'',1)', 'receipt_period_missing');

-- The corrections
begin;
delete from allocation where receipt_id = pg_temp.uid('R06') and line_id = pg_temp.uid('S2');
update receipt set state = 'counted' where own_no = 'R06';
update receipt set paid_on = '2026-07-14', state = 'counted' where own_no = 'R07';
update receipt set state = 'left_out', left_out_reason = 'nach dem Ende bezahlt' where own_no = 'R08';
update receipt set state = 'left_out', left_out_reason = 'doppelt, siehe R05' where own_no = 'R10';
commit;
select 'corrected ' || k || ' plan ' || plan || ' counted ' || counted || ' open ' || open from pg_temp.lines;
select 'all shares ' || (select sum(a.cents) from allocation a join receipt r on r.id = a.receipt_id where r.state = 'counted') || ' = all counted receipts ' || (select sum(amount_cents) from receipt where state = 'counted');
-- A reason lets a day outside the period count; without the reason it stops again
begin;
insert into receipt_reason (organization_id, receipt_id, rule, funding_id, reason) values (pg_temp.uid('org'), pg_temp.uid('R08'), 'period', pg_temp.uid('fB'), 'laut Schreiben vom 05.01.2027 anerkannt');
update receipt set state = 'counted', left_out_reason = null where own_no = 'R08';
set constraints all immediate;
select 'with reason R08 ' || state from receipt where own_no = 'R08';
set constraints all deferred;
select pg_temp.must_fail('delete from receipt_reason', 'receipt_period');
rollback;

-- Net and gross in one receipt: 119.00 with VAT, 100.00 without
insert into project (id, organization_id, name, vat_basis) values (pg_temp.uid('N'), pg_temp.uid('org'), 'Netto', 'net');
insert into funding (id, organization_id, project_id, funder, funder_kind, amount_cents) values (pg_temp.uid('fN'), pg_temp.uid('org'), pg_temp.uid('N'), 'Land', 'state', 1);
insert into funding_letter (id, organization_id, funding_id, kind, letter_on) values (pg_temp.uid('lN'), pg_temp.uid('org'), pg_temp.uid('fN'), 'notice', '2026-02-10');
insert into funding_condition (organization_id, funding_id, key, value, letter_id, place, confirmed_at) values (pg_temp.uid('org'), pg_temp.uid('fN'), 'period', '{"from":"2026-01-01","to":"2026-12-31"}', pg_temp.uid('lN'), 'S. 1', now());
insert into budget_line (id, organization_id, project_id, kind, label, position) values (pg_temp.uid('N1'), pg_temp.uid('org'), pg_temp.uid('N'), 'expense', 'Sach', 1);
begin;
insert into receipt (id, organization_id, own_no, payee, reason, paid_on, amount_cents, net_cents, state) values (pg_temp.uid('R20'), pg_temp.uid('org'), 'R20', 'Muster GmbH', 'Kabel', '2026-06-01', 11900, 10000, 'counted');
insert into allocation (organization_id, receipt_id, project_id, line_id, basis, cents) values (pg_temp.uid('org'), pg_temp.uid('R20'), pg_temp.uid('N'), pg_temp.uid('N1'), 'net', 6000), (pg_temp.uid('org'), pg_temp.uid('R20'), pg_temp.uid('B'), pg_temp.uid('B3'), 'gross', 4760);
commit;
select 'net 60.00 + gross 47.60 of 119.00/100.00: ' || state from receipt where own_no = 'R20';
select pg_temp.must_fail('update allocation set cents=4761 where receipt_id=pg_temp.uid(''R20'') and basis=''gross''', 'receipt_over_allocated');
select pg_temp.must_fail('update allocation set cents=case basis when ''net'' then 10000 else 1900 end where receipt_id=pg_temp.uid(''R20'')', 'receipt_over_allocated');
select pg_temp.must_fail('update receipt set net_cents=null where own_no=''R20''', 'allocation_net');
delete from receipt where own_no = 'R20';

-- Income and the proof
select pg_temp.must_fail('insert into income(organization_id,project_id,line_id,received_on,cents,payer,reason,spent_on) values (pg_temp.uid(''org''),pg_temp.uid(''B''),pg_temp.uid(''BE''),''2026-03-10'',1,''x'',''x'',''2026-03-11'')', 'income_spent');
insert into income (organization_id, project_id, line_id, funding_id, received_on, cents, payer, reason) values
  (pg_temp.uid('org'), pg_temp.uid('B'), pg_temp.uid('BZ'), pg_temp.uid('fB'), '2026-03-10', 300000, 'Bundesamt Beispiel', 'Rate 1'), (pg_temp.uid('org'), pg_temp.uid('B'), pg_temp.uid('BZ'), pg_temp.uid('fB'), '2026-06-01', 420000, 'Bundesamt Beispiel', 'Rate 2'),
  (pg_temp.uid('org'), pg_temp.uid('B'), pg_temp.uid('BE'), null, '2026-03-01', 180000, 'Kulturverein Musterau e. V.', 'Eigenmittel');
insert into proof (id, organization_id, funding_id, kind, from_on, to_on) values (pg_temp.uid('P'), pg_temp.uid('org'), pg_temp.uid('fB'), 'final', '2026-03-01', '2026-12-31');
select pg_temp.must_fail('update proof set frozen_at=now()', 'proof_payment_missing');
update receipt set payment_proof = 'paper';
select pg_temp.must_fail('update proof set frozen_at=now()', 'proof_rows');
insert into proof_row (organization_id, proof_id, side, position, receipt_id, income_id, line_id, day, party, reason, own_no, invoice_no, invoice_on, payment_cents, net_cents, invoice_cents, basis, cents)
  select pg_temp.uid('org'), pg_temp.uid('P'), case when receipt_id is null then 'income' else 'expense' end, row_number() over (partition by line_id order by day, own_no), c.* from vn_counting(pg_temp.uid('B'), null, null) c;
select 'row ' || l.label || ' ' || p.position || ' ' || p.own_no || ' ' || p.day || ' ' || p.cents from proof_row p join budget_line l on l.id = p.line_id where side = 'expense' order by l.position, p.position;
select 'proof expenses ' || sum(cents) filter (where side = 'expense') || ' income ' || sum(cents) filter (where side = 'income') from proof_row;
select pg_temp.must_fail('update proof set frozen_at=now()', 'proof_incomplete');
update receipt set state = 'open' where own_no = 'R03';
select pg_temp.must_fail('update proof set frozen_at=now()', 'proof_open_receipts');
update receipt set state = 'counted' where own_no = 'R03';
update proof_row set cents = cents + 1 where own_no = 'R03';
select pg_temp.must_fail('update proof set frozen_at=now()', 'proof_rows');
update proof_row set cents = cents - 1, party = 'Jemand anderes' where own_no = 'R03';
select pg_temp.must_fail('update proof set frozen_at=now()', 'proof_rows');
update proof_row set party = 'Jörg Beispiel' where own_no = 'R03';
update proof set frozen_at = now(), plan_version_id = pg_temp.uid('pB'), sha256 = repeat('b', 64), pdf_file_id = pg_temp.uid('pdf'), xlsx_file_id = pg_temp.uid('pdf');
select pg_temp.must_fail('update proof_row set cents=1', 'proof_fixed');
select pg_temp.must_fail('update proof set report=''x''', 'proof_fixed');
select pg_temp.must_fail('delete from proof', 'proof_fixed');
select pg_temp.must_fail('update receipt set amount_cents=119001 where own_no=''R04''', 'receipt_in_proof');
select pg_temp.must_fail('update receipt set state=''open'' where own_no=''R04''', 'receipt_in_proof');
select pg_temp.must_fail('delete from receipt where own_no=''R03''', 'receipt_in_proof');
select pg_temp.must_fail('update allocation set cents=1 where receipt_id=pg_temp.uid(''R04'') and line_id=pg_temp.uid(''B3'')', 'receipt_in_proof');
select pg_temp.must_fail('update income set cents=1', 'receipt_in_proof');
select pg_temp.must_fail('update receipt set invoice_cents=1 where own_no=''R03''', 'receipt_in_proof');
select pg_temp.must_fail('update plan_amount set cents=1 where line_id=pg_temp.uid(''B1'')', 'plan_fixed');
insert into plan_version (id, organization_id, project_id, version, approved_on) values (pg_temp.uid('pB2'), pg_temp.uid('org'), pg_temp.uid('B'), 2, '2026-09-01');
select pg_temp.must_fail('update plan_amount set plan_version_id=pg_temp.uid(''pB2'') where line_id=pg_temp.uid(''B1'')', 'plan_fixed');
select pg_temp.must_fail('update budget_line set label=''9 Anders'' where id=pg_temp.uid(''B1'')', 'plan_fixed');
update budget_line set label = '1 Bühnentechnik' where id = pg_temp.uid('S1'); update budget_line set label = '1 Technik' where id = pg_temp.uid('S1');
select pg_temp.must_fail('update budget_line set source=''own'' where id=pg_temp.uid(''S1'')', 'line_source');
-- Free: the files and notes, and the share of the city, whose proof is not frozen
update receipt set note = 'Scan nachgereicht', payment_proof = 'file' where own_no = 'R04';
update allocation set cents = 83200 where receipt_id = pg_temp.uid('R04') and line_id = pg_temp.uid('S1');
update allocation set cents = 83300 where receipt_id = pg_temp.uid('R04') and line_id = pg_temp.uid('S1');
-- Back to the draft before filing, then filed, then corrected
update proof set frozen_at = null; update proof_row set note = 'Schlüssel 30/70' where own_no = 'R04'; update proof set frozen_at = now();
update proof set filed_on = '2027-04-20', filed_how = 'per Post';
select pg_temp.must_fail('update proof set frozen_at=null, filed_on=null, filed_how=null', 'proof_fixed');
update proof set filed_on='2027-04-21'; -- a wrong day can be corrected, nothing else
select pg_temp.must_fail('update proof set report=''x''', 'proof_fixed');
select pg_temp.must_fail('insert into proof(organization_id,funding_id,kind,from_on,to_on,version) select organization_id,funding_id,kind,from_on,to_on,2 from proof', 'proof_correction');
update proof set reopened_at = now();
insert into proof (organization_id, funding_id, kind, from_on, to_on, version, replaces_id, correction_reason) select organization_id, funding_id, kind, from_on, to_on, 2, id, 'Rückfrage des Förderers' from proof;
select pg_temp.must_fail('update proof_row set proof_id=(select id from proof where version=2)', 'proof_fixed');
-- A funding without a proof goes with its letters and rules; a rule alone does not
insert into funding (id, organization_id, project_id, funder, funder_kind, amount_cents) values (pg_temp.uid('fX'), pg_temp.uid('org'), pg_temp.uid('N'), 'Falsch angelegt', 'other', 1);
insert into funding_letter (id, organization_id, funding_id, kind, letter_on) values (pg_temp.uid('lX'), pg_temp.uid('org'), pg_temp.uid('fX'), 'notice', '2026-02-10');
insert into funding_condition (organization_id, funding_id, key, value, letter_id, place, confirmed_at) values (pg_temp.uid('org'), pg_temp.uid('fX'), 'retention', '{"years":5}', pg_temp.uid('lX'), 'S. 1', now());
select pg_temp.must_fail('delete from funding_condition where funding_id=pg_temp.uid(''fX'')', 'condition_fixed');
delete from funding where id = pg_temp.uid('fX');
select case when exists (select 1 from funding_condition where funding_id = pg_temp.uid('fX')) then 'WRONG' else 'ok   ' end || ' funding deleted with its rules';
update receipt set reason = 'Miete Tonanlage, zwei Tage' where own_no = 'R04';
select 'after the correction started the filed rows still say: ' || reason from proof_row where own_no = 'R04';
