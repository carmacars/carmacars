-- 6683 (REQ-1008, Dec 12): Airwallex pays only a verified Canadian bank account, and the proof for verifying one is the void
-- cheque the staff member uploads (0931). No staff member with a bank account had uploaded one, so nobody could be verified.
--   1. Every active staff member (not test) whose current pay details are a Canadian bank account, not verified yet, and who has
--      no void cheque on file gets their own To do: upload a void cheque (My pay for field staff, Profile for the office).
--   2. Once the cheque is in, that To do closes, and each line of the Admin's "Pay details to verify" To do (2897) says
--      whether the void cheque is in.
--   3. Finance and Admin see the pay details (and the cheque) of these people too, not only of field staff.
-- A daily job keeps it current. Nothing is verified by itself: an Admin compares the cheque and presses Verify.
set local check_function_bodies = off;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('pay_cheque_needed', 'finance', 'Upload a void cheque', 'normal', 'none', null,
   'Your pay goes to your bank account by direct deposit once a void cheque confirms the account. Upload a photo of one under Pay details.')
on conflict (task_type) do nothing;

-- the people whose bank account waits for a cheque or for the check
create or replace function app.pay_cheque_people() returns table (user_id uuid, account_id uuid, has_cheque boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select a.user_id, a.id, coalesce(x.cheque_path is not null, false)
    from staff_payout_accounts a
    join staff_profiles sp on sp.user_id = a.user_id
    left join staff_pay_identity x on x.user_id = a.user_id
   where a.is_current and a.method = 'bank_transfer' and a.verified_at is null
     and coalesce(a.institution_no, '') ~ '^\d{3}$' and coalesce(a.transit_no, '') ~ '^\d{5}$'
     and sp.is_active and not app.staff_is_test(a.user_id)
$$;
revoke all on function app.pay_cheque_people() from public, anon, authenticated;
grant execute on function app.pay_cheque_people() to service_role;

create or replace function app.pay_cheque_todos(p_user uuid default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r record;
  v_t uuid;
  n integer := 0;
  v_where text;
begin
  for r in select * from app.pay_cheque_people() q where p_user is null or q.user_id = p_user loop
    if not r.has_cheque then
      v_where := case when app.is_field_person(r.user_id) then 'My pay > Pay details' else 'Profile > Pay details' end;
      v_t := app.raise_task(p_type => 'pay_cheque_needed',
        p_title => format('Upload a void cheque (%s)', (select coalesce(u.full_name, u.email) from users u where u.id = r.user_id)),
        p_detail => v_where || ': a photo of a void cheque (or your bank''s direct deposit form) for the account you entered. Your pay goes to it by direct deposit once it is checked.',
        p_related_table => 'users', p_related_id => r.user_id, p_queue => 'finance', p_dedupe => 'pay_cheque_needed:' || r.user_id);
      if v_t is not null then update tasks set assigned_to = r.user_id where id = v_t and assigned_to is distinct from r.user_id; end if;
    else
      update tasks set status = 'done', completed_at = now(), completion_note = 'Void cheque uploaded'
       where dedupe_key = 'pay_cheque_needed:' || r.user_id and status in ('open', 'in_progress', 'waiting');
    end if;
    n := n + 1;
  end loop;
  -- verified, changed to another method or left: the reminder closes
  update tasks t set status = 'done', completed_at = now(), completion_note = 'No longer needed'
   where t.task_type = 'pay_cheque_needed' and t.status in ('open', 'in_progress', 'waiting') and (p_user is null or t.related_id = p_user)
     and not exists (select 1 from app.pay_cheque_people() q where q.user_id = t.related_id and not q.has_cheque);
  return n;
end $$;
revoke all on function app.pay_cheque_todos(uuid) from public, anon, authenticated;
grant execute on function app.pay_cheque_todos(uuid) to service_role;

-- a cheque uploaded, or new bank details entered: at once, not the next morning
create or replace function app.pay_cheque_after() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.pay_cheque_todos(new.user_id);
  return null;
end $$;
revoke all on function app.pay_cheque_after() from public, anon, authenticated;
grant execute on function app.pay_cheque_after() to service_role;
drop trigger if exists pay_cheque_after on staff_pay_identity;
create trigger pay_cheque_after after insert or update of cheque_path on staff_pay_identity for each row execute function app.pay_cheque_after();
drop trigger if exists pay_cheque_after on staff_payout_accounts;
create trigger pay_cheque_after after insert or update of is_current, verified_at on staff_payout_accounts for each row execute function app.pay_cheque_after();

-- the Admin's "Pay details to verify" To do (2897): each line says whether the void cheque is in to compare
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '6683: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.staff_admin_digests_refresh()'::regprocedure,
  $o$to_char(pa.created_at at time zone 'America/Toronto', 'Mon DD'),$o$,
  $n$to_char(pa.created_at at time zone 'America/Toronto', 'Mon DD') || case when pa.method <> 'bank_transfer' then '' when exists (select 1 from staff_pay_identity sx where sx.user_id = pa.user_id and sx.cheque_path is not null) then ', void cheque in: compare it' else ', no void cheque yet' end,$n$);
drop trigger if exists staff_pay_identity_digests on staff_pay_identity;
create trigger staff_pay_identity_digests after insert or update of cheque_path on staff_pay_identity for each statement execute function app.staff_admin_digests_touch();

-- Finance and Admin: field staff and everyone whose bank account waits for the cheque (0931 listed field staff only)
create or replace function app.pay_identity_list(p_by uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if not app.user_runs_finance(p_by) then raise exception 'Only Finance or an Admin sees the pay details' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'name', u.full_name, 'legal_name', x.legal_name, 'email', x.email, 'phone', x.phone,
           'sin', case when x.sin_last3 is not null then '***-***-' || x.sin_last3 end, 'cheque', x.cheque_path is not null, 'complete', x.completed_at is not null,
           'missing', to_jsonb(case when x.user_id is null then array['full legal name', 'email', 'phone', 'SIN', 'void cheque'] else app.pay_identity_missing(x) end))
           order by (x.completed_at is not null), u.full_name)
    from users u left join staff_pay_identity x on x.user_id = u.id
   where not u.is_test and (app.is_field_person(u.id) or exists (select 1 from app.pay_cheque_people() q where q.user_id = u.id))), '[]'::jsonb);
end $$;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not available here: the void cheque reminders are not scheduled';
    return;
  end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the void cheque reminders are not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-pay-cheques', '30 13 * * *', $q$select app.pay_cheque_todos()$q$);
end $$;

do $$
begin
  perform app.pay_cheque_todos();
exception when others then
  raise warning '6683: the void cheque reminders were not raised now (%): the daily job raises them', sqlerrm;
end $$;
