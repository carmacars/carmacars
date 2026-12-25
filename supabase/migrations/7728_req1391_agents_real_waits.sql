-- 7728 (REQ-1391, Dec 25 2026): two reasons the role agents handed work back or wrote needless emails, seen in their first runs after 7711.
--   1. A line the site writes for itself on a lead (an unfinished form, a discount game claim, a phone number box, an offer that expired,
--      a rental about to end, a visitor signal) counted as words of the customer: agents answered people who had asked nothing, one of them
--      7 times in 7 days. It is a system line of the conversation now: shown, never waiting. The lead and its own To do stay as they were.
--   2. The field agent gave jobs only to people with a planned shift, and shifts are paused: every job went back to a person. With nobody on
--      shift it is given the field people who may take a job (app.assign_field_job allows it on a day with no published shift).
-- No applied migration is edited: the functions are patched from their live definition.
-- SCHEMA_MARKER 7728.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7728: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.msg_items_raw(text, integer)'::regprocedure,
$o$  select 'f' || l.id::text, 'in', 'form', nullif(btrim(coalesce(l.message, '')), ''), 'Form: ' || l.kind, l.created_at, null, null::uuid, null, null::uuid, null::uuid, null::uuid, null
    from leads l where l.id = any (v_ids)$o$,
$n$  -- 7728: these sources carry the site's own line, not the person's words
  select 'f' || l.id::text, case when l.source in ('unfinished_form', 'discount_game', 'expired_offer', 'expiring_booking', 'visitor_signal') then 'sys' else 'in' end,
         'form', nullif(btrim(coalesce(l.message, '')), ''), 'Form: ' || l.kind, l.created_at, null, null::uuid, null, null::uuid, null::uuid, null::uuid, null
    from leads l where l.id = any (v_ids)$n$);

-- the staff's Messages list: a question before the site's line on a lead still shows as waiting
select pg_temp.patch_fn('app.msg_list_rows(uuid, text)'::regprocedure, $o$case when it.dir = 'in' and split_part(it.k, ':', 1) <> 'g' then it.first_in_after end$o$,
  $n$case when (it.dir = 'in' and split_part(it.k, ':', 1) <> 'g') or (it.dir = 'sys' and split_part(it.k, ':', 1) = 'l') then it.first_in_after end$n$);

create or replace function app.agent_shift_lines(p_now timestamptz) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select E'\nOn shift, Toronto time (assign_field_job takes the id): ' || coalesce(string_agg(x.line, '; ' order by x.starts_at), 'nobody today or in the next 2 days')
      || E'\nFor a job on a day with no shift, field people who may take it, the first one first: '
      || coalesce((select string_agg(f.line, '; ' order by f.rank) from (
             select format('%s (%s), %s open jobs', coalesce(nullif(btrim(u.full_name), ''), 'Field staff'), u.id, c.n) as line,
                    row_number() over (order by (u.id = app.field_default_person(p_now)) desc nulls last, c.n, u.full_name, u.id) as rank
               from users u
              cross join lateral (select count(*) as n from field_jobs j where j.assigned_to = u.id and j.status not in ('cancelled', 'done')
                                    and j.scheduled_at between p_now - interval '1 day' and p_now + interval '7 days') c
              where u.id in (select r.user_id from user_roles r where r.role = 'field') and app.is_field_person(u.id) and not app.academy_locked(u.id)
              order by rank limit 6) f), 'nobody: hand back')
    from (select s.starts_at, format('%s (%s) %s to %s', coalesce(nullif(btrim(u.full_name), ''), 'Field staff'), u.id,
                   to_char(s.starts_at at time zone 'America/Toronto', 'Dy Mon FMDD FMHH12:MI a.m.'), to_char(s.ends_at at time zone 'America/Toronto', 'FMHH12:MI a.m.')) as line
            from field_shift_plans s join users u on u.id = s.staff_id and u.status = 'active'
           where s.cancelled_at is null and s.ends_at > p_now and s.starts_at < p_now + interval '3 days'
           order by s.starts_at limit 12) x
$$;
