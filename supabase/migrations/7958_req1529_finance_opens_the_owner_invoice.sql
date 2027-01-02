-- 7958 (REQ-1529, found by its own test on Jan 1 2027): an alert about an owner's bill ("Owner payment bounced") names the bill, whose
-- page is the owner's. Finance staff may not open that page (customer service, Fleet and Sales may), so the tap opened the home page.
-- Finance now gets Owner money with the bills of that status.
do $$
declare
  f regprocedure := 'app.alert_path_for(uuid,text,text,text,uuid,bigint)'::regprocedure; d text; k text := '  return case when v_field then ''/staff/field'' else ''/staff'' end;';
begin
  select pg_get_functiondef(p.oid) into d from pg_proc p where p.oid = f;
  if (length(d) - length(replace(d, k, ''))) / length(k) <> 1 then raise exception '7958: app.alert_path_for does not hold its last line once'; end if;
  execute replace(d, k, $n$  -- 7958: an owner's bill, for Finance: the owner's page is not theirs
  if p_entity = 'owner_invoice' then
    select '/staff/owner-money?tab=invoices' || case when i.status::text in ('partly_paid', 'failed', 'in_arrears') then '&status=' || i.status else '' end into v_try from owner_invoices i where i.id = p_entity_id;
    if v_try is not null and app.staff_may_open(p_user, v_try) then return v_try; end if;
  end if;
$n$ || k);
end $$;
