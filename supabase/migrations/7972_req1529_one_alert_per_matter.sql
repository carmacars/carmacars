-- REQ-1529: one alert for one matter, in plain words. Abbas: "There's also just a lot of repetitive alerts that are just kind of weird."
-- Cause: the repeat guard (REQ-1469) covers renters and owners only, so every sweep chose its own repeat for staff: a job nobody
-- acknowledged rang every 30 minutes, a pickup with no signature or ID every 10, and one waiting customer rang twice under two rules.
-- Now every rule says how often it may repeat (staff_alert_rules.repeats, a test fails for a new rule that does not), rules about the
-- same matter share one repeat, and every title and text passes one clean-up (app.alert_plain).
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7972: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- ---------------------------------------------------------------- plain words
create or replace function app.job_word(p_kind text) returns text language sql immutable set search_path = pg_catalog as $$
  select case p_kind when 'handover' then 'Pickup' when 'delivery' then 'Delivery' when 'return_check_in' then 'Return' when 'pickup_from_renter' then 'Car collection'
    when 'detail' then 'Cleaning' when 'photo_shoot' then 'Photo shoot' when 'registry_run' then 'ServiceOntario trip' when 'recovery' then 'Recovery'
    when 'tracker_install' then 'Tracker install' when 'tracker_removal' then 'Tracker removal'
    else coalesce(upper(left(replace(p_kind, '_', ' '), 1)) || substr(replace(p_kind, '_', ' '), 2), 'Job') end $$;

-- what a template cannot get right by itself: two full stops, "1 pickups", a phone number as digits, a first letter in lower case
create or replace function app.alert_plain(p_text text) returns text language plpgsql immutable set search_path = pg_catalog as $$
declare v text := btrim(p_text);
begin
  if coalesce(v, '') = '' then return p_text; end if;
  v := regexp_replace(v, '([?!])\.(\s|$)', '\1\2', 'g');
  v := regexp_replace(v, '([^.])\.\.(\s|$)', '\1.\2', 'g');
  v := regexp_replace(v, '(^|[^0-9.,$:-])1 (pickup|return|car|request|booking|job|task|chat|lead|offer|payment|day|hour|minute|alert|photo|message|call|deal|visitor)s\M', '\11 \2', 'g');
  v := regexp_replace(v, '(^|[^0-9+])\+?1([2-9][0-9]{2})([2-9][0-9]{2})([0-9]{4})(?![0-9])', '\1\2-\3-\4', 'g');
  if v ~ '^[a-z]+( |$)' then v := upper(left(v, 1)) || substr(v, 2); end if;
  return v;
end $$;
revoke all on function app.job_word(text) from public, anon, authenticated;
revoke all on function app.alert_plain(text) from public, anon, authenticated;
grant execute on function app.job_word(text), app.alert_plain(text) to service_role;

-- ---------------------------------------------------------------- how often a rule may repeat about the same thing
alter table staff_alert_rules add column if not exists repeats text;
alter table staff_alert_rules add column if not exists matter text;
comment on column staff_alert_rules.repeats is 'each: every one is news (its own key stops a double). hours:N: about the same thing at most once in N hours, whichever rule of the same matter raised it.';
comment on column staff_alert_rules.matter is 'Rules with the same matter are one story for the reader; empty is the rule itself.';
update staff_alert_rules set repeats = 'hours:2', matter = 'waiting' where rule in ('staff_unanswered', 'lead_unanswered');
update staff_alert_rules set repeats = 'hours:12' where rule in ('field_job_not_covered', 'job_late');
update staff_alert_rules set repeats = 'hours:20' where rule in ('texts_not_sending', 'staff_hot_visitor', 'visitor_signal', 'fee_evidence_needed', 'partner_car_check');
update staff_alert_rules set repeats = 'each' where repeats is null;
alter table staff_alert_rules add constraint staff_alert_rules_repeats_check check (repeats ~ '^(each|hours:[0-9]+)$');

-- somebody of ours wrote to them (or spoke) after the alert: what they write next is new
create or replace function app.subject_answered(p_subject text, p_since timestamptz) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v uuid;
begin
  if p_subject !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return false; end if;
  v := p_subject::uuid;
  return exists (select 1 from phone_threads t join phone_activity a on a.thread_id = t.id
                  where (t.id = v or t.renter_id = v or t.owner_id = v or t.lead_id = v) and a.started_at > p_since and (a.direction = 'out' or (a.kind = 'call' and not coalesce(a.missed, false))))
      or exists (select 1 from chat_messages m where m.conversation_id = v and m.sender in ('ai', 'staff') and m.at > p_since and not coalesce((m.meta ->> 'waiting')::boolean, false))
      or exists (select 1 from messages m where m.renter_id = v and m.direction = 'outbound' and m.occurred_at > p_since)
      or exists (select 1 from notification_outbox n where n.created_at > p_since and lower(n.to_address) = (select lower(l.email) from leads l where l.id = v));
end $$;
revoke all on function app.subject_answered(text, timestamptz) from public, anon, authenticated;
grant execute on function app.subject_answered(text, timestamptz) to service_role;

create or replace function app.alert_told(p_rule text, p_id uuid, p_extra jsonb) returns boolean
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare r staff_alert_rules; v_subject text := coalesce(nullif(p_extra ->> 'subject', ''), p_id::text);
begin
  if v_subject is null then return false; end if;
  select * into r from staff_alert_rules where rule = p_rule;
  if r.rule is null or coalesce(r.repeats, 'each') = 'each' then return false; end if;
  return exists (select 1 from app_events e where e.created_at > now() - make_interval(hours => split_part(r.repeats, ':', 2)::integer)
    and e.code like 'staff_alert_%' and coalesce(nullif(e.payload ->> 'subject', ''), e.entity_id::text) = v_subject
    and coalesce(e.payload ->> 'assigned_to', '') = coalesce(p_extra ->> 'assigned_to', '')   -- given to somebody else: they have not been told
    and e.payload ->> 'rule' in (select x.rule from staff_alert_rules x where coalesce(x.matter, x.rule) = coalesce(r.matter, r.rule))
    and not (r.matter = 'waiting' and app.subject_answered(v_subject, e.created_at)));
end $$;
revoke all on function app.alert_told(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function app.alert_told(text, uuid, jsonb) to service_role;

select pg_temp.patch_fn('app.staff_alert(text,text,uuid,text,text,text,jsonb)'::regprocedure,
  'declare v bigint := app.staff_alert_pre6780(p_rule, p_entity, p_id, p_disc, p_title, p_body, p_extra);
begin',
  'declare v bigint;
begin
  if app.alert_told(p_rule, p_id, p_extra) then return null; end if;   -- 7972: one alert for one matter
  p_title := app.alert_plain(p_title); p_body := app.alert_plain(p_body);
  v := app.staff_alert_pre6780(p_rule, p_entity, p_id, p_disc, p_title, p_body, p_extra);');

-- ---------------------------------------------------------------- field jobs: once before, once when it is late
select pg_temp.patch_fn('app.job_cover_sweep(timestamptz)'::regprocedure, '(floor(extract(epoch from p_now) / 1800))::bigint::text', $q$'cover:' || extract(epoch from r.scheduled_at)::bigint || ':' || coalesce(r.assigned_to::text, 'nobody')$q$);
select pg_temp.patch_fn('app.job_cover_sweep(timestamptz)'::regprocedure,
  $q$left(format('%s: %s at %s, %s', r.booking_number, replace(r.kind, '_', ' '), to_char(r.scheduled_at at time zone 'America/Toronto', 'HH24:MI'),
                  case when r.assigned_to is null then 'nobody is assigned' else 'not acknowledged' end), 200)$q$,
  $q$left(format('%s at %s: %s (%s)', app.job_word(r.kind), app.fmt_time(r.scheduled_at),
                  case when r.assigned_to is null then 'nobody is on it' else 'not confirmed yet' end, r.booking_number), 200)$q$);
select pg_temp.patch_fn('app.job_cover_sweep(timestamptz)'::regprocedure,
  $q$'Acknowledge the job in the field app, or give it to someone who can go. This repeats every 30 minutes.'$q$,
  $q$case when r.assigned_to is null then 'Give it to someone who can go.' else 'Open the job and press Acknowledge, or give it to someone who can go.' end$q$);
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure, $q$'Job running late: ' || replace(r.kind, '_', ' ') || coalesce(', ' || app.vehicle_name(r.vehicle_id), '')$q$,
  $q$app.job_word(r.kind) || ' is running late' || coalesce(': ' || app.vehicle_name(r.vehicle_id), '')$q$);
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure,
  $q$format('%s job at %s: %s', initcap(replace(r.kind, '_', ' ')), to_char(r.scheduled_at at time zone 'America/Toronto', 'HH24:MI'),
                          case when r.assigned_to is null then 'nobody is assigned' else 'not acknowledged' end)$q$,
  $q$format('%s at %s: %s', app.job_word(r.kind), app.fmt_time(r.scheduled_at),
                          case when r.assigned_to is null then 'nobody is on it' else 'not confirmed yet' end)$q$);
select pg_temp.patch_fn('app.job_ops_watch(timestamptz)'::regprocedure, $q$format('Return was due %s (Toronto).', to_char(r.return_at at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'))$q$,
  $q$format('Return was due %s.', app.fmt_at(r.return_at))$q$);

-- a job moved to another time is another matter
select pg_temp.patch_fn('app.job_cover_sweep(timestamptz)'::regprocedure, $q$jsonb_build_object('booking_id', r.booking_id,$q$, $q$jsonb_build_object('subject', r.id || ':' || extract(epoch from r.scheduled_at)::bigint, 'booking_id', r.booking_id,$q$);

-- ---------------------------------------------------------------- "Not opened": only for a new lead or request (REQ-166). An Admin who already had the same urgent alert does not get it again as "Not opened".
select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $q$        and app.staff_alert('escalation', 'notification', coalesce(v_grp, r.id), 'esc', 'Not opened: ' || r.title,$q$,
  $q$        and not (r.code = 'staff_hot_visitor' or (r.code = 'staff_alert_urgent' and coalesce(r.payload ->> 'rule', '') <> 'booking_requested'   -- 7972
                     and exists (select 1 from staff_alert_rules w where w.rule = r.payload ->> 'rule' and 'admin' = any (w.who))))
        and app.staff_alert('escalation', 'notification', coalesce(v_grp, r.id), 'esc', 'Not opened: ' || r.title,$q$);

select pg_temp.patch_fn('app.job_staff_alerts(timestamptz)'::regprocedure,
  $q$         and not app.user_is_admin(n.user_id) and not app.staff_is_test(n.user_id)
         and not exists (select 1 from app_events x where x.payload ->> 'rule' = 'escalation'$q$,
  $q$         and not app.user_is_admin(n.user_id) and not app.staff_is_test(n.user_id)
         and not (n.code = 'staff_hot_visitor' or (n.code = 'staff_alert_urgent' and exists (select 1 from app_events e7 join staff_alert_rules w on w.rule = e7.payload ->> 'rule'   -- 7972
                    where e7.id = n.event_id and w.rule <> 'booking_requested' and 'admin' = any (w.who))))
         and not exists (select 1 from app_events x where x.payload ->> 'rule' = 'escalation'$q$);

-- ---------------------------------------------------------------- a pickup that is near and not ready (no signature, ID not decided): two hours before, at the time, and once half an hour later
create or replace function app.pickup_alert_step(p_pickup timestamptz, p_now timestamptz) returns text language sql immutable set search_path = pg_catalog as $$
  select case when p_now < p_pickup then 'before' when p_now < p_pickup + interval '30 minutes' then 'at' else 'late' end $$;
revoke all on function app.pickup_alert_step(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function app.pickup_alert_step(timestamptz, timestamptz) to service_role;
select pg_temp.patch_fn('app.id_pickup_sweep(timestamptz)'::regprocedure, $q$'id:' || (floor(extract(epoch from p_now) / 600))::bigint$q$,
  $q$'id:' || extract(epoch from r.pickup_at)::bigint || ':' || app.pickup_alert_step(r.pickup_at, p_now)
        || ':' || coalesce((select j.assigned_to::text from field_jobs j where j.booking_id = r.id and j.kind in ('handover', 'delivery') and j.status not in ('cancelled', 'done') order by j.scheduled_at limit 1), 'nobody')$q$);
select pg_temp.patch_fn('app.pickup_wait_alert(uuid,text,timestamptz)'::regprocedure, $q$  v_title := left(format('%s: the renter %s'$q$,
  $q$  -- 7972: a renter at the place still rings every 10 minutes; a missing signature rings once a step, and again for a person new on the job
  if p_reason = 'unsigned' then v_bucket := 'unsigned:' || extract(epoch from b.pickup_at)::bigint || ':' || app.pickup_alert_step(b.pickup_at, p_now) || ':' || coalesce(v_job.assigned_to::text, 'nobody'); end if;
  v_title := left(format('%s: the renter %s'$q$);

-- ---------------------------------------------------------------- a customer waits for an answer: one alert, with their name
select pg_temp.patch_fn('app.job_lead_reply_watch(timestamptz)'::regprocedure,
  $q$'Nobody answered a ' || case r.channel when 'text' then 'text' when 'email' then 'customer email' else 'live chat' end,
         left(format('%s wrote: %s. No reply after 10 minutes, not even the automatic one.', r.contact, r.body), 240),
         jsonb_build_object($q$,
  $q$left(coalesce((select nullif(btrim(t.name), '') from phone_threads t where t.id = r.entity_id and r.channel = 'text'),
                       (select nullif(btrim(c.name), '') from chat_conversations c where c.id = r.entity_id and r.channel = 'chat'), r.contact) || ' is waiting for an answer', 140),
         left(format('%s, %s minutes ago: %s', case r.channel when 'text' then 'Text' when 'email' then 'Email' else 'Live chat' end, floor(extract(epoch from p_now - r.received_at) / 60), r.body), 240),
         jsonb_build_object('subject', case when r.channel = 'email' then (select l.id::text from leads l where lower(l.email) = r.contact order by l.created_at desc limit 1) end,
                            $q$);
select pg_temp.patch_fn('app.job_unanswered_elsewhere(timestamptz)'::regprocedure, $q$case when r.convo ~$q$, $q$jsonb_build_object('subject', split_part(r.convo, ':', 2)) || case when r.convo ~$q$);
-- held back because they were told a moment ago: asked again next time, not forgotten
select pg_temp.patch_fn('app.job_unanswered(timestamptz)'::regprocedure, $q$    perform app.staff_alert('staff_unanswered'$q$, $q$    continue when app.alert_told('staff_unanswered', r.thread_id, '{}'::jsonb);   -- 7972
    perform app.staff_alert('staff_unanswered'$q$);
select pg_temp.patch_fn('app.job_msg_unanswered(timestamptz)'::regprocedure, $q$'The customer wrote ' || to_char(v_last.at at time zone 'America/Toronto', 'HH24:MI') || ' and nobody replied yet.'$q$,
  $q$'They wrote at ' || app.fmt_time(v_last.at) || ' and nobody has replied yet.'$q$);
-- "Yes omw" asks nothing
select pg_temp.patch_fn('app.message_is_closing(text)'::regprocedure, $q$will do|bye|$q$, $q$will do|bye|(yes |yep |yeah )?(omw|on my way|on the way)( now)?|$q$);

-- ---------------------------------------------------------------- the release alert: only when it failed
select pg_temp.patch_fn('app.server_deploy_result(jsonb)'::regprocedure, $q$begin
  return$q$, $q$begin
  if v_ok then return null; end if;   -- 7972: eight "Deploy finished" alerts a day told nobody anything
  return$q$);
update staff_alert_rules set label = 'Deploy failed' where rule = 'deploy_result';

-- one person who asked for no texts, or a number that cannot take them, is not an outage
select pg_temp.patch_fn('app.texts_alert(text)'::regprocedure, $q$begin
  perform$q$, $q$begin
  if not app.quo_account_error(p_error) and coalesce(p_error, '') ~* '(opt(ed)?[ -]?out|unsubscribed|\mstop\M|blacklist|landline|not a (valid|mobile)|invalid (phone|number|recipient|to))' then return; end if;   -- 7972
  perform$q$);

-- ---------------------------------------------------------------- words
select pg_temp.patch_fn('app.fee_evidence_check(uuid)'::regprocedure,
  $q$format('%sEvidence needed: %s on %s', case when r.captured_by = 'field' then 'Field: ' else '' end, coalesce(li.description, li.charge_type), b.booking_number)$q$,
  $q$format('Add proof for the %s on %s', regexp_replace(coalesce(li.description, replace(li.charge_type, '_', ' ')), '^([^:]+): \1', '\1', 'i'), b.booking_number)$q$);
select pg_temp.patch_fn('app.partner_car_ask(uuid,timestamptz,timestamptz,uuid,text,uuid)'::regprocedure,
  $q$left(format('Is the %s free?', app.vehicle_name(p_vehicle)), 140), v_days,$q$,
  $q$left(format('Ask %s if the %s is free', coalesce((select pr.business_name from vehicles v join partners pr on pr.id = v.partner_id where v.id = p_vehicle), 'the partner'), app.vehicle_name(p_vehicle)), 140),
      v_days || coalesce(', for ' || b.booking_number, '') || '. Then press It''s free or It''s taken.',$q$);
select pg_temp.patch_fn('app.lead_alert_lead(leads,text,leads)'::regprocedure, $q$'New lead: ' || app.lead_alert_source(l)$q$,
  $q$case when l.source = 'expired_offer' then 'Came back to an expired offer' else 'New lead: ' || app.lead_alert_source(l) end$q$);
select pg_temp.patch_fn('app.money_sync_tick(timestamptz)'::regprocedure, $q$%s payments are not matched to a booking yet: Finance > Unmatched (/admin/finance?tab=unmatched). Import$q$, $q$%sImport$q$);
select pg_temp.patch_fn('app.money_sync_tick(timestamptz)'::regprocedure, $q$           v_unmatched, case when v_missed$q$,
  $q$           case when v_unmatched > 0 then v_unmatched || case when v_unmatched = 1 then ' payment is' else ' payments are' end || ' not matched to a booking yet: Finance > Unmatched (/admin/finance?tab=unmatched). ' else '' end, case when v_missed$q$);
select pg_temp.patch_fn('app.hot_visitor_alert()'::regprocedure, $q$(select r from jsonb_array_elements(coalesce(new.score_reasons, '[]'::jsonb)) r limit 2) z;$q$,
  $q$(select jsonb_build_object('why', q.w) r from (select r ->> 'why' w, min(n) n from jsonb_array_elements(coalesce(new.score_reasons, '[]'::jsonb)) with ordinality x(r, n) group by 1 order by 2 limit 2) q) z;   -- 7972: never the same reason twice$q$);

update notification_catalogue set preheader = 'Not matched to a booking yet: {{unmatched_count}}.' where code = 'admin_money_sync_due';

-- ---------------------------------------------------------------- a new request: an Admin has the urgent alert and its email, not the staff's notice as well. An Admin who is also salaried staff keeps the staff's one (7040).
select pg_temp.patch_fn('app.notification_recipients_pre5822(app_events,notification_catalogue)'::regprocedure, $q$with pre as (select * from app.notification_recipients_pre5644(p_event, p_c))$q$,
  $q$with pre as (select z.* from app.notification_recipients_pre5644(p_event, p_c) z
                  where not (z.user_id is not null and app.user_is_admin(z.user_id) and not exists (select 1 from staff_profiles s7 where s7.user_id = z.user_id and s7.is_active)
                             and exists (select 1 from staff_alert_rules w where w.rule = 'booking_requested' and w.enabled and 'admin' = any (w.who))))   -- 7972$q$);
