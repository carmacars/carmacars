-- 7843 (REQ-1449): an owner invoice taken from a payout in full closes its To dos, like one that is paid. Only "paid" and "void" did, so Finance held
--    17 invoices as unpaid that had nothing left to collect. The nightly tidy closes the ones left from before.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7843: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

create or replace function app.owner_invoice_tasks_close() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  if new.status is not distinct from old.status then return null; end if;
  if new.status in ('void', 'paid', 'deducted') then
    update tasks set status = case when new.status = 'void' then 'cancelled' else 'done' end,
           completed_at = case when new.status = 'void' then completed_at else now() end,
           completion_note = coalesce(completion_note, case new.status when 'void' then 'The invoice was voided' when 'paid' then 'The invoice is paid'
                                                            else 'The invoice was deducted from the payout in full' end)
     where related_id = new.id and task_type in ('collect_upfront', 'debit_failed', 'arrears', 'owner_card_charge') and status in ('open', 'in_progress', 'waiting');
  end if;
  return null;
end $$;
select pg_temp.patch_fn('app.job_task_hygiene_pre0325(timestamptz)'::regprocedure,
  $q$  update tasks t set status = case when i.status = 'paid' then 'done' else 'cancelled' end,
         completed_at = case when i.status = 'paid' then p_now else t.completed_at end,
         completion_note = coalesce(t.completion_note, case when i.status = 'paid' then 'The invoice is paid' else 'The invoice was voided' end)$q$,
  $q$  update tasks t set status = case when i.status = 'void' then 'cancelled' else 'done' end,
         completed_at = case when i.status = 'void' then t.completed_at else p_now end,
         completion_note = coalesce(t.completion_note, case i.status when 'void' then 'The invoice was voided' when 'paid' then 'The invoice is paid'
                                                                     else 'The invoice was deducted from the payout in full' end)$q$);
select pg_temp.patch_fn('app.job_task_hygiene_pre0325(timestamptz)'::regprocedure,
  $q$and i.status in ('void', 'paid');$q$, $q$and i.status in ('void', 'paid', 'deducted');$q$);
