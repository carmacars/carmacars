-- 6701 (REQ-1087 follow-up, Abbas Dec 12 15:57): "[person 7] is waiting for an answer" fired after Abbas called him. 6674 is applied and
-- is not edited: this migration carries the rest.
-- SCHEMA_MARKER 6701. No applied migration is edited.
set local check_function_bodies = off;

-- Abbas Dec 12 15:57: "[person 7] is waiting for an answer" fired after he had called him and talked. The waiting list
-- (app.unanswered_rows, 6141) cleared only on a later OUTBOUND record; a call that connected (an answered call from the
-- customer, any later call that was not missed) did not clear it. Now any later outbound text or call, or any later call
-- that connected, answers the conversation.
create or replace function app.unanswered_rows(p_now timestamptz default now()) returns table (thread_id uuid, waiting_since timestamptz, kind text, preview text)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select t.id, x.at, x.kind, x.preview
    from phone_threads t
    join lateral (select a.started_at at, case when a.kind = 'call' then 'missed_call' else 'text' end kind,
                         case when a.kind = 'call' then coalesce('Voicemail: ' || left(a.voicemail_text, 140), 'Missed call') else left(a.body, 160) end preview
                    from phone_activity a
                   where a.thread_id = t.id and a.direction = 'in' and (a.kind = 'text' or (a.missed and not a.missed_handled))
                   order by a.started_at desc limit 1) x on true
   where t.last_at > p_now - interval '14 days' and t.match_kind <> 'staff' and t.opted_out_at is null and not t.automated
     and x.at > coalesce(t.answered_mark_at, '-infinity'::timestamptz)
     and not exists (select 1 from phone_activity o where o.thread_id = t.id and o.started_at >= x.at
                       and (o.direction = 'out' or (o.kind = 'call' and not coalesce(o.missed, false))))
$$;

-- a lead's alert shows the number masked, like every other alert ("(647) •••-••56"), never the full number
create or replace function app.lead_alert_who(l leads) returns text
language sql stable set search_path = public, app, pg_temp as $$
  select coalesce(nullif(btrim(coalesce(l.name, '')), ''), 'Someone')
         || coalesce(': ' || nullif(concat_ws(', ', nullif(coalesce(app.phone_mask_display(app.phone_e164(l.phone)), l.phone), ''), nullif(l.email, '')), ''), '')
$$;
