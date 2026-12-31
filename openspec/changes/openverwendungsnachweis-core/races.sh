#!/usr/bin/env bash
# Two connections against the database that schema-check.sql left behind: races.sh postgres://.../db. Every line has to start with ok.
set -u
U=$1; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
q() { psql "$U" -At -v ON_ERROR_STOP=1 "$@" 2>&1; }
one() { q -c "$1" | head -1; }
# race <name> <error of the loser> <first transaction> <second transaction>: exactly one commits, the other gets that error.
race() {
  q -c begin -c "$3" -c "select pg_sleep(1)" -c commit >"$T/a" & sleep 0.3
  q -c begin -c "$4" -c commit >"$T/b"; wait
  if [ "$(cat "$T/a" "$T/b" | grep -c '^COMMIT')" = 1 ] && [ "$(cat "$T/a" "$T/b" | grep -c "ERROR.*$2")" = 1 ]; then echo "ok   $1"; else echo "WRONG $1"; cat "$T/a" "$T/b"; fi
}
O=$(one "select id from organization"); B=$(one "select id from project where name='Bund'"); S=$(one "select id from project where name='Stadt'")
B2=$(one "select id from budget_line where project_id='$B' and label like '2%'"); B3=$(one "select id from budget_line where project_id='$B' and label like '3%'"); S1=$(one "select id from budget_line where project_id='$S' and label like '1%'")
share() { echo "insert into allocation (organization_id,receipt_id,project_id,line_id,basis,cents) values ('$O','$R','$1','$2','gross',$3);"; }

R=$(one "insert into receipt (organization_id,own_no,payee,reason,paid_on,amount_cents) values ('$O','RACE','x','x','2026-06-01',10000) returning id")
race 'two people give 60.00 of 100.00 to two projects, the first counts it' receipt_over_allocated "$(share "$B" "$B3" 6000) update receipt set state='counted' where id='$R'" "$(share "$S" "$S1" 6000)"
q -c "update receipt set state='open' where id='$R'" -c "delete from allocation where receipt_id='$R'" -c "$(share "$B" "$B3" 1000)" -c "update receipt set state='counted' where id='$R'" >/dev/null
race 'the same on a receipt that already counts' receipt_over_allocated "$(share "$S" "$S1" 6000)" "$(share "$B" "$B2" 6000)"

q -c "update receipt set state='open' where id='$R'" -c "delete from allocation where receipt_id='$R'" -c "update receipt set paid_on='2026-08-30' where id='$R'" -c "$(share "$S" "$S1" 100)" >/dev/null
F=$(one "select id from funding where project_id='$S'")
race 'the period gets shorter while a receipt starts to count' receipt_period "update receipt set state='counted' where id='$R'" \
  "update funding_condition set replaced_at=now() where funding_id='$F' and key='period' and replaced_at is null; insert into funding_condition (organization_id,funding_id,key,value,letter_id,place,confirmed_at) select '$O','$F','period','{\"from\":\"2026-05-01\",\"to\":\"2026-08-15\"}',id,'x',now() from funding_letter where funding_id='$F' limit 1"
q -c "update receipt set state='open' where id='$R'" -c "delete from receipt where id='$R'" >/dev/null

P=$(one "select id from proof where version=2")
q -c "insert into proof_row (organization_id,proof_id,side,position,receipt_id,income_id,line_id,day,party,reason,own_no,invoice_no,invoice_on,payment_cents,net_cents,invoice_cents,basis,cents) select '$O','$P',case when receipt_id is null then 'income' else 'expense' end,row_number() over (partition by line_id order by day,own_no),c.* from vn_counting('$B',null,null) c" >/dev/null
FREEZE="update proof set frozen_at=now(),plan_version_id=(select plan_version_id from proof where version=1),sha256=repeat('c',64),pdf_file_id=(select pdf_file_id from proof where version=1),xlsx_file_id=(select pdf_file_id from proof where version=1) where id='$P'"
race 'a receipt changes while its proof is frozen' 'in a frozen proof' "$FREEZE" "update receipt set amount_cents=amount_cents+100 where own_no='R03'"
q -c "update proof set frozen_at=null where id='$P'" >/dev/null
race 'a proof is frozen while a receipt changes' 'rows differ' "update receipt set amount_cents=amount_cents+100 where own_no='R03'; update allocation set cents=cents+100 where receipt_id=(select id from receipt where own_no='R03')" "$FREEZE"
