-- 5676: fixes found by the fresh-eyes review of 5670 to 5675 (Dec 4). No applied migration is edited.
--   1. staff_access_facts keeps the birthday key (4600 patched it in; 5670 rebuilt the function without it).
--   2. my_sourced_partners: the earned total leaves out void and reversed clawbacks, as its rows do.
--   3. job_team_chat_followups: one failing person no longer stops the job; the deadline re-checks who is eligible
--      (not a test account, no pending resignation, not an Admin, still missing from the chat).
--   4. staff_access_end frees shifts from the end day when that day is in the future.
--   5. field_shift_book refuses a draft slot (published_at is null); Publish publishes the slots first.
--   6. Publish keeps a staged person on the plan when their booking fails (so the Admin sees who is still to place).
--   7. A townhall is not recorded as under the minimum when fewer staff exist than the minimum.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5676: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1
select pg_temp.patch_fn('app.staff_access_facts(uuid, jsonb)'::regprocedure,
  $o$'preferred_name', nullif(btrim(u.greeting_name), ''),$o$,
  $n$'preferred_name', nullif(btrim(u.greeting_name), ''), 'birthday', case when sp.birthday_month is not null then lpad(sp.birthday_month::text, 2, '0') || '-' || lpad(sp.birthday_day::text, 2, '0') end,$n$);

-- 2
select pg_temp.patch_fn('app.my_sourced_partners(uuid, jsonb)'::regprocedure,
  $o$or c.kind = 'clawback')),$o$, $n$or (c.kind = 'clawback' and c.status not in ('void', 'reversed')))),$n$);

-- 3
create or replace function app.job_team_chat_followups(p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  r record;
  n_ask integer := 0;
  n_join integer := 0;
  n_end integer := 0;
begin
  for r in select f.user_id from staff_team_chat_followups f where f.closed_at is null loop
    begin
      if not exists (select 1 from staff_profiles sp where sp.user_id = r.user_id and sp.is_active) then
        update staff_team_chat_followups set closed_at = p_now, outcome = 'left_staff' where user_id = r.user_id;
      elsif not app.team_chat_missing(r.user_id) then
        update staff_team_chat_followups set closed_at = p_now, outcome = 'joined' where user_id = r.user_id;
        n_join := n_join + 1;
      end if;
    exception when others then raise warning 'team chat follow-up close failed for %: %', r.user_id, sqlerrm;
    end;
  end loop;
  for r in select sp.user_id from staff_profiles sp join users u on u.id = sp.user_id and u.status = 'active'
            where sp.is_active and not app.staff_is_test(sp.user_id) and not app.user_is_admin(sp.user_id)
              and not exists (select 1 from staff_team_chat_followups f where f.user_id = sp.user_id)
              and not exists (select 1 from staff_resignations x where x.user_id = sp.user_id and x.status = 'pending') loop
    begin
      continue when not app.team_chat_missing(r.user_id);
      insert into staff_team_chat_followups (user_id, asked_at, deadline) values (r.user_id, p_now, p_now + make_interval(days => s.team_chat_followup_days));
      perform app.staff_alert('team_chat_followup', 'user', r.user_id, 'ask', 'Join the CarmaCars Team WhatsApp group',
        format('You are not in the Team group. Join it within %s days (open Welcome in your portal for the link), or your staff access ends.', s.team_chat_followup_days),
        jsonb_build_object('assigned_to', r.user_id, 'path_staff', '/staff', 'path_admin', '/admin/settings/staff'));
      n_ask := n_ask + 1;
    exception when others then raise warning 'team chat follow-up ask failed for %: %', r.user_id, sqlerrm;
    end;
  end loop;
  for r in select f.user_id from staff_team_chat_followups f where f.closed_at is null and f.deadline <= p_now loop
    begin
      if app.staff_is_test(r.user_id) or app.user_is_admin(r.user_id) or exists (select 1 from staff_resignations x where x.user_id = r.user_id and x.status = 'pending')
         or not app.team_chat_missing(r.user_id) then
        update staff_team_chat_followups set closed_at = p_now, outcome = case when app.team_chat_missing(r.user_id) then 'left_staff' else 'joined' end where user_id = r.user_id;
        continue;
      end if;
      perform app.staff_access_end(r.user_id);
      update staff_profiles set end_reason = 'Did not join the Team WhatsApp group by the deadline' where user_id = r.user_id;
      update staff_team_chat_followups set closed_at = p_now, outcome = 'access_ended' where user_id = r.user_id;
      perform app.staff_alert('team_chat_access_ended', 'user', r.user_id, 'ended', format('%s: access ended, not in the Team chat', app.staff_display_name(r.user_id)),
        'They had one follow-up and a deadline. Restore them on Settings > Staff if this was a mistake.', jsonb_build_object('path_admin', '/admin/settings/staff'));
      n_end := n_end + 1;
    exception when others then raise warning 'team chat follow-up deadline failed for %: %', r.user_id, sqlerrm;
    end;
  end loop;
  return format('%s asked, %s joined, %s access ended', n_ask, n_join, n_end);
end $$;

-- 4: shifts from the end day when it is still ahead
select pg_temp.patch_fn('app.staff_access_end(uuid, date)'::regprocedure,
  $o$scheduled_at >= now();$o$,
  $n$scheduled_at >= case when p_on > app.today() then ((p_on + 1)::timestamp at time zone 'America/Toronto') else now() end;$n$);
select pg_temp.patch_fn('app.staff_access_end(uuid, date)'::regprocedure,
  $o$where staff_id = p_user and cancelled_at is null and starts_at >= now() returning starts_at)$o$,
  $n$where staff_id = p_user and cancelled_at is null and starts_at >= case when p_on > app.today() then ((p_on + 1)::timestamp at time zone 'America/Toronto') else now() end returning starts_at)$n$);

-- 5: no booking on a draft slot
select pg_temp.patch_fn('app.field_shift_book(uuid, uuid, uuid)'::regprocedure,
  $o$return app.field_shift_book_pre5672(p_staff, p_slot, p_by);$o$,
  $n$if exists (select 1 from field_shift_slots s where s.id = p_slot and s.published_at is null) then
    raise exception 'That shift is not published yet' using errcode = '23514';
  end if;
  return app.field_shift_book_pre5672(p_staff, p_slot, p_by);$n$);

-- 6: a failed booking keeps the staged person
select pg_temp.patch_fn('app.shift_plan_publish(uuid, jsonb)'::regprocedure,
  E'      n_booked := n_booked + 1;\n    exception', E'      n_booked := n_booked + 1;\n      delete from field_shift_plan_drafts where id = r.id;\n    exception');
select pg_temp.patch_fn('app.shift_plan_publish(uuid, jsonb)'::regprocedure,
  E'    end;\n    delete from field_shift_plan_drafts where id = r.id;\n  end loop;', E'    end;\n  end loop;');

-- 7: fewer staff than the minimum: the rule does not apply
select pg_temp.patch_fn('app.job_townhall(timestamptz)'::regprocedure,
  'if v_n > 0 and v_n < s.townhall_min_attendees then',
  'if v_n > 0 and v_n < s.townhall_min_attendees and (select count(*) from staff_profiles x where x.is_active and not app.staff_is_test(x.user_id)) >= s.townhall_min_attendees then');
