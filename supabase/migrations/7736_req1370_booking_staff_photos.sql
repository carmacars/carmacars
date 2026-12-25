-- 7736: REQ-1370, REQ-1371: Sales, customer service and Admins check cars out and in from the booking page through the field
-- portal's steps (0130). The door lets them do four named steps on their own job. 7634 added a fifth, 'add_photo', for the
-- photos sent in one go, and the door did not know it: each photo of theirs was refused ("Only field staff may do this") and
-- the check-out could not be finished. The same rule now covers it: only their own job, only a check-out or a check-in.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7736: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn((select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = 'door_pre0131'),
  $o$p_name in ('save_report', 'complete_handover',$o$, $n$p_name in ('save_report', 'add_photo', 'complete_handover',$n$);
