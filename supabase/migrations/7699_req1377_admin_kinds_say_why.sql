-- 7699 (REQ-1377): from here on a kind of To do can only be an Admin's with its reason written in task_rules.admin_only.
-- Separate from 7671, because releases between the two (7675) add Admin kinds that do not know the column. SCHEMA_MARKER 7699.
update task_rules set admin_only = 'an account setting only the company''s own Airwallex sign-in can change'
 where task_type = 'owner_debit_refused' and queue = 'admin';
update task_rules set admin_only = 'decided by an Admin before REQ-1377' where queue = 'admin' and length(btrim(coalesce(admin_only, ''))) < 5;

alter table task_rules add constraint task_rules_admin_says_why check (queue <> 'admin' or length(btrim(coalesce(admin_only, ''))) >= 5);

-- A prepared deposit release (7688) stays on the list while its refund still waits for the card processor, or failed there (a hold that was let go moves no money, so only its failure counts).
do $$
declare
  d text := pg_get_functiondef('app.prepared_release_wrong(tasks)'::regprocedure);
  a constant text := 'if v_ask is null or t.booking_id is null then return null; end if;';
begin
  if position(a in d) = 0 then raise exception '7699: the start of prepared_release_wrong was not found'; end if;
  execute replace(d, a, a || $n$
  if exists (select 1 from payments p where p.booking_id = t.booking_id and p.purpose = 'deposit'
              and (p.kind = 'refund' and p.status not in ('succeeded', 'cancelled') or p.kind = 'release' and p.status = 'failed')) then return null; end if;   -- 7699$n$);
end $$;
