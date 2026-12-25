-- 6684 (REQ-1114, Abbas Dec 12 19:02 UTC): "[person 12] needs access so he can get paid out. Make resigned staff with money owed
-- a restricted portal so they can get paid" and "His access needs to be restricted tho".
-- A staff member whose access has ended (resigned or ended by an Admin) and who is still owed money can sign in to one
-- page, My pay (/staff/my-pay): their pay details, their pay statements and where each payment is. Nothing else opens:
-- they hold no staff role (my_roles keeps va and field empty), and the door gives them two calls only. The access ends by
-- itself once nothing is owed (the check below is live, there is nothing to switch off).

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. still owed money
-- Owed: a pay line not paid yet, a commission earned and not paid, a reimbursement or own-money spend not paid back, or
-- the last day falls after the last pay run that is approved or paid (the final pay is not worked out yet).
create function app.staff_payee_owed(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from field_pay_lines l join field_pay_runs r on r.id = l.run_id
                  where l.staff_id = p_user and l.status = 'pending' and l.gross_cents > 0 and r.status <> 'void')
      or exists (select 1 from staff_commissions c where c.staff_id = p_user and c.status in ('accruing', 'pending_approval', 'approved') and c.amount_cents > 0)
      or exists (select 1 from staff_reimbursements m where m.staff_id = p_user and m.status in ('pending', 'owed') and m.amount_cents > 0)
      or exists (select 1 from field_spends f where f.staff_id = p_user and f.paid_with = 'own' and f.status in ('submitted', 'approved'))
      or exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.ended_on is not null
                   and sp.ended_on > coalesce((select max(r.period_end) from field_pay_runs r where r.status in ('approved', 'paid')), date '-infinity'))
$$;

-- the restricted portal: an ended staff member (not an Admin, not active staff, not a test account) still owed money
create function app.staff_payee_only(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_user is not null and not app.user_is_admin(p_user) and not app.staff_is_test(p_user)
     and exists (select 1 from staff_profiles sp join users u on u.id = sp.user_id
                  where sp.user_id = p_user and (not sp.is_active or u.status = 'suspended') and u.status <> 'closed')
     and exists (select 1 from user_roles r where r.user_id = p_user and r.role in ('va', 'field'))
     and app.staff_payee_owed(p_user)
$$;

-- ================================================================ 2. what My pay shows
create function app.staff_payee_summary(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'name', (select coalesce(u.full_name, u.email) from users u where u.id = p_user),
    'pay_details', app.staff_payout_read(p_user),
    'statements', coalesce((select jsonb_agg(jsonb_build_object(
        'period', app.fp_period_label(r.period_start), 'statement_number', l.statement_number, 'currency', l.currency,
        'amount', app.pay_money(l.gross_cents, l.currency),
        'state', case when l.status = 'paid' then 'paid'
                      when exists (select 1 from payout_sources s join payouts q on q.id = s.payout_id
                                    where s.source = 'field_pay_line' and s.source_id = l.id and s.released_at is null
                                      and q.status in ('approved', 'sent') and q.call_approved_at is not null) then 'sending'
                      when r.status = 'approved' then 'waiting_bank'
                      else 'working_out' end,
        'paid_on', l.paid_on) order by r.period_start desc, l.currency)
      from field_pay_lines l join field_pay_runs r on r.id = l.run_id
     where l.staff_id = p_user and r.status <> 'void' and l.gross_cents > 0), '[]'::jsonb),
    'owed', app.staff_payee_owed(p_user))
$$;

-- ================================================================ 3. the door: two calls, only for this person
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre6684;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (p_call = 'ops_read' and p_name = 'payee_summary') or (p_call = 'ops_do' and p_name = 'payee_pay_details_save') then
    perform app.door_begin(p_user, p_aal);
    if not app.staff_payee_only(p_user) then raise exception 'Nothing is owed to you here' using errcode = '42501'; end if;
    if p_name = 'payee_summary' then return app.staff_payee_summary(p_user); end if;
    perform app.staff_payout_submit(p_user, coalesce(p, '{}'::jsonb) - '_va');
    return app.staff_payee_summary(p_user);
  end if;
  return app.door_pre6684(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre6684(uuid, text, text, text, jsonb)'::regprocedure);
revoke all on function app.door_pre6684(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function app.door_pre6684(uuid, text, text, text, jsonb) to service_role;

-- ================================================================ 4. the roles: payee_only, for the sign-in landing
alter function app.my_roles(uuid) rename to my_roles_pre6684;
create function app.my_roles(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.my_roles_pre6684(p_user) || jsonb_build_object('payee_only', coalesce(app.staff_payee_only(p_user), false))
$$;
select pg_temp.copy_grants('app.my_roles(uuid)'::regprocedure, 'app.my_roles_pre6684(uuid)'::regprocedure);
revoke all on function app.my_roles_pre6684(uuid) from public, anon, authenticated;
grant execute on function app.my_roles_pre6684(uuid) to service_role;

do $$
declare f text;
begin
  foreach f in array array['app.staff_payee_owed(uuid)', 'app.staff_payee_only(uuid)', 'app.staff_payee_summary(uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
