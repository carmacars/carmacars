-- 6627 (REQ-1061 addendum, owner Dec 12 2026 13:14 UTC): "Why would I verify bank details? Owners put them in and then we
-- send out payment. There's nothing for me to do there".
-- Bank details an owner (or an Admin for the owner) enters are in use at once: the new account becomes the current one,
-- verified by the system (verification_method 'owner entered, no manual check (REQ-1061)'), and no "Verify new payout
-- details" To do is made. The owner still gets the security email that their details changed (0022), so a change they did
-- not make is seen. e-Transfer details, staff and partner accounts keep the Admin check. Backfill: each owner's newest
-- unverified bank account entered after the current one takes over, and the open owner To dos are closed.
-- Applied migrations are not edited. SCHEMA_MARKER 6627.

-- grants follow the function a wrapper replaces
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.submit_payout_account(uuid, uuid, jsonb) rename to submit_payout_account_pre6627;
create function app.submit_payout_account(p_owner uuid, p_by uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_id uuid := app.submit_payout_account_pre6627(p_owner, p_by, p);
begin
  perform app.owner_bank_use_now(v_id);
  return v_id;
end $$;
select pg_temp.copy_grants('app.submit_payout_account(uuid, uuid, jsonb)'::regprocedure, 'app.submit_payout_account_pre6627(uuid, uuid, jsonb)'::regprocedure);

-- a bank account the owner entered becomes the one in use (no manual check); e-Transfer details keep the Admin check
create function app.owner_bank_use_now(p_account uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a owner_payout_accounts;
begin
  select * into a from owner_payout_accounts where id = p_account for update;
  if a.id is null or a.method <> 'bank_transfer' or a.verified_at is not null
     or coalesce(a.institution_no, '') !~ '^\d{3}$' or coalesce(a.transit_no, '') !~ '^\d{5}$' or a.account_no is null then
    return false;
  end if;
  update owner_payout_accounts set is_current = false where owner_id = a.owner_id and is_current and id <> a.id;
  update owner_payout_accounts set is_current = true, verified_at = now(), verified_by = null,
         verification_method = 'owner entered, no manual check (REQ-1061)'
   where id = a.id;
  update owners set payout_method = 'bank_transfer' where id = a.owner_id;
  update tasks set status = 'done', completed_at = now()
   where related_id = a.id and task_type = 'verify_payout_account' and status in ('open', 'in_progress', 'waiting');
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (null, 'owner_bank_in_use', 'owners', a.owner_id::text, jsonb_build_object('account_id', a.id, 'req', 'REQ-1061', 'migration', '6627'));   -- never the bank values
  return true;
end $$;
revoke all on function app.owner_bank_use_now(uuid) from public, anon, authenticated;
grant execute on function app.owner_bank_use_now(uuid) to service_role;

-- backfill: the newest unverified bank account of each owner, entered after the account in use (if any)
do $$
declare
  r record;
  n integer := 0;
begin
  for r in select distinct on (a.owner_id) a.id from owner_payout_accounts a
            where a.method = 'bank_transfer' and a.verified_at is null
              and a.created_at > coalesce((select max(b.created_at) from owner_payout_accounts b where b.owner_id = a.owner_id and b.is_current), '-infinity')
            order by a.owner_id, a.created_at desc loop
    if app.owner_bank_use_now(r.id) then n := n + 1; end if;
  end loop;
  -- any other open owner To do left from older entries
  update tasks t set status = 'done', completed_at = now()
    from owner_payout_accounts a
   where t.related_id = a.id and t.task_type = 'verify_payout_account' and t.status in ('open', 'in_progress', 'waiting')
     and a.method = 'bank_transfer';
  raise notice '6627: % owner bank accounts in use', n;
end $$;
