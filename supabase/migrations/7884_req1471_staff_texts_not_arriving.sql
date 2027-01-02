-- 7884 (REQ-1471, Dec 26 2026): ten texts in a row to a field person went to a number they no longer use, and nobody was
-- told. Three texts in a row that the phone company did not deliver to a staff member's number now raise one Admin To do.
-- It closes by itself once a text arrives there or the number changes. When no text arrives anywhere, the number is not at
-- fault: nothing is raised. One text is enough when the phone company says that the number does not exist or is a landline: the
-- site then sends no more texts there (server_phone_event), so there never is a third.
set local check_function_bodies = off;

insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('staff_phone_dead', 'admin', 'A staff member''s phone number needs fixing', 'high', 'none', null,
   'REQ-1471: texts to their number are not delivered.', 'person', 'Closes by itself when a text arrives or the number changes', 'Staff accounts and their numbers are handled by an Admin.');

create function app.staff_phone_check(p_user uuid) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  u users;
  v_lost integer;
  v_seen integer;
  v_since timestamptz;
  v_dead boolean;
begin
  select * into u from users where id = p_user and status = 'active' and app.phone_e164(phone) is not null
     and exists (select 1 from user_roles r where r.user_id = users.id and r.role::text in ('admin', 'va', 'field'));
  if u.id is null then return null; end if;
  -- the last three texts whose fate is known
  select count(*), count(*) filter (where x.status in ('undelivered', 'failed')), min(x.started_at) into v_seen, v_lost, v_since
    from (select a.status, a.started_at from phone_activity a join phone_threads t on t.id = a.thread_id
           where t.number = app.phone_e164(u.phone) and a.kind = 'text' and a.direction = 'out' and a.status in ('delivered', 'undelivered', 'failed')
           order by a.started_at desc, a.id desc limit 3) x;
  select coalesce((select x.status <> 'delivered' and coalesce(x.error_code, '') in ('30004', '30005', '30006')
                     from phone_activity x join phone_threads t on t.id = x.thread_id
                    where t.number = app.phone_e164(u.phone) and x.kind = 'text' and x.direction = 'out' and x.status in ('delivered', 'undelivered', 'failed')
                    order by x.started_at desc, x.id desc limit 1), false) into v_dead;
  if not v_dead and (v_seen < 3 or v_lost < 3
     or not exists (select 1 from phone_activity a where a.kind = 'text' and a.direction = 'out' and a.status = 'delivered' and a.started_at >= v_since)) then return null; end if;
  return app.raise_task('staff_phone_dead', format('%s''s phone number needs fixing', coalesce(nullif(btrim(u.full_name), ''), 'A staff member')),
    format('Texts to the number ending %s are not delivered, so they get no reminders by text. Ask them (call or WhatsApp) to open their Profile, Sign-in, and press Change my phone number.', right(app.phone_e164(u.phone), 4)),
    p_related_table => 'users', p_related_id => u.id, p_dedupe => 'staff_phone_dead:' || u.id);
end $$;
revoke all on function app.staff_phone_check(uuid) from public, anon, authenticated;
grant execute on function app.staff_phone_check(uuid) to service_role;
comment on function app.staff_phone_check(uuid) is 'REQ-1471 (7884): raises one Admin To do when the last three texts to a staff member were not delivered.';

create function app.staff_phone_fate() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record;
begin
  if tg_table_name = 'users' then
    update tasks set status = 'done', completed_at = now(), completion_note = 'The number was changed'
     where dedupe_key = 'staff_phone_dead:' || new.id and status in ('open', 'in_progress', 'waiting');
    return null;
  end if;
  for r in select u.id from (select distinct ur.user_id from user_roles ur where ur.role::text in ('admin', 'va', 'field')) s
             join users u on u.id = s.user_id and u.phone is not null join phone_threads t on t.id = new.thread_id and t.number = app.phone_e164(u.phone) loop
    if new.status = 'delivered' then
      update tasks set status = 'done', completed_at = now(), completion_note = 'A text arrived at the number'
       where dedupe_key = 'staff_phone_dead:' || r.id and status in ('open', 'in_progress', 'waiting');
    else
      perform app.staff_phone_check(r.id);
    end if;
  end loop;
  return null;
exception when others then
  -- a text's status is always recorded, whatever happens here
  raise warning 'staff phone check: %', sqlerrm;
  return null;
end $$;
revoke all on function app.staff_phone_fate() from public, anon, authenticated;
grant execute on function app.staff_phone_fate() to service_role;

create trigger staff_phone_fate after insert or update of status on phone_activity for each row
  when (new.kind = 'text' and new.direction = 'out' and new.status in ('delivered', 'undelivered', 'failed')) execute function app.staff_phone_fate();
create trigger staff_phone_fate after update of phone on users for each row
  when (app.phone_e164(new.phone) is distinct from app.phone_e164(old.phone)) execute function app.staff_phone_fate();

-- the numbers that stopped before today: a To do each, no message to anyone
do $$ begin
  perform app.staff_phone_check(u.id) from users u where u.phone is not null;
end $$;

-- REQ-1459 follow-up: the pauses between texts (an hour, two a day without an answer, one money reminder a day) are for renters
-- and leads. A work text to a field person was refused by them. Whose number it is comes from the staff record alone: the phone
-- of an active staff account, or the number of that same account's own renter record. A number that
-- anybody else has too (a renter, a driver, another account, a lead) is a customer's.
create function app.staff_number(p_number text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  with n as (select app.phone_e164(p_number) as v),
  s as (select u.id, u.phone from users u
         where u.status = 'active'
           and (exists (select 1 from user_roles r where r.user_id = u.id and r.role::text = 'admin')
             or (exists (select 1 from user_roles r where r.user_id = u.id and r.role::text in ('va', 'field'))
                 and exists (select 1 from staff_profiles p where p.user_id = u.id and p.is_active and (p.ended_on is null or p.ended_on >= app.today())))))
  select n.v is not null
     and (exists (select 1 from s where app.phone_e164(s.phone) = n.v)
       or exists (select 1 from renters r join s on s.id = r.user_id where app.phone_e164(r.mobile) = n.v))
     and not exists (select 1 from renters r where app.phone_e164(r.mobile) = n.v and not exists (select 1 from s where s.id = r.user_id))
     and not exists (select 1 from users u where app.phone_e164(u.phone) = n.v and not exists (select 1 from s where s.id = u.id))
     and not exists (select 1 from drivers d join renters r on r.id = d.renter_id where app.phone_e164(d.mobile) = n.v
                       and not exists (select 1 from s where s.id = d.user_id or (d.is_account_holder and s.id = r.user_id)))
     and not exists (select 1 from leads l where app.phone_e164(l.phone) = n.v
                       and not exists (select 1 from s join users u on u.id = s.id where lower(u.email) = lower(btrim(l.email))))
    from n
$$;
revoke all on function app.staff_number(text) from public, anon, authenticated;
grant execute on function app.staff_number(text) to service_role;
comment on function app.staff_number(text) is 'REQ-1459 (7884): the number of an active staff member and of no customer: the pauses between texts to customers do not apply.';

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7884: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;
-- only a text to a number: a conversation or a booking is a customer's
select pg_temp.patch_fn('public.server_message_facts(jsonb)'::regprocedure, $q$'emails', coalesce($q$, $q$'staff', coalesce(p_args ->> 'convo', p_args ->> 'booking', p_args ->> 'booking_number') is null and app.staff_number(v_to),
    'emails', coalesce($q$);
do $$
declare f regprocedure;
begin
  -- later releases put layers around it: the one with this rule is found by its text
  select p.oid::regprocedure into strict f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and p.proname like 'api_text_send%' and p.prosrc like '%An agent already texted this number in the last 24 hours%';
  perform pg_temp.patch_fn(f, 'if v_number is not null and exists (', 'if v_number is not null and not app.staff_number(v_number) and exists (');
end $$;
