-- 7688: REQ-1384, three rules around the check of a returned car before its deposit goes back.
--   1. A release waits while a message mentions damage: the renter's texts, calls, emails and chat, and our own staff's, since the
--      pickup. The deposit review shows the exact words; Fleet (or an Admin) says they are not damage to charge, with the reason, or
--      opens an incident, which holds the deposit as before. An Admin can still release past it with a written reason, as for any
--      other blocker. (Dec 25: a $500 release was prepared on a booking whose damage was only in texts and a call.)
--   2. The Fleet check is chased before the deposit is due back, and every day once it is late: the To do gets the day and its
--      priority, and Fleet one notice a day for all of them (Finance too from 3 business days late). An Admin is told that a
--      deposit is due back only once Fleet has signed: before that there is nothing to press.
--   3. A "Prepared by Claude" release that can no longer be right is taken off the list: nothing is held, less is left than it
--      says, or damage came up; done when it was already released. The deposit itself stays with Finance ("Release the deposit").
-- Nothing here releases, charges or sends anything to a renter. SCHEMA_MARKER 7688.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7688: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. damage in the messages
create table deposit_message_checks (
  booking_id uuid not null references bookings(id) on delete cascade,
  source text not null check (source ~ '^(phone|message|email|chat):'),
  words text not null,
  note text not null check (length(btrim(note)) >= 5),
  checked_by uuid not null references users(id),
  checked_at timestamptz not null default now(),
  primary key (booking_id, source)
);
comment on table deposit_message_checks is 'A message that mentions damage, checked by Fleet: not damage to charge, and why (REQ-1384). It no longer holds the deposit';
create index deposit_message_checks_by on deposit_message_checks (checked_by);
alter table deposit_message_checks enable row level security;
create policy admin_all on deposit_message_checks to authenticated using (app.is_admin()) with check (app.is_admin());
revoke all on deposit_message_checks from public, anon, authenticated;
grant all on deposit_message_checks to service_role;
create trigger audit_deposit_message_checks after insert or update or delete on deposit_message_checks for each row execute function app.audit_row();

-- the words around the first mention of damage in a text, or null. "No damage" and the names of the coverage do not count.
create function app.damage_words(p_text text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  with c as (
    select regexp_replace(regexp_replace(regexp_replace(regexp_replace(coalesce(p_text, ''),
             -- what an email quotes from the message before it
             '(\n|^)\s*-{3,} ?(Original|Forwarded) ?[Mm]essage[\s\S]*', ''),
             '(^|\n)\s*On [^\n]*[0-9][^\n]*wrote:', '', 'g'),
             '(^|\n)>[^\n]*', '', 'g'),
             '\m(no|not any|without( any)?|zero|any) (new |visible |other )?(damages?|scratch(es)?|dents?|accidents?|collisions?)(,? (or|nor) (any )?(damages?|scratch(es)?|dents?|accidents?|collisions?))*\M|\m(there''?s|there (is|was)|due to|because of) (an? )?accident on (the )?(4[0-9]{2}|qew|dvp|gardiner|highway)\M(?![^.!?]*\m(i|me|my|we|our|your|it)\M)|\m(collision )?damage (waiver|protection|coverage)\M|\mdamages? deposit\M|\mcollision (coverage|insurance|waiver)\M|\mby accident\M', ' ', 'gi') as t),
  m as (select t, regexp_instr(t, '\m(damag(e|es|ed|ing)|scratch(es|ed)?|dent(s|ed)?|scrap(e|ed|es)|crash(ed|es)?|collisions?|collided|accidents?|fender|rear[- ]?ended|side[- ]?swiped?|(got|was|been) hit|hit (a|an|the|my|by|another|someone|something|me|your)|crack(s|ed)?|shattered|(broke|broken) (off |the |a |my |your )*(side |front |rear |back |left |right )*(mirror|window|windshield|light|lights|bumper|door|handle|rim|wheel|glass|key)|(mirror|window|windshield|light|bumper|door|handle|rim|wheel|glass) (is |was |got |has )*(broke|broken)|curb(ed)|keyed (the|my|your|our|it)|bump(ed)? into|smash(ed)?|body ?shop|repair(s|ed|ing)?|towed|airbags?|quarter panel)\M', 1, 1, 0, 'i') as at from c)
  select case when at > 0 then btrim(case when at > 71 then '...' else '' end || regexp_replace(substr(t, greatest(at - 70, 1), 200), '\s+', ' ', 'g')
                                     || case when length(t) > greatest(at - 70, 1) + 200 then '...' else '' end) end from m
$$;

-- a message is this booking's, unless it is tied to another booking whose car the renter already had: the site ties a text of a
-- repeat renter to the next booking by itself, before that one starts (or when it never does), so such a tie says nothing
create function app.message_of_booking(p_tied uuid, p_booking uuid, p_at timestamptz) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select p_tied is null or p_tied = p_booking
      or exists (select 1 from bookings o where o.id = p_tied and (coalesce(o.handed_over_at, o.pickup_at) > p_at
                   or (o.handed_over_at is null and o.status::text not in ('on_rent', 'returned', 'closed'))))
$$;

-- the messages of a booking that mention damage and nobody has checked, oldest first
create function app.deposit_damage_messages(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  with b as (
    select k.id, k.renter_id, coalesce(k.handed_over_at, k.pickup_at) as from_at,
           coalesce(k.checked_in_at, k.return_at) + interval '60 days' as to_at, r.user_id, lower(r.email) as email, app.phone_e164(r.mobile) as mobile
      from bookings k left join renters r on r.id = k.renter_id where k.id = p_booking and k.booking_type <> 'owner'),
  found as (
    -- texts and calls; what the website wrote by itself (outbox) is not a person's word. A call is read by its summary, else its transcript.
    select 'phone:' || pa.id as source, pa.started_at as at, pa.kind as channel, pa.direction = 'in' as renter,
           case when pa.kind = 'call' then coalesce(
                  nullif(concat_ws(E'\n', pa.voicemail_text, pa.ai_summary,
                    (select string_agg(x, ' ') from jsonb_array_elements_text(case when jsonb_typeof(pa.quo_summary) = 'array' then pa.quo_summary else '[]'::jsonb end) x)), ''),
                  oc.transcript_text, m.transcript_text,
                  (select string_agg(l ->> 'text', ' ') from jsonb_array_elements(case when jsonb_typeof(pa.transcript) = 'array' then pa.transcript else '[]'::jsonb end) l))
                else pa.body end as body
      from b join phone_threads t on t.renter_id = b.renter_id or t.number = b.mobile or t.booking_id = b.id
      join phone_activity pa on pa.thread_id = t.id
      left join outbound_calls oc on oc.activity_id = pa.id
      left join app.inbound_call_media m on m.activity_id = pa.id
      left join phone_outbox ox on ox.id = pa.outbox_id
     where pa.started_at between b.from_at and b.to_at and (pa.outbox_id is null or ox.kind = 'staff') and app.message_of_booking(pa.booking_id, b.id, pa.started_at)
    union all
    -- emails and other messages on the log: the renter's, and those a staff member wrote
    select 'message:' || ms.id, ms.occurred_at, ms.channel, ms.direction = 'inbound', concat_ws(E'\n', ms.subject, ms.body)
      from b join messages ms on (ms.renter_id = b.renter_id or ms.booking_id = b.id or (b.user_id is not null and ms.user_id = b.user_id))
     where ms.occurred_at between b.from_at and b.to_at and (ms.direction = 'inbound' or ms.sent_by is not null) and app.message_of_booking(ms.booking_id, b.id, ms.occurred_at)
    union all
    select 'email:' || ie.id, ie.received_at, 'email', true, concat_ws(E'\n', ie.subject, ie.body)
      from b join inbound_emails ie on (ie.renter_id = b.renter_id or ie.booking_id = b.id or lower(ie.from_address) = b.email)
     where ie.received_at between b.from_at and b.to_at and not ie.automated and app.message_of_booking(ie.booking_id, b.id, ie.received_at)
    union all
    select 'chat:' || cm.id, cm.at, 'chat', cm.sender = 'visitor', cm.body
      from b join chat_conversations c on (c.renter_id = b.renter_id or c.booking_id = b.id or (b.user_id is not null and c.user_id = b.user_id))
      join chat_messages cm on cm.conversation_id = c.id
     where cm.at between b.from_at and b.to_at and cm.sender in ('visitor', 'staff') and app.message_of_booking(c.booking_id, b.id, cm.at)),
  hits as (
    select distinct on (f.source) f.source, f.at, f.channel, f.renter, coalesce(app.damage_words(app.comms_redact(f.body)), 'damage') as words
      from found f where app.damage_words(f.body) is not null
       and not exists (select 1 from deposit_message_checks k where k.booking_id = p_booking and k.source = f.source)
       -- an incident of the booking carries what was said up to the day it closed (while it is open, it holds the deposit itself)
       and not exists (select 1 from incidents i where i.booking_id = p_booking and i.kind in ('accident', 'vandalism', 'damage_at_return', 'damage_found_later')
                         and coalesce(i.closed_at, 'infinity') >= f.at)
     order by f.source)
  select coalesce(jsonb_agg(jsonb_build_object('source', h.source, 'at', h.at, 'channel', case h.channel when 'sms' then 'text' else h.channel end,
                                               'by', case when h.renter then 'renter' else 'us' end, 'words', h.words) order by h.at, h.source), '[]'::jsonb) from hits h
$$;

create function app.deposit_message_blockers(p_booking uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when jsonb_array_length(m) = 0 then '[]'::jsonb else jsonb_build_array(jsonb_build_object('kind', 'message', 'label',
           format('%s: "%s" (%s, %s). Fleet checks it on the deposit review',
                  case when jsonb_array_length(m) = 1 then 'A message mentions damage' else format('%s messages mention damage', jsonb_array_length(m)) end,
                  m -> 0 ->> 'words', case when m -> 0 ->> 'by' = 'renter' then 'the renter' else 'our side' end,
                  app.fmt_day(app.local_date((m -> 0 ->> 'at')::timestamptz))))) end
    from (select app.deposit_damage_messages(p_booking) as m) x
$$;
select pg_temp.patch_fn('app.deposit_blockers(uuid)'::regprocedure, 'select app.deposit_blockers_pre1010(p_booking)',
  E'select app.deposit_blockers_pre1010(p_booking)\n    || app.deposit_message_blockers(p_booking)');

-- Fleet or an Admin: these messages are not damage to charge, and why. Only the ones shown are cleared: a later one holds the deposit again.
create function app.deposit_message_clear(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings := app.drr_booking(p);
  v_note text := btrim(coalesce(p ->> 'note', ''));
  v_shown text[] := case when jsonb_typeof(p -> 'sources') = 'array' then array(select jsonb_array_elements_text(p -> 'sources'))
                         else regexp_split_to_array(btrim(coalesce(p ->> 'sources', '')), '\s*,\s*') end;
  v_n integer;
  v_words text;
begin
  if b.id is null then raise exception 'Booking not found' using errcode = 'P0002'; end if;
  if not (app.user_is_admin(p_user) or app.user_va_has(p_user, 'fleet')) then raise exception 'Fleet or an Admin checks these messages' using errcode = '42501'; end if;
  if length(v_note) < 5 then raise exception 'Say why this is not damage to charge' using errcode = '22023'; end if;
  perform 1 from bookings where id = b.id for update;
  with x as (
    insert into deposit_message_checks (booking_id, source, words, note, checked_by)
    select b.id, m ->> 'source', m ->> 'words', v_note, p_user from jsonb_array_elements(app.deposit_damage_messages(b.id)) m where m ->> 'source' = any (v_shown)
    returning words)
  select count(*), string_agg('"' || words || '"', '; ') into v_n, v_words from x;
  if v_n = 0 then raise exception 'These messages are already checked: open the page again' using errcode = '23514'; end if;
  perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, null,
    left(format('Messages that mention damage checked, not damage to charge: %s. Reason: %s', v_words, v_note), 1500), p_user, 'staff', jsonb_build_object('deposit_review', 'messages'));
  if jsonb_array_length(app.deposit_damage_messages(b.id)) = 0 then
    perform app.resolve_tasks(array['deposit_message_check'], b.id, p_user, 'The messages were checked');
  end if;
  return jsonb_build_object('ok', true, 'checked', v_n, 'left', jsonb_array_length(app.deposit_damage_messages(b.id)));
end $$;

select pg_temp.patch_fn('app.drr_view(uuid, jsonb)'::regprocedure, 'return app.drr_view_pre5630(p_user, p) ||',
  'return app.drr_view_pre5630(p_user, p) || jsonb_build_object(''messages'', app.deposit_damage_messages((app.drr_booking(p)).id)) ||');

create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call = 'ops_do' and p_name = 'deposit_message_clear' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.deposit_message_clear(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

-- ================================================================ 2. the Fleet check, chased
insert into task_rules (task_type, queue, title, priority, due_kind, auto_close, auto_close_note, description) values
  ('deposit_message_check', 'fleet', 'A message mentions damage: check it before the deposit goes back', 'high', 'none', 'person',
   'Closes by itself once the messages are checked or an incident is open',
   'Open the deposit review and read the words under Damage in the messages. Not damage to charge: say why. Damage: open an incident on the booking (REQ-1384).');
insert into notification_catalogue (code, audience, also_sent_to, category, subject, preheader, has_email, priority, emitted_by, link_path, push_topic)
values ('staff_deposit_review_due', 'staff_va_fleet', array['staff_va_finance'], 'transactional', 'Returned cars to check',
        'Their deposits are due back.', false, 3, 'app.deposit_review_chase (7688)', null, 'alerts');

create function app.deposit_review_chase(p_now timestamptz default now()) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_day date := app.local_date(p_now);
  v_set program_settings := app.settings(app.local_date(p_now));
  r record;
  u record;
  v_task uuid;
  v_soon integer := 0; v_late integer := 0; v_very integer := 0; v_words integer := 0; v_first date; v_n integer := 0;
begin
  -- high, never urgent: an urgent To do of any queue emails every Admin at once, and this is Fleet's
  for r in select x.*, v.plate, dr.booking_id is not null as review, dr.fleet_done_at, jsonb_array_length(app.deposit_damage_messages(x.booking_id)) as words
             from app.deposit_release_reminders(p_now) x join vehicles v on v.id = x.vehicle_id left join deposit_reviews dr on dr.booking_id = x.booking_id
            order by x.due_on, x.booking_number
  loop
    -- damage in the messages of a car Fleet has already signed (or that has no review): its own To do
    if r.words > 0 and not (r.review and r.fleet_done_at is null) then
      v_words := v_words + 1;
      perform app.raise_task(p_type => 'deposit_message_check', p_queue => 'fleet',
        p_title => left(format('%s (%s): a message mentions damage, check it before the deposit goes back', r.booking_number, coalesce(r.plate, '')), 200),
        p_detail => 'Open the deposit review and read the words under Damage in the messages. Not damage to charge: say why. Damage: open an incident on the booking.',
        p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_due_at => app.local_midnight(r.due_on), p_priority => 'high',
        p_dedupe => 'deposit_message_check:' || r.booking_id);
    end if;
    continue when not r.review or r.fleet_done_at is not null or r.due_on > app.add_business_days(v_day, v_set.deposit_due_warning_business_days);
    if r.due_on <= v_day then v_late := v_late + 1; else v_soon := v_soon + 1; end if;
    if app.add_business_days(r.due_on, 3) <= v_day then v_very := v_very + 1; end if;
    v_first := coalesce(v_first, r.due_on);
    select t.id into v_task from tasks t where t.booking_id = r.booking_id and t.task_type = 'deposit_review_fleet' and t.status in ('open', 'in_progress', 'waiting') limit 1;
    if v_task is null then
      v_task := app.raise_task(p_type => 'deposit_review_fleet', p_queue => 'fleet', p_title => r.booking_number,
        p_booking => r.booking_id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => 'deposit_review_fleet:' || r.booking_id || ':' || v_day);
    end if;
    update tasks t set priority = 'high', due_at = app.local_midnight(r.due_on),
           title = left(format('%s (%s): check the return, its deposit %s', r.booking_number, coalesce(r.plate, ''),
                               case when r.due_on < v_day then 'was due back ' || app.fmt_day(r.due_on) when r.due_on = v_day then 'is due back today'
                                    else 'is due back ' || app.fmt_day(r.due_on) end), 200),
           detail = 'Compare the pickup and return photos angle by angle, then sign fuel, km, damage, late return, cleaning, tickets and tolls. Finance double-checks after you, then the deposit goes back.'
                    || case when r.words > 0 then format(' %s in this booking''s messages mention damage: read them on the review first.', case when r.words = 1 then 'Words' else r.words || ' places' end) else '' end
     where t.id = v_task;
  end loop;
  update tasks t set status = 'done', completed_at = p_now, completion_note = 'The messages were checked, an incident is open or no deposit is held any more'
   where t.task_type = 'deposit_message_check' and t.status in ('open', 'in_progress', 'waiting') and (jsonb_array_length(app.deposit_damage_messages(t.booking_id)) = 0
        or not exists (select 1 from deposits d where d.booking_id = t.booking_id and d.status in ('held', 'captured')
                         and d.amount_cents - d.applied_cents - d.released_cents - d.held_back_cents > 0));
  if v_soon + v_late > 0 then
    -- one notice a day for all of them: Fleet, and Finance once one is 3 business days late
    for u in select us.id from users us join user_roles ur on ur.user_id = us.id and ur.role = 'va' join staff_profiles sp on sp.user_id = us.id and sp.is_active
              where us.status = 'active' and (sp.functions && array['fleet'] or (v_very > 0 and sp.functions && array['finance'])) group by us.id
    loop
      insert into notifications (user_id, code, title, body, url, entity, dedupe_key)
      values (u.id, 'staff_deposit_review_due',
              case when v_soon + v_late = 1 then 'One returned car to check' else format('%s returned cars to check', v_soon + v_late) end,
              concat_ws(', ', case when v_late > 0 then format('%s with the deposit due back already (first %s)', v_late, app.fmt_day(v_first)) end,
                              case when v_soon > 0 then format('%s due back soon', v_soon) end) || '. Sign each one on its deposit review.',
              v_set.notify_base_url || '/staff/deposit-reviews', 'deposit_reviews', 'staff_deposit_review_due:' || v_day || '|' || u.id)
      on conflict (dedupe_key) do nothing;
      if found then v_n := v_n + 1; end if;
    end loop;
  end if;
  return jsonb_build_object('reviews_soon', v_soon, 'reviews_late', v_late, 'message_checks', v_words, 'review_notices', v_n);
end $$;

-- a fault in the chase never takes the release To dos of the same run with it
create function app.deposit_review_chase_safe(p_now timestamptz) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  return app.deposit_review_chase(p_now);
exception when others then
  raise warning 'deposit review chase failed: %', sqlerrm;
  return jsonb_build_object('review_chase_failed', true);
end $$;

-- in the daily deposit job; an Admin or Finance hears that a deposit is due back only when Fleet has signed (before that it cannot be released)
select pg_temp.patch_fn('app.job_deposits_due(timestamptz)'::regprocedure, E'      if r.due_on <= v_day then\n',
  E'      if r.due_on <= v_day and not exists (select 1 from deposit_reviews dr where dr.booking_id = r.booking_id and dr.fleet_done_at is null) then\n');
select pg_temp.patch_fn('app.job_deposits_due(timestamptz)'::regprocedure, '''holdbacks_due'', v_hold, ''notices'', v_notices));',
  '''holdbacks_due'', v_hold, ''notices'', v_notices) || app.deposit_review_chase_safe(p_now));');

-- ================================================================ 3. a prepared release that is no longer right
create function app.prepared_release_wrong(t tasks) returns text
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  v_ask bigint := (replace(substring(t.title from '^Prepared by Claude: deposit release of \$([0-9,]+\.[0-9]{2})'), ',', '')::numeric * 100)::bigint;
  f jsonb;
begin
  if v_ask is null or t.booking_id is null then return null; end if;
  f := app.deposit_guard_facts(t.booking_id);
  return case
    when coalesce((f ->> 'available_cents')::bigint, 0) <= 0 and exists (select 1 from deposits d where d.booking_id = t.booking_id and d.released_cents > 0)
      then format('Already released: %s', app.fmt_money((select sum(d.released_cents) from deposits d where d.booking_id = t.booking_id)::bigint))
    when coalesce((f ->> 'available_cents')::bigint, 0) <= 0 then 'Not released: no deposit is held on this booking'
    when v_ask > coalesce((f ->> 'remaining_cents')::bigint, 0) then format('Not released: only %s of the deposit is left', app.fmt_money((f ->> 'remaining_cents')::bigint))
    else (select left('Not released: ' || string_agg(x ->> 'label', '; '), 500) from jsonb_array_elements(f -> 'blockers') x where x ->> 'kind' in ('incident', 'claim', 'damage', 'message')) end;
end $$;
do $$
declare
  d text := pg_get_functiondef('app.job_todo_sweep(timestamptz)'::regprocedure);
  a constant text := $o$  return coalesce(v, '{}'::jsonb) || jsonb_build_object('auto_checkout', n);$o$;
begin
  if position(a in d) = 0 then raise exception '7688: the end of job_todo_sweep was not found'; end if;
  execute replace(d, a, $n$  begin   -- 7688
    update tasks t set status = case when w.why like 'Already released%' then 'done' else 'cancelled' end, completed_at = p_now, completion_note = w.why
      from (select k.id, app.prepared_release_wrong(k) as why from tasks k where k.task_type = 'api_prepared_money' and k.status in ('open', 'in_progress', 'waiting')) w
     where t.id = w.id and w.why is not null;
  exception when others then raise warning 'prepared releases check failed: %', sqlerrm; end;
$n$ || a);
end $$;

revoke all on function app.damage_words(text), app.message_of_booking(uuid, uuid, timestamptz), app.deposit_damage_messages(uuid), app.deposit_message_blockers(uuid), app.deposit_message_clear(uuid, jsonb),
  app.deposit_review_chase(timestamptz), app.deposit_review_chase_safe(timestamptz), app.prepared_release_wrong(tasks) from public, anon, authenticated;
grant execute on function app.damage_words(text), app.message_of_booking(uuid, uuid, timestamptz), app.deposit_damage_messages(uuid), app.deposit_message_blockers(uuid), app.deposit_message_clear(uuid, jsonb),
  app.deposit_review_chase(timestamptz), app.deposit_review_chase_safe(timestamptz), app.prepared_release_wrong(tasks) to service_role;

-- GUIDES 7688 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('va', 'fleet', 'chapter', 'finance', 'You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.

## Schedule field jobs

Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking''s times and place, and put on a shift: the shift covering its time, or that day''s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. If an Admin chose one person for every job, that person gets it instead. You check and change them.

1. Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. "Made from the booking" marks the ones made by themselves; when the booking moves, they move too, unless you changed them.
2. Change a job with **To a shift** (another shift), **Assign** or **Reassign** (a field person on a shift that day when the day has shifts, or an Admin), **Move** (time and place) or **Cancel**.
3. Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press **Schedule**, the place filled in from the booking. On **Check-ins and check-outs**, **Unsorted photos** holds the photos taken with no booking chosen: tap them, choose the booking and press **Put on the booking**.
4. An Admin turns the automatic jobs or the assignment off in Settings > Program.

![](/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg "desktop; size: 1230 565; address: carmacars.ca/va/fleet; pins: 1 17.9 51.3")


### Shifts in your Google Calendar

On your **Profile** (and at the bottom of **Field jobs** for Fleet), **Add to my calendar** gives you a private link: for Fleet, every field shift, 14 days back to 60 days ahead, who claimed it or Open, the tasks and a link to it; for everyone, the weekly townhall. Press **Add to my calendar**, then **Google Calendar** (or **Apple Calendar** or **Outlook**) and **Add** in Google. Google refreshes it every few hours on its own. **Regenerate link** stops the old link; **Turn off** stops it.

## Shifts and who gets a job

Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.

1. On **Field jobs**, **Shifts, next seven days** shows each day and how many people are on a shift, and each shift its jobs (**Jobs on it**). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.
2. Need more? Press **Publish shifts**: the first day''s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.
3. **Add a person** puts someone on a shift and **Remove** takes them off. A person who has not passed the academy cannot take shifts or be given a job.
4. A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.
5. Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking''s real time; the renter''s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.
6. **Unassign** takes a job off its person and its shift; tick **Tell them** only if they should know. The Admins can be given a job too (no shift needed).

## Missing check-ins and check-outs

1. **Missing check-in and check-out** on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.
2. Press **Give to field staff** and choose the person: they add the photos and readings from their Today page.

## Fleet map

**Field jobs** > **Fleet map**, the same as the Admin''s, in tabs: **Cars** (the map and each car''s state, Late in red), **Alerts**, **Trips** and **Events**. Every staff member sees the cars'' positions: customer service, Sales and Finance open the same map from **Find a car** (**Car map**), read only, and field staff under **Map**. Every car page and booking page shows **Where the car is**: moving or parked, when it last reported and **Open on the map**, or **No tracker yet**. Only Admins and fleet staff press **Seen** on an alert. Each owner sees where their own cars are, never the renter or the booking.

1. Press a car for its card: the booking and renter, due-back time, last report, odometer, fuel, tracker battery and the trip under way.
2. An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press **Seen**.
3. A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.

## Field hours

Field staff clock in and out on their phones. You see who is clocked in and every shift of the monthly pay period, and you fix what they cannot.

1. Open **Field hours**. **Clocked in now** lists who is on, since when. **Earlier period** and **Later period** move between pay periods.
2. Someone forgot to clock out: press **Clock out for them**, set the time they finished and write the reason.
3. Someone forgot to clock in, or a time is wrong: **Add hours** enters a shift, **Change** fixes one and **Remove** takes one out. Each needs a reason; the change is kept in a log with what it was before.
4. Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.

### Where they clocked in
The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.

## Daily checks

Twice a day: the opening check by 9:00 and the closing check by 18:00.

1. Open **Daily checks** and choose **Opening check** or **Closing check**.
2. Each line shows what was found. Tick OK, or Problem with a note.
3. Press **Save the opening check** (or **Save the closing check**). You can save it again.

![](/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg "desktop; size: 1230 820; address: carmacars.ca/va/checks; pins: 1 6.5 15.4, 2 44.7 42.0, 3 64.2 94.0")

## Check a car out or in

Fleet, Sales and Customer service check cars out and in from the booking.

1. On a confirmed booking press **Check in (pickup)**; on a booking on rent, **Check out (return)**. Today lists the ones due, each with its button.
2. The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.
3. Afterwards press **Photo report**: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with **Waive** and a reason.

## Check in or out for a field person

A field person sends you the photos and the selfie (for example on WhatsApp). You enter the check-in (pickup) or check-out (return) for them, and they keep the credit.

1. Open the booking. Under **Check-in, check-out and signing** open **Check in with photos already taken** (pickup) or **Check out with photos already taken** (return).
2. Under **Entering this for a field person** pick their name. The list shows active field staff only.
3. Upload the photos, the dashboard photo and the selfie they sent. Confirm or type the odometer and the fuel. Set the time the car was handed over or returned.
4. Press **Check in on one screen** or **Check out on one screen**. The report shows the field person as the one who did it and you as the one who entered it; they get a notice.
5. The usual gates still apply: the deposit, the renter''s signature on the check-in report and the tracker. Only an Admin can go past the deposit or the signature, with a reason. A job assigned to another field person cannot be entered for someone else: reassign it first.

## Photo reviews after a return

After each return, the field photo set waits under **Photo reviews**. Compare it with the pickup set. Press **Review done**, or **Ask for a re-shoot** if a photo is missing or unclear.

## Similar cars

A possible duplicate never keeps a car off the site: it shows on the car''s checklist until you decide. Only Same car takes it off.

1. Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.
2. Compare the permit, the plate and the photos.
3. Press **Not a duplicate** with a note when they are different cars, or **Same car** when they are.

![](/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg "desktop; size: 1230 460; address: carmacars.ca/va/similar-cars; pins: 1 23.6 30.4, 3 94.8 30.4")

## Rates and kilometres

From a listing, press **The car and its rates**, or open the car from Field jobs and its **Rates & fees** tab.

1. Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.
2. Keep **Use the defaults** for the kilometres, or choose **Custom for this car**.
3. Check What renters pay under the fields, then press **Save the rates**. Rates, kilometres and deposit save together.
4. **Price limits**, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.

## Listings and covering plates

1. Open **Listings**. A draft waiting shows Needs review. Open it.
2. The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.

![](/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg "desktop; size: 1230 340; address: carmacars.ca/va/listings; pins: 1 54.5 49.1")

3. The listing''s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. **Undo** on a photo takes an automatic decision back. To cover one yourself, press **Cover the plate**: the editor opens under the photo; **Suggest the plate** asks for the box. A photo filed under the wrong shot: **Remove** under it on the Photos card, then take the right one.
4. Drag over a plate to draw a box; drag a box to move it, its corner to resize it.
5. Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then **Save the covered photo**.
6. No plate in the shot? **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg "phone; size: 390 776; pins: 3 52.6 78.9, 4 50.0 43.8, 5 61.5 62.1, 6 43.1 92.3")

A car whose page starts with an inside photo: open the car, then the **Listing** tab. Under **What each photo shows**, choose the view each photo shows. The side and front views come first.

> Watch out: The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.

## Missing angles and short videos

On a listing, below First photo (Sales: in the Marketplace kit of the car).

1. A required angle with no photo? Fleet and Sales press **Make** and the angle (for example **Make Rear**): the image model makes the view from the car''s photos, within its free daily use. Check it is the same car, then **Approve** or **Reject**.
2. Press **Make a short video** for a 9:16 video of the car''s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then **Download** it or schedule it on your Marketing page (Scheduled posts).

> Watch out: An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.

## Publish now

Customer service and fleet publish a car themselves; nothing has to be finished first.

1. Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press **Publish now**. With no rates yet it uses the suggested rates (similar cars, else the class defaults).
2. What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.
3. New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.

> Tip: A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.

## Calendar sync with Turo and other platforms

**Fleet** > **Cars** > **Calendar sync**: a car listed on Turo or Getaround must never be booked twice.

1. Turo has no calendar link: Turo''s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.
2. An email the reader cannot place waits as "Which car is this?": press **Which car is this?** and press the right car (best guesses first). It is remembered for that car''s next emails. If the dates or trip number are missing: **Add as a Turo trip** (choose the car, check the dates) or **Dismiss**. A trip whose email did not come: **Add a Turo trip** on the car.
3. Each Turo trip shows the guest''s name and phone when Turo''s email includes them. Contact a Turo guest only about their trip, never with promotions.
4. Turo cannot read our calendar: under "Block on Turo", block each CarmaCars booking on the car''s Turo calendar, then press **Done on Turo**. Dates that changed or a booking cancelled here show the dates to free on Turo.
5. Getaround, Google Calendar or another platform with a calendar (iCal) link: open **Add a calendar link**, choose the platform, paste it and press **Add the link**. Copy the car''s CarmaCars link for that platform with **Copy** and paste it into the platform''s calendar import.
6. A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.

### Add the photos and readings
A pickup or return recorded with the details later gives Fleet the task **Add the photos and readings for CC-...**. Open the booking and press **Add the check-in (or check-out) photos and readings**: the usual checklist opens without the ready check or the renter''s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.

## Bookings now

**Rentals** > **Bookings** opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as **Out (pickup not recorded)** left without a check-in: press **Mark picked up**, then add the photos, km and fuel from the task. A car overdue or due back today has **Returned** (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.

### The renter says the car is back

An urgent To do "The renter says the car is back" means the renter pressed **I''ve returned the car** on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter''s photos), then press **Confirm** (correct the odometer, fuel or time first if needed; the trip is completed) or **Deny** with the reason (the renter is told and the notices start again).

**Start a listing** takes the VIN from the car: **Scan the barcode** in the door frame or under the windshield, or **Photo of the VIN**.

**Add photos** on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with **Extra outside photos** or **Extra inside and detail photos**; drag the extras into their order in the review and press **Save the order**. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo''s edge is cut off by itself. **Cover the plate** opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press **Frame the outside photos again** (then check the plates again). A bad cut-out (a mirror missing, background left): press **Edit the cut-out**, erase or restore with the brush, move or size the car on the studio, then **Save as a new version**. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick **Use original colours** under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model''s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press **Apply showroom to this car**; **Listings** > **Apply showroom to every car** does every car. Under a photo, **Redo** makes it again and **Back to the original** puts back the version before. **Marketing photos** on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or **Mix: a different scene on each photo**, then **Make the marketing set**); the website''s photos stay as they are. **First photo** on a listing chooses what shows first on the site and in the Marketplace kit: **Plain car**, **With a model** (the image model''s car-show photo, a fully clothed adult model beside the car) or **Flyer** (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.
## One screen, many photos (release 28)

**Import photos from a Google Drive link** on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. **Listings** > **Import photos from Drive** reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.

Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter''s own photos join the same report; each photo shows who took it. On a car''s page, record **Pickup from owner** and **Return to owner** with photos: the owner sees them.

## Repair costs on a car

On a car''s page, **Kickbacks and repairs** lists its repair costs and the kickbacks partners paid on it. **Add a repair cost**: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.

## Parts for a car in a claim

Every claim has a parts list. **Our claims** > **Parts to find** lists every open claim, the ones with parts still to find first.

1. Open **Our claims** and the claim, then **Add parts**: write one part on each line.
2. Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. **Edit** a part to add its part number (searches get exact) or how many you need.
3. **Message to a supplier** holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.
4. Press **Add a quote** for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press **Choose** on the one to buy.
5. An Admin buys the part and marks it ordered. When it arrives, press **Mark received**.

## When a check stops the pickup or the return (release 33)
On the booking page, **What stops the pickup now** (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press **Ask an Admin to override the pickup** (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking''s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: **Ask to record a past trip** with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.

## Incident cards (release 34)
**Cars**, then **Incident cards**, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car''s page, **Incident card** prints that car; on the list, **Print all cars** prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.

## Government forms (release 35)
The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change.

## Odometer and fuel at every check-in and check-out

Every check-in and check-out on one screen asks for two photos besides the others:

1. **Photo of the dashboard**: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, "Odometer 45,210 km, fuel 3/4: correct?". Press **Yes, correct**, or **No, I will type it** and type the odometer and pick the fuel in eighths.
2. **Selfie in front of the car**: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.

At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking''s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car''s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.

## Change the car of a confirmed booking

A car with a problem before pickup? On the booking, press **Change the car**, choose a car free for the dates and say why. The price comes from the new car''s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.

## An accident reported by a renter

A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.
## Payments and calls (release 35)
Fleet takes payments on a booking''s **Money** tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.

Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and **Field jobs** > **Calls and texts** is your inbox. A car late back has **Returning now** on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.

The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change. The owner signs each form on screen: the page shows **Owner''s signature** beside the form (who, when, the version) and **Download the print-ready form** has no signature on it. A value changed after signing shows **Changed since signed** and the owner is asked to sign again.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Field jobs** > **Close ended trips**: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press **Close**. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has **Mark settled (released by expiry)**.

## The primary photo (release 43)

The first photo of a car is always its front exterior. When a car shows the flag **Primary photo is not exterior** on the Vehicles list, its best outside photo is not on the site yet: add or approve one. **Make the photos in the Gemini studio** on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked **AI generated**. A photo the check refuses three times stays off the site, flagged. Fleet also has the **Photo standard** card on Listings: each car''s photos at the standard, AI angles, flagged photos and last run, with **Redo this car now** and **Redo every car**. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.

## Field applicant calls (release 35)

Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. **Field applicant calls** on your home page lists the six slots and who took each one.

## Value and fuel on the car page (release 35)

**Cars** > the car > **Overview** > **Value and fuel**:

- **Canadian Black Book value** (with the date checked) or an **Estimated value (when no Black Book)**: renters on credit card coverage are checked against it. With neither, they go to staff review.
- **Tank (litres)** and **Fuel grade** (regular, premium or diesel; empty uses the class), or **Battery (kWh)** for an electric car. Empty uses the default in Program settings.

Press **Save**. Customer service sees the card; only Fleet and an Admin change it.

## Shifts, delivery and fuel (release 35)

- The shift board shows each field person''s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.
- You can approve new staff at the fourth onboarding step, or reject with a reason.
- Delivery is priced by distance from 1571 The Queensway, Unit D; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.
- An Admin can delete a car that has only test bookings; a car with a real booking stays.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Every view generated from the car''s photos (release 47)

Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car''s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car''s record. On **Photo standard**, **Generated set** shows each car''s views made out of nine; **Redo this car now** makes them again.

## Picked up, deposit pending (release 48)
When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open **Let the car go with the deposit owed**, say why, and go on with the check-in. On a booking, **Record the pickup now** has the box **Deposit not taken yet: let the car go owing it, because**, and the check-in panel has **Deposit not taken: let the car go owing it**. The booking then shows **Deposit pending $X** everywhere. Each morning the renter''s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.

## Studio renders (release 48)

- Every car''s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.
- Renders go live by themselves. You get "Studio photos live" in your next digest: check the colour, wheels and trim, and that the side profile faces left.
- Something is off: open the car, **Studio photos**, then **Make again** or **Take off the site**.
- To render every published car now: **Listings**, **Photo standard**, **Render every published car**.
## Evidence for every fee (release 48)

Every fee is charged only with its evidence. On a booking''s Money tab, **Evidence for every fee** lists each fee with what it needs, what was found by itself and what is missing.

1. A fee that Needs evidence has a To do in the Fleet queue (titled "Field:" when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.
2. Press **Attach evidence** on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.
3. After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.
4. **Add a return charge**: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter''s). Add each actual cost with its receipt.

## Tracker events and pound flags (release 48)

On the **Fleet map**, below the map and the alerts. It shows once an Admin has turned Tracker events on.

**Tracker events** lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car''s owner are told by themselves; you do not need to message them about the event itself.

- A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses **Charge**; you do not.
- Harsh driving and a speed over the alert level are a heads-up only.
- A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.

**A car that leaves Ontario or Canada**: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.

**Pound flags**: a car parked at a known pound.

1. You get an urgent To do and alert. Open **Pound flags**: the lot''s phone and hours are on the row.
2. Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.
3. Press **Record the path** and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), **Recovered, nothing to charge**, or **Not a pound**. Write what happened in a sentence.

> Tip: Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.

**Pound lots** are listed below, read only. Tell an Admin when a lot''s phone or hours are wrong, or a pound is missing.

## One look: studio renders only (release 50)

Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos'' angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car''s record. **Photo standard** > **Studio grid** shows every car''s views side by side with **Live**, **Gate refused** or **Flagged** and why.

## Sign first, then cars

An owner''s cars move only once the owner has signed their agreement and each car''s Schedule A entry. On the owner''s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car''s tier and plate.

A confirmed booking whose pickup was never recorded shows as "Pickup not recorded, car presumed out": record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.

## Check-in visits (release 50)

A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.

1. Open **Checks** > **Check-in visits**. **Booked** comes first, then **Due**, **Overdue** (soft: a friendly call is fine) and **Done**. You get an email and a notice when a renter picks a time, and the morning of a visit.
2. Press **Do the visit**: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.
3. Press **Save the visit**. The reading and the tread go into the car''s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.
4. **Book a time for the renter** picks an office slot for them; **Skip this month** needs the reason; **Start a visit now** is for a renter who drops by.

On the booking page, **Check-in visits** shows the next one and turns them on for any rental, off for this one, or back to the rule.


## Log an expense from the receipt

**Maintenance** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose **My own money (pay me back)** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Ownership documents in bulk

**Fleet** > **Cars** > **Ownership documents**

1. Press **Choose the files** and pick every permit photo or PDF at once.
2. Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press **File it on this car**. The owner sees it in their portal under Documents and gets an email.
3. A file that matched no car waits under Waiting for a car: open the file, choose the car and press **File it on this car**, or set it aside with the reason. Fleet has a To do while any file waits.

## Add old photos
**Add old photos** (a tab beside **Check-in visits**: Fleet under **Checks**, customer service under its **Check-in visits** link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (`old_photos_days`), searchable by plate, car, renter or number. Choose **Check-in** or **Check-out** and pick many photos at once; they upload in the background and resume after a bad signal. **A pile of photos** groups a pile by the time each was taken (`old_photos_group_minutes`), reads the plate where it can, and suggests the check-in or check-out within `old_photos_match_hours` of it; one tap confirms a group. The photos show on the booking''s photo report as "added later by" the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.


> Tip: Every car list has a search box (make, model, year, plate or car ID) and a **Whose car** choice: company cars, one partner (01 Motors, Sauga City) or one owner.', 'Fleet', 'Field jobs, daily checks, photo reviews, similar cars and listings.',
  'You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.

## Schedule field jobs

Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking''s times and place, and put on a shift: the shift covering its time, or that day''s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. If an Admin chose one person for every job, that person gets it instead. You check and change them.

1. Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. "Made from the booking" marks the ones made by themselves; when the booking moves, they move too, unless you changed them.
2. Change a job with **To a shift** (another shift), **Assign** or **Reassign** (a field person on a shift that day when the day has shifts, or an Admin), **Move** (time and place) or **Cancel**.
3. Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press **Schedule**, the place filled in from the booking. On **Check-ins and check-outs**, **Unsorted photos** holds the photos taken with no booking chosen: tap them, choose the booking and press **Put on the booking**.
4. An Admin turns the automatic jobs or the assignment off in Settings > Program.

![](/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg "desktop; size: 1230 565; address: carmacars.ca/va/fleet; pins: 1 17.9 51.3")


### Shifts in your Google Calendar

On your **Profile** (and at the bottom of **Field jobs** for Fleet), **Add to my calendar** gives you a private link: for Fleet, every field shift, 14 days back to 60 days ahead, who claimed it or Open, the tasks and a link to it; for everyone, the weekly townhall. Press **Add to my calendar**, then **Google Calendar** (or **Apple Calendar** or **Outlook**) and **Add** in Google. Google refreshes it every few hours on its own. **Regenerate link** stops the old link; **Turn off** stops it.

## Shifts and who gets a job

Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.

1. On **Field jobs**, **Shifts, next seven days** shows each day and how many people are on a shift, and each shift its jobs (**Jobs on it**). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.
2. Need more? Press **Publish shifts**: the first day''s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.
3. **Add a person** puts someone on a shift and **Remove** takes them off. A person who has not passed the academy cannot take shifts or be given a job.
4. A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.
5. Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking''s real time; the renter''s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.
6. **Unassign** takes a job off its person and its shift; tick **Tell them** only if they should know. The Admins can be given a job too (no shift needed).

## Missing check-ins and check-outs

1. **Missing check-in and check-out** on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.
2. Press **Give to field staff** and choose the person: they add the photos and readings from their Today page.

## Fleet map

**Field jobs** > **Fleet map**, the same as the Admin''s, in tabs: **Cars** (the map and each car''s state, Late in red), **Alerts**, **Trips** and **Events**. Every staff member sees the cars'' positions: customer service, Sales and Finance open the same map from **Find a car** (**Car map**), read only, and field staff under **Map**. Every car page and booking page shows **Where the car is**: moving or parked, when it last reported and **Open on the map**, or **No tracker yet**. Only Admins and fleet staff press **Seen** on an alert. Each owner sees where their own cars are, never the renter or the booking.

1. Press a car for its card: the booking and renter, due-back time, last report, odometer, fuel, tracker battery and the trip under way.
2. An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press **Seen**.
3. A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.

## Field hours

Field staff clock in and out on their phones. You see who is clocked in and every shift of the monthly pay period, and you fix what they cannot.

1. Open **Field hours**. **Clocked in now** lists who is on, since when. **Earlier period** and **Later period** move between pay periods.
2. Someone forgot to clock out: press **Clock out for them**, set the time they finished and write the reason.
3. Someone forgot to clock in, or a time is wrong: **Add hours** enters a shift, **Change** fixes one and **Remove** takes one out. Each needs a reason; the change is kept in a log with what it was before.
4. Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.

### Where they clocked in
The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.

## Daily checks

Twice a day: the opening check by 9:00 and the closing check by 18:00.

1. Open **Daily checks** and choose **Opening check** or **Closing check**.
2. Each line shows what was found. Tick OK, or Problem with a note.
3. Press **Save the opening check** (or **Save the closing check**). You can save it again.

![](/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg "desktop; size: 1230 820; address: carmacars.ca/va/checks; pins: 1 6.5 15.4, 2 44.7 42.0, 3 64.2 94.0")

## Check a car out or in

Fleet, Sales and Customer service check cars out and in from the booking.

1. On a confirmed booking press **Check in (pickup)**; on a booking on rent, **Check out (return)**. Today lists the ones due, each with its button.
2. The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.
3. Afterwards press **Photo report**: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with **Waive** and a reason.

## Check in or out for a field person

A field person sends you the photos and the selfie (for example on WhatsApp). You enter the check-in (pickup) or check-out (return) for them, and they keep the credit.

1. Open the booking. Under **Check-in, check-out and signing** open **Check in with photos already taken** (pickup) or **Check out with photos already taken** (return).
2. Under **Entering this for a field person** pick their name. The list shows active field staff only.
3. Upload the photos, the dashboard photo and the selfie they sent. Confirm or type the odometer and the fuel. Set the time the car was handed over or returned.
4. Press **Check in on one screen** or **Check out on one screen**. The report shows the field person as the one who did it and you as the one who entered it; they get a notice.
5. The usual gates still apply: the deposit, the renter''s signature on the check-in report and the tracker. Only an Admin can go past the deposit or the signature, with a reason. A job assigned to another field person cannot be entered for someone else: reassign it first.

## Photo reviews after a return

After each return, the field photo set waits under **Photo reviews**. Compare it with the pickup set. Press **Review done**, or **Ask for a re-shoot** if a photo is missing or unclear.

## Sign the deposit review in time

Each returned car has a deposit review, and its deposit cannot go back until Fleet has signed. The To do gets the day the deposit is due back, and you get one notice a day for all of them.

1. Open **Deposit reviews**, open the booking and compare the pickup and return photos. Press **Sign** on each item.
2. **Damage in the messages** shows the words of a text, call, email or chat since the pickup that mention damage. They hold the deposit until somebody checks them.
3. It is not damage to charge: press **Not damage to charge** and say why. It is damage: open an incident on the booking, which holds the deposit instead.

## Similar cars

A possible duplicate never keeps a car off the site: it shows on the car''s checklist until you decide. Only Same car takes it off.

1. Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.
2. Compare the permit, the plate and the photos.
3. Press **Not a duplicate** with a note when they are different cars, or **Same car** when they are.

![](/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg "desktop; size: 1230 460; address: carmacars.ca/va/similar-cars; pins: 1 23.6 30.4, 3 94.8 30.4")

## Rates and kilometres

From a listing, press **The car and its rates**, or open the car from Field jobs and its **Rates & fees** tab.

1. Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.
2. Keep **Use the defaults** for the kilometres, or choose **Custom for this car**.
3. Check What renters pay under the fields, then press **Save the rates**. Rates, kilometres and deposit save together.
4. **Price limits**, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.

## Listings and covering plates

1. Open **Listings**. A draft waiting shows Needs review. Open it.
2. The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.

![](/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg "desktop; size: 1230 340; address: carmacars.ca/va/listings; pins: 1 54.5 49.1")

3. The listing''s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. **Undo** on a photo takes an automatic decision back. To cover one yourself, press **Cover the plate**: the editor opens under the photo; **Suggest the plate** asks for the box. A photo filed under the wrong shot: **Remove** under it on the Photos card, then take the right one.
4. Drag over a plate to draw a box; drag a box to move it, its corner to resize it.
5. Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then **Save the covered photo**.
6. No plate in the shot? **No plate visible on this photo**.

![](/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg "phone; size: 390 776; pins: 3 52.6 78.9, 4 50.0 43.8, 5 61.5 62.1, 6 43.1 92.3")

A car whose page starts with an inside photo: open the car, then the **Listing** tab. Under **What each photo shows**, choose the view each photo shows. The side and front views come first.

> Watch out: The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.

## Missing angles and short videos

On a listing, below First photo (Sales: in the Marketplace kit of the car).

1. A required angle with no photo? Fleet and Sales press **Make** and the angle (for example **Make Rear**): the image model makes the view from the car''s photos, within its free daily use. Check it is the same car, then **Approve** or **Reject**.
2. Press **Make a short video** for a 9:16 video of the car''s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then **Download** it or schedule it on your Marketing page (Scheduled posts).

> Watch out: An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.

## Publish now

Customer service and fleet publish a car themselves; nothing has to be finished first.

1. Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press **Publish now**. With no rates yet it uses the suggested rates (similar cars, else the class defaults).
2. What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.
3. New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.

> Tip: A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.

## Calendar sync with Turo and other platforms

**Fleet** > **Cars** > **Calendar sync**: a car listed on Turo or Getaround must never be booked twice.

1. Turo has no calendar link: Turo''s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.
2. An email the reader cannot place waits as "Which car is this?": press **Which car is this?** and press the right car (best guesses first). It is remembered for that car''s next emails. If the dates or trip number are missing: **Add as a Turo trip** (choose the car, check the dates) or **Dismiss**. A trip whose email did not come: **Add a Turo trip** on the car.
3. Each Turo trip shows the guest''s name and phone when Turo''s email includes them. Contact a Turo guest only about their trip, never with promotions.
4. Turo cannot read our calendar: under "Block on Turo", block each CarmaCars booking on the car''s Turo calendar, then press **Done on Turo**. Dates that changed or a booking cancelled here show the dates to free on Turo.
5. Getaround, Google Calendar or another platform with a calendar (iCal) link: open **Add a calendar link**, choose the platform, paste it and press **Add the link**. Copy the car''s CarmaCars link for that platform with **Copy** and paste it into the platform''s calendar import.
6. A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.

### Add the photos and readings
A pickup or return recorded with the details later gives Fleet the task **Add the photos and readings for CC-...**. Open the booking and press **Add the check-in (or check-out) photos and readings**: the usual checklist opens without the ready check or the renter''s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.

## Bookings now

**Rentals** > **Bookings** opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as **Out (pickup not recorded)** left without a check-in: press **Mark picked up**, then add the photos, km and fuel from the task. A car overdue or due back today has **Returned** (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.

### The renter says the car is back

An urgent To do "The renter says the car is back" means the renter pressed **I''ve returned the car** on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter''s photos), then press **Confirm** (correct the odometer, fuel or time first if needed; the trip is completed) or **Deny** with the reason (the renter is told and the notices start again).

**Start a listing** takes the VIN from the car: **Scan the barcode** in the door frame or under the windshield, or **Photo of the VIN**.

**Add photos** on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with **Extra outside photos** or **Extra inside and detail photos**; drag the extras into their order in the review and press **Save the order**. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo''s edge is cut off by itself. **Cover the plate** opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press **Frame the outside photos again** (then check the plates again). A bad cut-out (a mirror missing, background left): press **Edit the cut-out**, erase or restore with the brush, move or size the car on the studio, then **Save as a new version**. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick **Use original colours** under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model''s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press **Apply showroom to this car**; **Listings** > **Apply showroom to every car** does every car. Under a photo, **Redo** makes it again and **Back to the original** puts back the version before. **Marketing photos** on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or **Mix: a different scene on each photo**, then **Make the marketing set**); the website''s photos stay as they are. **First photo** on a listing chooses what shows first on the site and in the Marketplace kit: **Plain car**, **With a model** (the image model''s car-show photo, a fully clothed adult model beside the car) or **Flyer** (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.
## One screen, many photos (release 28)

**Import photos from a Google Drive link** on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. **Listings** > **Import photos from Drive** reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.

Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter''s own photos join the same report; each photo shows who took it. On a car''s page, record **Pickup from owner** and **Return to owner** with photos: the owner sees them.

## Repair costs on a car

On a car''s page, **Kickbacks and repairs** lists its repair costs and the kickbacks partners paid on it. **Add a repair cost**: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.

## Parts for a car in a claim

Every claim has a parts list. **Our claims** > **Parts to find** lists every open claim, the ones with parts still to find first.

1. Open **Our claims** and the claim, then **Add parts**: write one part on each line.
2. Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. **Edit** a part to add its part number (searches get exact) or how many you need.
3. **Message to a supplier** holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.
4. Press **Add a quote** for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press **Choose** on the one to buy.
5. An Admin buys the part and marks it ordered. When it arrives, press **Mark received**.

## When a check stops the pickup or the return (release 33)
On the booking page, **What stops the pickup now** (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press **Ask an Admin to override the pickup** (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking''s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: **Ask to record a past trip** with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.

## Incident cards (release 34)
**Cars**, then **Incident cards**, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car''s page, **Incident card** prints that car; on the list, **Print all cars** prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.

## Government forms (release 35)
The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change.

## Odometer and fuel at every check-in and check-out

Every check-in and check-out on one screen asks for two photos besides the others:

1. **Photo of the dashboard**: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, "Odometer 45,210 km, fuel 3/4: correct?". Press **Yes, correct**, or **No, I will type it** and type the odometer and pick the fuel in eighths.
2. **Selfie in front of the car**: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.

At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking''s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car''s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.

## Change the car of a confirmed booking

A car with a problem before pickup? On the booking, press **Change the car**, choose a car free for the dates and say why. The price comes from the new car''s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.

## An accident reported by a renter

A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.
## Payments and calls (release 35)
Fleet takes payments on a booking''s **Money** tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.

Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and **Field jobs** > **Calls and texts** is your inbox. A car late back has **Returning now** on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.

The official ServiceOntario forms of each owner''s car are on the owner''s page and the car''s page, under **Government forms**. Open a form, press **Change a value**, choose the box, type the value and the reason, and **Save**: the form is made again as a new version, and the earlier versions stay under **Versions** with their downloads. **Back to the records** undoes a change. A form signed in ink or filed is never changed. **Make again** keeps the values changed by hand unless you tick **Discard the values changed by hand**. **Owners**, then **Government forms**, opens the forms'' mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under **Earlier mappings**. Only the boxes are filled: the form''s own text and layout never change. The owner signs each form on screen: the page shows **Owner''s signature** beside the form (who, when, the version) and **Download the print-ready form** has no signature on it. A value changed after signing shows **Changed since signed** and the owner is asked to sign again.

## Close ended trips

A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.

**Field jobs** > **Close ended trips**: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press **Close**. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has **Mark settled (released by expiry)**.

## The primary photo (release 43)

The first photo of a car is always its front exterior. When a car shows the flag **Primary photo is not exterior** on the Vehicles list, its best outside photo is not on the site yet: add or approve one. **Make the photos in the Gemini studio** on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked **AI generated**. A photo the check refuses three times stays off the site, flagged. Fleet also has the **Photo standard** card on Listings: each car''s photos at the standard, AI angles, flagged photos and last run, with **Redo this car now** and **Redo every car**. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.

## Field applicant calls (release 35)

Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. **Field applicant calls** on your home page lists the six slots and who took each one.

## Value and fuel on the car page (release 35)

**Cars** > the car > **Overview** > **Value and fuel**:

- **Canadian Black Book value** (with the date checked) or an **Estimated value (when no Black Book)**: renters on credit card coverage are checked against it. With neither, they go to staff review.
- **Tank (litres)** and **Fuel grade** (regular, premium or diesel; empty uses the class), or **Battery (kWh)** for an electric car. Empty uses the default in Program settings.

Press **Save**. Customer service sees the card; only Fleet and an Admin change it.

## Shifts, delivery and fuel (release 35)

- The shift board shows each field person''s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.
- You can approve new staff at the fourth onboarding step, or reject with a reason.
- Delivery is priced by distance from 1571 The Queensway, Unit D; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.
- An Admin can delete a car that has only test bookings; a car with a real booking stays.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

## A lead you handle on a call (release 37)

When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in **Settings** > **Sales**). Every call you handle adds the time again.

- Sales see **Being handled by** your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and **Next lead** skips it.
- Another customer service or Fleet person can still work it; their call or note takes the hold over.
- When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can **Release hold** earlier.
- A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.
- Nobody who has not finished onboarding holds a lead.

## Check-in and check-out on one screen (release 42)

**Start the check-in (pickup)** and **Start the check-out (return)** on the booking, and **Check in** or **Check out** on the To do list, open the same screen field staff use, made for a phone held in one hand:

1. Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.
2. What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car''s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.
3. Photos are one tap each: **Take this photo** always shows the next angle.
4. What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.
5. The button at the bottom says what is still needed (for example "Next: Odometer") and takes you to it. When everything is in, press **Hand over the keys** or **Complete the return**.

Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.

**Check in with photos already taken (from the gallery)** is still under the button, for a car that was photographed earlier.

## A late return is a choice (release 42)

A car that comes back after the grace period is never charged by itself. The booking shows **Late return** with how late the car was and five choices, each with what it costs:

1. **Charge as an extension**: every started day late at the booking''s daily rate, as an extension would have cost.
2. **Charge extra days**: you choose the days, from 1 up to the started days, at the daily rate.
3. **Charge the late return fee**: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).
4. **Charge a custom amount**: type the amount before tax and what it is for. The renter sees the reason.
5. **Waive it**: no charge, with the reason.

Press **Save the late return charge**. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.

Until someone chooses, nothing is charged for the late return and Fleet has the To do "Late return: choose the charge". Field staff can choose on the return screen as they complete the return.

> Good to know: A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do "Late return: approve the charge" and press **Approve as asked**, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.

## Every view generated from the car''s photos (release 47)

Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car''s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car''s record. On **Photo standard**, **Generated set** shows each car''s views made out of nine; **Redo this car now** makes them again.

## Picked up, deposit pending (release 48)
When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open **Let the car go with the deposit owed**, say why, and go on with the check-in. On a booking, **Record the pickup now** has the box **Deposit not taken yet: let the car go owing it, because**, and the check-in panel has **Deposit not taken: let the car go owing it**. The booking then shows **Deposit pending $X** everywhere. Each morning the renter''s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.

## Studio renders (release 48)

- Every car''s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.
- Renders go live by themselves. You get "Studio photos live" in your next digest: check the colour, wheels and trim, and that the side profile faces left.
- Something is off: open the car, **Studio photos**, then **Make again** or **Take off the site**.
- To render every published car now: **Listings**, **Photo standard**, **Render every published car**.
## Evidence for every fee (release 48)

Every fee is charged only with its evidence. On a booking''s Money tab, **Evidence for every fee** lists each fee with what it needs, what was found by itself and what is missing.

1. A fee that Needs evidence has a To do in the Fleet queue (titled "Field:" when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.
2. Press **Attach evidence** on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.
3. After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.
4. **Add a return charge**: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter''s). Add each actual cost with its receipt.

## Tracker events and pound flags (release 48)

On the **Fleet map**, below the map and the alerts. It shows once an Admin has turned Tracker events on.

**Tracker events** lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car''s owner are told by themselves; you do not need to message them about the event itself.

- A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses **Charge**; you do not.
- Harsh driving and a speed over the alert level are a heads-up only.
- A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.

**A car that leaves Ontario or Canada**: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.

**Pound flags**: a car parked at a known pound.

1. You get an urgent To do and alert. Open **Pound flags**: the lot''s phone and hours are on the row.
2. Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.
3. Press **Record the path** and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), **Recovered, nothing to charge**, or **Not a pound**. Write what happened in a sentence.

> Tip: Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.

**Pound lots** are listed below, read only. Tell an Admin when a lot''s phone or hours are wrong, or a pound is missing.

## One look: studio renders only (release 50)

Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos'' angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car''s record. **Photo standard** > **Studio grid** shows every car''s views side by side with **Live**, **Gate refused** or **Flagged** and why.

## Sign first, then cars

An owner''s cars move only once the owner has signed their agreement and each car''s Schedule A entry. On the owner''s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car''s tier and plate.

A confirmed booking whose pickup was never recorded shows as "Pickup not recorded, car presumed out": record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.

## Check-in visits (release 50)

A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.

1. Open **Checks** > **Check-in visits**. **Booked** comes first, then **Due**, **Overdue** (soft: a friendly call is fine) and **Done**. You get an email and a notice when a renter picks a time, and the morning of a visit.
2. Press **Do the visit**: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.
3. Press **Save the visit**. The reading and the tread go into the car''s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.
4. **Book a time for the renter** picks an office slot for them; **Skip this month** needs the reason; **Start a visit now** is for a renter who drops by.

On the booking page, **Check-in visits** shows the next one and turns them on for any rental, off for this one, or back to the rule.


## Log an expense from the receipt

**Maintenance** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose **My own money (pay me back)** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Ownership documents in bulk

**Fleet** > **Cars** > **Ownership documents**

1. Press **Choose the files** and pick every permit photo or PDF at once.
2. Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press **File it on this car**. The owner sees it in their portal under Documents and gets an email.
3. A file that matched no car waits under Waiting for a car: open the file, choose the car and press **File it on this car**, or set it aside with the reason. Fleet has a To do while any file waits.

## Add old photos
**Add old photos** (a tab beside **Check-in visits**: Fleet under **Checks**, customer service under its **Check-in visits** link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (`old_photos_days`), searchable by plate, car, renter or number. Choose **Check-in** or **Check-out** and pick many photos at once; they upload in the background and resume after a bad signal. **A pile of photos** groups a pile by the time each was taken (`old_photos_group_minutes`), reads the plate where it can, and suggests the check-in or check-out within `old_photos_match_hours` of it; one tap confirms a group. The photos show on the booking''s photo report as "added later by" the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.


> Tip: Every car list has a search box (make, model, year, plate or car ID) and a **Whose car** choice: company cars, one partner (01 Motors, Sauga City) or one owner.',
  '<p class="gd-p">You keep the cars moving: field jobs, daily checks, photo reviews after returns, and the listings with their duplicate check and plate covering. There is no commission for Fleet, but your help is credited on the booking (Helped by) and on your scorecard.</p><p class="gd-p">Your rail: Queue, Today, Field jobs, Field hours, Daily checks, Photo reviews, Calendar, Listings, Similar cars, Find a renter and Scorecard.</p><section class="gd-task" id="fleet-schedule-field-jobs" data-gd-task><h2 class="gd-h2">Schedule field jobs</h2><p class="gd-p">Every confirmed booking gets its handover (or delivery) and return (or pickup) jobs by itself, at the booking&#39;s times and place, and put on a shift: the shift covering its time, or that day&#39;s (see Shifts and who gets a job). The people on the shift share its jobs, least busy first. If an Admin chose one person for every job, that person gets it instead. You check and change them.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Jobs, next three days: each with its place, its shift, its field staff and whether they acknowledged it. &quot;Made from the booking&quot; marks the ones made by themselves; when the booking moves, they move too, unless you changed them.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Change a job with <b class="gd-ui">To a shift</b> (another shift), <b class="gd-ui">Assign</b> or <b class="gd-ui">Reassign</b> (a field person on a shift that day when the day has shifts, or an Admin), <b class="gd-ui">Move</b> (time and place) or <b class="gd-ui">Cancel</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Handovers and returns without a job (when the automatic jobs are off, or one was cancelled) are listed first: press <b class="gd-ui">Schedule</b>, the place filled in from the booking. On <b class="gd-ui">Check-ins and check-outs</b>, <b class="gd-ui">Unsorted photos</b> holds the photos taken with no booking chosen: tap them, choose the booking and press <b class="gd-ui">Put on the booking</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">An Admin turns the automatic jobs or the assignment off in Settings &gt; Program.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/fleet</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/565"><img src="/guides/img/va-fleet-02-field-jobs-desktop-8e721230.jpg" alt="" loading="lazy" decoding="async" width="1230" height="565"><span class="gd-pin" style="left:17.9%;top:51.3%" aria-hidden="true">1</span></div></div></figure></div><h3 class="gd-h3">Shifts in your Google Calendar</h3><p class="gd-p">On your <b class="gd-ui">Profile</b> (and at the bottom of <b class="gd-ui">Field jobs</b> for Fleet), <b class="gd-ui">Add to my calendar</b> gives you a private link: for Fleet, every field shift, 14 days back to 60 days ahead, who claimed it or Open, the tasks and a link to it; for everyone, the weekly townhall. Press <b class="gd-ui">Add to my calendar</b>, then <b class="gd-ui">Google Calendar</b> (or <b class="gd-ui">Apple Calendar</b> or <b class="gd-ui">Outlook</b>) and <b class="gd-ui">Add</b> in Google. Google refreshes it every few hours on its own. <b class="gd-ui">Regenerate link</b> stops the old link; <b class="gd-ui">Turn off</b> stops it.</p></section><section class="gd-task" id="fleet-shifts-and-who-gets-a-job" data-gd-task><h2 class="gd-h2">Shifts and who gets a job</h2><p class="gd-p">Field staff take their shifts from the schedule published by itself: every hour, up to 14 days ahead, from the shift template in Program settings (one shift of 10:00 to 17:00 for one person, every second day), only forward from the latest shift already published. A handover or return no shift covers gets a shift of its own (90 minutes either side). A job is given by itself only to a field person who passed the academy and holds a shift that day, and work lands only on days with shifts.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On <b class="gd-ui">Field jobs</b>, <b class="gd-ui">Shifts, next seven days</b> shows each day and how many people are on a shift, and each shift its jobs (<b class="gd-ui">Jobs on it</b>). A shift with jobs and nobody on it is marked; within 24 hours of its start you get an alert and a To do, once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Need more? Press <b class="gd-ui">Publish shifts</b>: the first day&#39;s start and end, how many people, and for how many days the same hours repeat. A shift you cancel is not published again. Field staff take them on their phones.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Add a person</b> puts someone on a shift and <b class="gd-ui">Remove</b> takes them off. A person who has not passed the academy cannot take shifts or be given a job.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A shift nobody claimed keeps its jobs: field staff see them when they look for shifts to claim, and the one who claims it gets them. A shift given up or swapped takes its jobs along; a cancelled shift sends them to another shift.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Work due on a day with no shifts moves to the day before when it is known in advance, or to the next day with shifts when it comes in on the day. The job shows its planned day and keeps the booking&#39;s real time; the renter&#39;s times never change. A booking whose handover or return falls on a day with no shifts shows a warning: cover it, or move the booking time.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Unassign</b> takes a job off its person and its shift; tick <b class="gd-ui">Tell them</b> only if they should know. The Admins can be given a job too (no shift needed).</div></li></ol></div></section><section class="gd-task" id="fleet-missing-check-ins-and-check-outs" data-gd-task><h2 class="gd-h2">Missing check-ins and check-outs</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Missing check-in and check-out</b> on Field jobs lists every past rental without its photos and readings (odometer, fuel, damage photos), closed bookings included.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Give to field staff</b> and choose the person: they add the photos and readings from their Today page.</div></li></ol></div></section><section class="gd-task" id="fleet-fleet-map" data-gd-task><h2 class="gd-h2">Fleet map</h2><p class="gd-p"><b class="gd-ui">Field jobs</b> &gt; <b class="gd-ui">Fleet map</b>, the same as the Admin&#39;s, in tabs: <b class="gd-ui">Cars</b> (the map and each car&#39;s state, Late in red), <b class="gd-ui">Alerts</b>, <b class="gd-ui">Trips</b> and <b class="gd-ui">Events</b>. Every staff member sees the cars&#39; positions: customer service, Sales and Finance open the same map from <b class="gd-ui">Find a car</b> (<b class="gd-ui">Car map</b>), read only, and field staff under <b class="gd-ui">Map</b>. Every car page and booking page shows <b class="gd-ui">Where the car is</b>: moving or parked, when it last reported and <b class="gd-ui">Open on the map</b>, or <b class="gd-ui">No tracker yet</b>. Only Admins and fleet staff press <b class="gd-ui">Seen</b> on an alert. Each owner sees where their own cars are, never the renter or the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press a car for its card: the booking and renter, due-back time, last report, odometer, fuel, tracker battery and the trip under way.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">An alert (speeding, left Ontario or the zone, still driving after the return time, low or unplugged tracker, not reporting) also comes to your bell and as an urgent phone alert. Call the renter, then press <b class="gd-ui">Seen</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A car still driving after its return time: call, send the late notice and offer a paid extension, as for any late return.</div></li></ol></div></section><section class="gd-task" id="fleet-field-hours" data-gd-task><h2 class="gd-h2">Field hours</h2><p class="gd-p">Field staff clock in and out on their phones. You see who is clocked in and every shift of the monthly pay period, and you fix what they cannot.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Field hours</b>. <b class="gd-ui">Clocked in now</b> lists who is on, since when. <b class="gd-ui">Earlier period</b> and <b class="gd-ui">Later period</b> move between pay periods.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Someone forgot to clock out: press <b class="gd-ui">Clock out for them</b>, set the time they finished and write the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Someone forgot to clock in, or a time is wrong: <b class="gd-ui">Add hours</b> enters a shift, <b class="gd-ui">Change</b> fixes one and <b class="gd-ui">Remove</b> takes one out. Each needs a reason; the change is kept in a log with what it was before.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Once an Admin approves the pay run of a period, its shifts are locked: ask the Admin. You see hours only, not rates or pay.</div></li></ol></div><h3 class="gd-h3">Where they clocked in</h3><p class="gd-p">The hours list shows where each person clocked in and out: a map link and the distance from the lot. A clock in or out over 500 m away, or with the location refused, is shown in bold with the reason the person wrote. Their location is asked only at those two moments, never in between.</p></section><section class="gd-task" id="fleet-daily-checks" data-gd-task><h2 class="gd-h2">Daily checks</h2><p class="gd-p">Twice a day: the opening check by 9:00 and the closing check by 18:00.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Daily checks</b> and choose <b class="gd-ui">Opening check</b> or <b class="gd-ui">Closing check</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each line shows what was found. Tick OK, or Problem with a note.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the opening check</b> (or <b class="gd-ui">Save the closing check</b>). You can save it again.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/checks</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/820"><img src="/guides/img/va-fleet-03-daily-checks-desktop-be06d6c0.jpg" alt="" loading="lazy" decoding="async" width="1230" height="820"><span class="gd-pin" style="left:6.5%;top:15.4%" aria-hidden="true">1</span><span class="gd-pin" style="left:44.7%;top:42%" aria-hidden="true">2</span><span class="gd-pin" style="left:64.2%;top:94%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-check-a-car-out-or-in" data-gd-task><h2 class="gd-h2">Check a car out or in</h2><p class="gd-p">Fleet, Sales and Customer service check cars out and in from the booking.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">On a confirmed booking press <b class="gd-ui">Check in (pickup)</b>; on a booking on rent, <b class="gd-ui">Check out (return)</b>. Today lists the ones due, each with its button.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The checklist field staff use opens: readings (km and fuel or charge), the photo set with the plate and the gauges, damage close-ups and both signatures.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Afterwards press <b class="gd-ui">Photo report</b>: times, Late by, kilometres, fuel, photos and the return charges. Fleet waives a charge with <b class="gd-ui">Waive</b> and a reason.</div></li></ol></div></section><section class="gd-task" id="fleet-check-in-or-out-for-a-field-person" data-gd-task><h2 class="gd-h2">Check in or out for a field person</h2><p class="gd-p">A field person sends you the photos and the selfie (for example on WhatsApp). You enter the check-in (pickup) or check-out (return) for them, and they keep the credit.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the booking. Under <b class="gd-ui">Check-in, check-out and signing</b> open <b class="gd-ui">Check in with photos already taken</b> (pickup) or <b class="gd-ui">Check out with photos already taken</b> (return).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Under <b class="gd-ui">Entering this for a field person</b> pick their name. The list shows active field staff only.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Upload the photos, the dashboard photo and the selfie they sent. Confirm or type the odometer and the fuel. Set the time the car was handed over or returned.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Check in on one screen</b> or <b class="gd-ui">Check out on one screen</b>. The report shows the field person as the one who did it and you as the one who entered it; they get a notice.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The usual gates still apply: the deposit, the renter&#39;s signature on the check-in report and the tracker. Only an Admin can go past the deposit or the signature, with a reason. A job assigned to another field person cannot be entered for someone else: reassign it first.</div></li></ol></div></section><section class="gd-task" id="fleet-photo-reviews-after-a-return" data-gd-task><h2 class="gd-h2">Photo reviews after a return</h2><p class="gd-p">After each return, the field photo set waits under <b class="gd-ui">Photo reviews</b>. Compare it with the pickup set. Press <b class="gd-ui">Review done</b>, or <b class="gd-ui">Ask for a re-shoot</b> if a photo is missing or unclear.</p></section><section class="gd-task" id="fleet-sign-the-deposit-review-in-time" data-gd-task><h2 class="gd-h2">Sign the deposit review in time</h2><p class="gd-p">Each returned car has a deposit review, and its deposit cannot go back until Fleet has signed. The To do gets the day the deposit is due back, and you get one notice a day for all of them.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Deposit reviews</b>, open the booking and compare the pickup and return photos. Press <b class="gd-ui">Sign</b> on each item.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Damage in the messages</b> shows the words of a text, call, email or chat since the pickup that mention damage. They hold the deposit until somebody checks them.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">It is not damage to charge: press <b class="gd-ui">Not damage to charge</b> and say why. It is damage: open an incident on the booking, which holds the deposit instead.</div></li></ol></div></section><section class="gd-task" id="fleet-similar-cars" data-gd-task><h2 class="gd-h2">Similar cars</h2><p class="gd-p">A possible duplicate never keeps a car off the site: it shows on the car&#39;s checklist until you decide. Only Same car takes it off.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Each flag shows the car, what it looks like (same VIN, plate, photo or specs) and the other car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Compare the permit, the plate and the photos.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Not a duplicate</b> with a note when they are different cars, or <b class="gd-ui">Same car</b> when they are.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/similar-cars</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/460"><img src="/guides/img/va-fleet-06-similar-cars-desktop-562b0382.jpg" alt="" loading="lazy" decoding="async" width="1230" height="460"><span class="gd-pin" style="left:23.6%;top:30.4%" aria-hidden="true">1</span><span class="gd-pin" style="left:94.8%;top:30.4%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="fleet-rates-and-kilometres" data-gd-task><h2 class="gd-h2">Rates and kilometres</h2><p class="gd-p">From a listing, press <b class="gd-ui">The car and its rates</b>, or open the car from Field jobs and its <b class="gd-ui">Rates &amp; fees</b> tab.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Type the rates an Admin set. Only the daily rate is needed; the others follow from it when empty. The weekend rate is a price per day for each day that starts on a Friday or Saturday.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Keep <b class="gd-ui">Use the defaults</b> for the kilometres, or choose <b class="gd-ui">Custom for this car</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Check What renters pay under the fields, then press <b class="gd-ui">Save the rates</b>. Rates, kilometres and deposit save together.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Price limits</b>, below: the lowest and highest daily rate the owner accepts, read only. Offers, promo codes and lead-time pricing stay between them; an Admin or the owner changes them, and only an Admin allows one booking outside them.</div></li></ol></div></section><section class="gd-task" id="fleet-listings-and-covering-plates" data-gd-task><h2 class="gd-h2">Listings and covering plates</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Listings</b>. A draft waiting shows Needs review. Open it.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The copy is written by itself (change a line only if you must: it is then kept). Check the photos: on each public photo, cover the plate or mark it not visible.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/listings</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/340"><img src="/guides/img/va-fleet-05-listings-desktop-d2672e0a.jpg" alt="" loading="lazy" decoding="async" width="1230" height="340"><span class="gd-pin" style="left:54.5%;top:49.1%" aria-hidden="true">1</span></div></div></figure></div><div class="gd-stepblock gd-stepblock--side"><div class="gd-stepcol"><ol class="gd-ol" start="3"><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The listing&#39;s Steps to go live says what is next: 1 Photos, 2 Cover plates, 3 Review, 4 Live on the site, each with its button. The plates are checked by themselves: a plate found is blurred (Covered automatically), a photo with none is marked No plate visible, and a photo the check is not sure of stays Plate not checked. <b class="gd-ui">Undo</b> on a photo takes an automatic decision back. To cover one yourself, press <b class="gd-ui">Cover the plate</b>: the editor opens under the photo; <b class="gd-ui">Suggest the plate</b> asks for the box. A photo filed under the wrong shot: <b class="gd-ui">Remove</b> under it on the Photos card, then take the right one.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Drag over a plate to draw a box; drag a box to move it, its corner to resize it.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Only a plate that is there is blurred, tight to the plate with a soft edge, so no character can be read (nothing is drawn on it; a car with no front plate gets no box there), then <b class="gd-ui">Save the covered photo</b>.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">No plate in the shot? <b class="gd-ui">No plate visible on this photo</b>.</div></li></ol></div><figure class="gd-fig gd-fig--phone"><div class="gd-phone"><div class="gd-imgwrap" style="aspect-ratio:390/776"><img src="/guides/img/admin-11-plate-editor-phone-95d5afd2.jpg" alt="" loading="lazy" decoding="async" width="390" height="776"><span class="gd-pin" style="left:52.6%;top:78.9%" aria-hidden="true">3</span><span class="gd-pin" style="left:50%;top:43.8%" aria-hidden="true">4</span><span class="gd-pin" style="left:61.5%;top:62.1%" aria-hidden="true">5</span><span class="gd-pin" style="left:43.1%;top:92.3%" aria-hidden="true">6</span></div></div></figure></div><p class="gd-p">A car whose page starts with an inside photo: open the car, then the <b class="gd-ui">Listing</b> tab. Under <b class="gd-ui">What each photo shows</b>, choose the view each photo shows. The side and front views come first.</p><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>The plate check never holds a car back: a photo whose plate is not checked stays private, and goes public by itself once it is covered or marked. The covered photo replaces the public one; the original is kept privately.</div></aside></section><section class="gd-task" id="fleet-missing-angles-and-short-videos" data-gd-task><h2 class="gd-h2">Missing angles and short videos</h2><p class="gd-p">On a listing, below First photo (Sales: in the Marketplace kit of the car).</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A required angle with no photo? Fleet and Sales press <b class="gd-ui">Make</b> and the angle (for example <b class="gd-ui">Make Rear</b>): the image model makes the view from the car&#39;s photos, within its free daily use. Check it is the same car, then <b class="gd-ui">Approve</b> or <b class="gd-ui">Reject</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Make a short video</b> for a 9:16 video of the car&#39;s approved photos with the price and the call to action. Keep the tab in front until it says Saved, then <b class="gd-ui">Download</b> it or schedule it on your Marketing page (Scheduled posts).</div></li></ol></div><aside class="gd-box gd-box--warn"><span class="gd-lbl">Watch out</span><div>An AI view shows on the site after the real photos, labelled AI view. It is never the cover and never damage or condition evidence. A real photo always replaces it.</div></aside></section><section class="gd-task" id="fleet-publish-now" data-gd-task><h2 class="gd-h2">Publish now</h2><p class="gd-p">Customer service and fleet publish a car themselves; nothing has to be finished first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the car from Listings or Field jobs. Its listing says why it is not on the site yet; press <b class="gd-ui">Publish now</b>. With no rates yet it uses the suggested rates (similar cars, else the class defaults).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is still open (paperwork, details, photos, No VIN yet for a car added by its plate, a possible duplicate) shows as warnings after Publish now and on the car. None of them stops publishing.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">New cars with their rates usually go on the site by themselves (Publish new cars automatically, on by default). A car taken off the site by staff waits for Publish now.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>A car not on the fleet insurance policy yet can be requested, offered and paid for, but never handed over until the insurer confirms it. Requests and offers for such a car show a warning.</div></aside></section><section class="gd-task" id="fleet-calendar-sync-with-turo-and-other-platforms" data-gd-task><h2 class="gd-h2">Calendar sync with Turo and other platforms</h2><p class="gd-p"><b class="gd-ui">Fleet</b> &gt; <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Calendar sync</b>: a car listed on Turo or Getaround must never be booked twice.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Turo has no calendar link: Turo&#39;s trip emails come in by themselves, find their car by themselves (Turo car number, plate, VIN, year, make, model, trim, colour, what earlier emails taught) and block it with the turnaround. Nothing to set up per car.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">An email the reader cannot place waits as &quot;Which car is this?&quot;: press <b class="gd-ui">Which car is this?</b> and press the right car (best guesses first). It is remembered for that car&#39;s next emails. If the dates or trip number are missing: <b class="gd-ui">Add as a Turo trip</b> (choose the car, check the dates) or <b class="gd-ui">Dismiss</b>. A trip whose email did not come: <b class="gd-ui">Add a Turo trip</b> on the car.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each Turo trip shows the guest&#39;s name and phone when Turo&#39;s email includes them. Contact a Turo guest only about their trip, never with promotions.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Turo cannot read our calendar: under &quot;Block on Turo&quot;, block each CarmaCars booking on the car&#39;s Turo calendar, then press <b class="gd-ui">Done on Turo</b>. Dates that changed or a booking cancelled here show the dates to free on Turo.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Getaround, Google Calendar or another platform with a calendar (iCal) link: open <b class="gd-ui">Add a calendar link</b>, choose the platform, paste it and press <b class="gd-ui">Add the link</b>. Copy the car&#39;s CarmaCars link for that platform with <b class="gd-ui">Copy</b> and paste it into the platform&#39;s calendar import.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">A double booking raises an urgent task for you and an email: move, swap or cancel one trip. A link that stops working raises a task after 3 failed reads: copy it from the platform again.</div></li></ol></div><h3 class="gd-h3">Add the photos and readings</h3><p class="gd-p">A pickup or return recorded with the details later gives Fleet the task <b class="gd-ui">Add the photos and readings for CC-...</b>. Open the booking and press <b class="gd-ui">Add the check-in (or check-out) photos and readings</b>: the usual checklist opens without the ready check or the renter&#39;s signature. Take the photos, the odometer, fuel, keys (and cleanliness at a return), sign and save. The task closes by itself; it cannot be closed by hand before.</p></section><section class="gd-task" id="fleet-bookings-now" data-gd-task><h2 class="gd-h2">Bookings now</h2><p class="gd-p"><b class="gd-ui">Rentals</b> &gt; <b class="gd-ui">Bookings</b> opens on Now for fleet and customer service: the cars out with their renter and due-back countdown, coming back today and tomorrow (overdue first, in red), going out in the next 72 hours with what is ready, the money due in 7 days and the free cars. It refreshes by itself every 30 seconds. A booking listed as <b class="gd-ui">Out (pickup not recorded)</b> left without a check-in: press <b class="gd-ui">Mark picked up</b>, then add the photos, km and fuel from the task. A car overdue or due back today has <b class="gd-ui">Returned</b> (here, on Today and at the top of the booking): give the return time (now, or earlier; lateness follows it) and the km and fuel if known. The overdue messages stop and the task for the photos is yours. The search above it finds any booking.</p><h3 class="gd-h3">The renter says the car is back</h3><p class="gd-p">An urgent To do &quot;The renter says the car is back&quot; means the renter pressed <b class="gd-ui">I&#39;ve returned the car</b> on an overdue booking. Their overdue notices are paused. Open the booking, check the car (place, tracker, the renter&#39;s photos), then press <b class="gd-ui">Confirm</b> (correct the odometer, fuel or time first if needed; the trip is completed) or <b class="gd-ui">Deny</b> with the reason (the renter is told and the notices start again).</p><p class="gd-p"><b class="gd-ui">Start a listing</b> takes the VIN from the car: <b class="gd-ui">Scan the barcode</b> in the door frame or under the windshield, or <b class="gd-ui">Photo of the VIN</b>.</p><p class="gd-p"><b class="gd-ui">Add photos</b> on a listing takes any number of photos at once, in any order: each is sorted to its shot. A photo that fits no shot goes in with <b class="gd-ui">Extra outside photos</b> or <b class="gd-ui">Extra inside and detail photos</b>; drag the extras into their order in the review and press <b class="gd-ui">Save the order</b>. 10 photos and one outside photo complete the listing. Outside photos are framed big on the studio floor with a shadow under the tyres; a watermark or caption at a photo&#39;s edge is cut off by itself. <b class="gd-ui">Cover the plate</b> opens with the plate box suggested: check it and save. A car small in the frame, or no model name behind it: press <b class="gd-ui">Frame the outside photos again</b> (then check the plates again). A bad cut-out (a mirror missing, background left): press <b class="gd-ui">Edit the cut-out</b>, erase or restore with the brush, move or size the car on the studio, then <b class="gd-ui">Save as a new version</b>. The version before is kept; if the car did not move, the plate check carries over. Every photo gets a light touch-up by itself; tick <b class="gd-ui">Use original colours</b> under a photo to make it again without it. Outside photos go in the CarmaCars showroom: a real photographed dealership room when one is stored (the car about 70% of the width, its wheels on the floor, a soft shadow and a faint reflection; no logo on a real wall), else the dark drawn showroom (the logo on the wall, the model&#39;s name behind the car on the cover). A cut-out that is not clean enough is never placed in a room: the real photo is used instead (its plate covered as usual), noted on the photo. A car still on the black studio: press <b class="gd-ui">Apply showroom to this car</b>; <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Apply showroom to every car</b> does every car. Under a photo, <b class="gd-ui">Redo</b> makes it again and <b class="gd-ui">Back to the original</b> puts back the version before. <b class="gd-ui">Marketing photos</b> on a listing makes copies in other scenes for Marketplace and social posts (choose a scene or <b class="gd-ui">Mix: a different scene on each photo</b>, then <b class="gd-ui">Make the marketing set</b>); the website&#39;s photos stay as they are. <b class="gd-ui">First photo</b> on a listing chooses what shows first on the site and in the Marketplace kit: <b class="gd-ui">Plain car</b>, <b class="gd-ui">With a model</b> (the image model&#39;s car-show photo, a fully clothed adult model beside the car) or <b class="gd-ui">Flyer</b> (the price a day from the live rates, the call to action and the logo on the cover). Switch any time; until the chosen one is made the plain cover shows.</p></section><section class="gd-task" id="fleet-one-screen-many-photos-release-28" data-gd-task><h2 class="gd-h2">One screen, many photos (release 28)</h2><p class="gd-p"><b class="gd-ui">Import photos from a Google Drive link</b> on a listing adds the photos of a public Drive folder to the car, sorted and processed like Add photos. <b class="gd-ui">Listings</b> &gt; <b class="gd-ui">Import photos from Drive</b> reads a whole folder of folders (one per make, then per car), proposes the car for each folder, and imports once you confirm the table. The page follows the import and ends with what was imported, skipped and failed, and why. The same Drive file is never added twice. Customer service can import into a car whose listing is already started; Fleet and Admin can start one.</p><p class="gd-p">Check-in and check-out are one screen on the booking page: the time, km, fuel, many photos at once (tag angles if you like) and a note. The renter&#39;s own photos join the same report; each photo shows who took it. On a car&#39;s page, record <b class="gd-ui">Pickup from owner</b> and <b class="gd-ui">Return to owner</b> with photos: the owner sees them.</p></section><section class="gd-task" id="fleet-repair-costs-on-a-car" data-gd-task><h2 class="gd-h2">Repair costs on a car</h2><p class="gd-p">On a car&#39;s page, <b class="gd-ui">Kickbacks and repairs</b> lists its repair costs and the kickbacks partners paid on it. <b class="gd-ui">Add a repair cost</b>: the date, the shop or another vendor, what was done, the amount and tax, who paid (CarmaCars, the owner or the insurer), the claim and a photo or PDF of the receipt.</p></section><section class="gd-task" id="fleet-parts-for-a-car-in-a-claim" data-gd-task><h2 class="gd-h2">Parts for a car in a claim</h2><p class="gd-p">Every claim has a parts list. <b class="gd-ui">Our claims</b> &gt; <b class="gd-ui">Parts to find</b> lists every open claim, the ones with parts still to find first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Our claims</b> and the claim, then <b class="gd-ui">Add parts</b>: write one part on each line.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each part shows searches for that car: Google, eBay, RockAuto, Amazon, used parts yards near Toronto and Alibaba. <b class="gd-ui">Edit</b> a part to add its part number (searches get exact) or how many you need.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Message to a supplier</b> holds one message with the car, its VIN and every part still to find. Copy it and send it yourself.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Add a quote</b> for each price you find: the price for one in Canadian dollars, shipping for all of them, the days to arrive and the link. The cheapest total comes first. Press <b class="gd-ui">Choose</b> on the one to buy.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">An Admin buys the part and marks it ordered. When it arrives, press <b class="gd-ui">Mark received</b>.</div></li></ol></div></section><section class="gd-task" id="fleet-when-a-check-stops-the-pickup-or-the-return-release-33" data-gd-task><h2 class="gd-h2">When a check stops the pickup or the return (release 33)</h2><p class="gd-p">On the booking page, <b class="gd-ui">What stops the pickup now</b> (or the return) lists each check that stops it, in plain words. When the trip must go ahead anyway, press <b class="gd-ui">Ask an Admin to override the pickup</b> (or the return), give the actual time, the km and fuel if you know them, and why. An Admin gets an alert and approves in one tap; the pickup (or the return) is then recorded with the time you entered, and the booking&#39;s history says who asked and who approved. You can cancel your request while it waits. A trip that happened and was never recorded: <b class="gd-ui">Ask to record a past trip</b> with both times; once an Admin approves, the booking lands in Returned so the deposit can be settled.</p></section><section class="gd-task" id="fleet-incident-cards-release-34" data-gd-task><h2 class="gd-h2">Incident cards (release 34)</h2><p class="gd-p"><b class="gd-ui">Cars</b>, then <b class="gd-ui">Incident cards</b>, prints the card for the visor or the glovebox: what to do in an accident or a breakdown, our support and roadside numbers, a QR code to report it in the app, and the fleet insurance slip. On a car&#39;s page, <b class="gd-ui">Incident card</b> prints that car; on the list, <b class="gd-ui">Print all cars</b> prints every car, two cards to a Letter page with crop marks. Laminate it and put one in each car. The insurance policy on the card is set by an Admin; until it is, the card tells the renter to ask for the slip. No price is ever printed on it.</p></section><section class="gd-task" id="fleet-government-forms-release-35" data-gd-task><h2 class="gd-h2">Government forms (release 35)</h2><p class="gd-p">The official ServiceOntario forms of each owner&#39;s car are on the owner&#39;s page and the car&#39;s page, under <b class="gd-ui">Government forms</b>. Open a form, press <b class="gd-ui">Change a value</b>, choose the box, type the value and the reason, and <b class="gd-ui">Save</b>: the form is made again as a new version, and the earlier versions stay under <b class="gd-ui">Versions</b> with their downloads. <b class="gd-ui">Back to the records</b> undoes a change. A form signed in ink or filed is never changed. <b class="gd-ui">Make again</b> keeps the values changed by hand unless you tick <b class="gd-ui">Discard the values changed by hand</b>. <b class="gd-ui">Owners</b>, then <b class="gd-ui">Government forms</b>, opens the forms&#39; mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under <b class="gd-ui">Earlier mappings</b>. Only the boxes are filled: the form&#39;s own text and layout never change.</p></section><section class="gd-task" id="fleet-odometer-and-fuel-at-every-check-in-and-check-out" data-gd-task><h2 class="gd-h2">Odometer and fuel at every check-in and check-out</h2><p class="gd-p">Every check-in and check-out on one screen asks for two photos besides the others:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Photo of the dashboard</b>: the odometer and the fuel gauge, from the camera roll or the camera. The site reads it and asks, for example, &quot;Odometer 45,210 km, fuel 3/4: correct?&quot;. Press <b class="gd-ui">Yes, correct</b>, or <b class="gd-ui">No, I will type it</b> and type the odometer and pick the fuel in eighths.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Selfie in front of the car</b>: taken now with the camera, never from the camera roll. A selfie without a fresh capture time is noted on the report for you to check; it never stops the check-in.</div></li></ol></div><p class="gd-p">At the return the site compares with the pickup: km driven, km over the included allowance and the fuel difference. The extra km (the booking&#39;s rate per km) are added to the booking by themselves. The fuel is prepared as a suggested line: the car&#39;s tank x the fuel missing x the local pump price of its grade x 1.25, plus the $20 refuelling fee (an electric car: battery kWh x the charge missing x $0.40, plus the fee). You and Finance confirm it on the deposit review; no card is charged by it. The photo report shows both dashboard photos side by side with the readings and these charges.</p></section><section class="gd-task" id="fleet-change-the-car-of-a-confirmed-booking" data-gd-task><h2 class="gd-h2">Change the car of a confirmed booking</h2><p class="gd-p">A car with a problem before pickup? On the booking, press <b class="gd-ui">Change the car</b>, choose a car free for the dates and say why. The price comes from the new car&#39;s rate sheet; more to pay is left open for the renter, less becomes a refund for approval. The jobs move to the new car and the renter gets one email.</p></section><section class="gd-task" id="fleet-an-accident-reported-by-a-renter" data-gd-task><h2 class="gd-h2">An accident reported by a renter</h2><p class="gd-p">A renter can report an accident from the accident card on their booking. It opens the incident with its first-response steps and your To do, and sends you an urgent alert (on duty) and to Admins: what happened, where, the photos and videos, the other party, the police report number, whether anyone is hurt and whether the car can be driven. Call the renter at once; a car that cannot be driven is already out of service with its calendar blocked.</p></section><section class="gd-task" id="fleet-payments-and-calls-release-35" data-gd-task><h2 class="gd-h2">Payments and calls (release 35)</h2><p class="gd-p">Fleet takes payments on a booking&#39;s <b class="gd-ui">Money</b> tab: text or email a pay link, charge the saved card when the renter agreed, hold the deposit, or record cash or an e-Transfer received (within your single limit; Finance gets a To do to check it). Refunds, captures and voids stay with Finance and the Admins.</p><p class="gd-p">Calls and texts about pickups, returns, deliveries and cars on rent come to Fleet first: the caller pop-up shows them, and <b class="gd-ui">Field jobs</b> &gt; <b class="gd-ui">Calls and texts</b> is your inbox. A car late back has <b class="gd-ui">Returning now</b> on its late panel: press it when the renter says they are on the way, and they get no more overdue reminders for that return time.</p><p class="gd-p">The official ServiceOntario forms of each owner&#39;s car are on the owner&#39;s page and the car&#39;s page, under <b class="gd-ui">Government forms</b>. Open a form, press <b class="gd-ui">Change a value</b>, choose the box, type the value and the reason, and <b class="gd-ui">Save</b>: the form is made again as a new version, and the earlier versions stay under <b class="gd-ui">Versions</b> with their downloads. <b class="gd-ui">Back to the records</b> undoes a change. A form signed in ink or filed is never changed. <b class="gd-ui">Make again</b> keeps the values changed by hand unless you tick <b class="gd-ui">Discard the values changed by hand</b>. <b class="gd-ui">Owners</b>, then <b class="gd-ui">Government forms</b>, opens the forms&#39; mapping (which value goes in which box): preview it on a sample car, write what you changed and save; every save is kept under <b class="gd-ui">Earlier mappings</b>. Only the boxes are filled: the form&#39;s own text and layout never change. The owner signs each form on screen: the page shows <b class="gd-ui">Owner&#39;s signature</b> beside the form (who, when, the version) and <b class="gd-ui">Download the print-ready form</b> has no signature on it. A value changed after signing shows <b class="gd-ui">Changed since signed</b> and the owner is asked to sign again.</p></section><section class="gd-task" id="fleet-close-ended-trips" data-gd-task><h2 class="gd-h2">Close ended trips</h2><p class="gd-p">A back-dated close sends the renter no email or text. Fleet gets a To do when a trip is still open 2 hours after its return time, and the morning digest lists how many are open.</p><p class="gd-p"><b class="gd-ui">Field jobs</b> &gt; <b class="gd-ui">Close ended trips</b>: tick the trips that ended and were never closed, mark them returned on time or late (with the time), choose the deposit decision (deduct the balance owed, deduct the late fee, or release in full) and press <b class="gd-ui">Close</b>. An expired card hold is settled by expiry at once. An Admin presses Release for the rest. On a booking, an expired hold after the return has <b class="gd-ui">Mark settled (released by expiry)</b>.</p></section><section class="gd-task" id="fleet-the-primary-photo-release-43" data-gd-task><h2 class="gd-h2">The primary photo (release 43)</h2><p class="gd-p">The first photo of a car is always its front exterior. When a car shows the flag <b class="gd-ui">Primary photo is not exterior</b> on the Vehicles list, its best outside photo is not on the site yet: add or approve one. <b class="gd-ui">Make the photos in the Gemini studio</b> on the car page makes every photo of the car again from its original with Gemini (the background replaced by the showroom, inside photos cleaned up and sharp, a plate blurred only where the car has one, tight to the plate) and generates the angles the car has no photo of, marked <b class="gd-ui">AI generated</b>. A photo the check refuses three times stays off the site, flagged. Fleet also has the <b class="gd-ui">Photo standard</b> card on Listings: each car&#39;s photos at the standard, AI angles, flagged photos and last run, with <b class="gd-ui">Redo this car now</b> and <b class="gd-ui">Redo every car</b>. The whole fleet is brought to the standard by itself every 5 minutes, newest listed cars first.</p></section><section class="gd-task" id="fleet-field-applicant-calls-release-35" data-gd-task><h2 class="gd-h2">Field applicant calls (release 35)</h2><p class="gd-p">Field applicants who pass the AI interview book a 10-minute interview date in the hour before the weekly townhall. <b class="gd-ui">Field applicant calls</b> on your home page lists the six slots and who took each one.</p></section><section class="gd-task" id="fleet-value-and-fuel-on-the-car-page-release-35" data-gd-task><h2 class="gd-h2">Value and fuel on the car page (release 35)</h2><p class="gd-p"><b class="gd-ui">Cars</b> &gt; the car &gt; <b class="gd-ui">Overview</b> &gt; <b class="gd-ui">Value and fuel</b>:</p><ul class="gd-ul"><li><b class="gd-ui">Canadian Black Book value</b> (with the date checked) or an <b class="gd-ui">Estimated value (when no Black Book)</b>: renters on credit card coverage are checked against it. With neither, they go to staff review.</li><li><b class="gd-ui">Tank (litres)</b> and <b class="gd-ui">Fuel grade</b> (regular, premium or diesel; empty uses the class), or <b class="gd-ui">Battery (kWh)</b> for an electric car. Empty uses the default in Program settings.</li></ul><p class="gd-p">Press <b class="gd-ui">Save</b>. Customer service sees the card; only Fleet and an Admin change it.</p></section><section class="gd-task" id="fleet-shifts-delivery-and-fuel-release-35" data-gd-task><h2 class="gd-h2">Shifts, delivery and fuel (release 35)</h2><ul class="gd-ul"><li>The shift board shows each field person&#39;s availability, the standing weekly shifts, who is under the minimum, and for each slot the people to ask. A shift nobody claimed 48 hours ahead alerts you.</li><li>You can approve new staff at the fourth onboarding step, or reject with a reason.</li><li>Delivery is priced by distance from 1571 The Queensway, Unit D; the fuel line at the return is a suggestion from the tank and the pump price for you to check on the deposit review.</li><li>An Admin can delete a car that has only test bookings; a car with a real booking stays.</li></ul></section><section class="gd-task" id="fleet-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="fleet-a-lead-you-handle-on-a-call-release-37" data-gd-task><h2 class="gd-h2">A lead you handle on a call (release 37)</h2><p class="gd-p">When you answer or place a call with a lead, add a note on it, or create it from a call, the lead is yours for a limited time (15 minutes, as a Sales claim; an Admin can change it in <b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Sales</b>). Every call you handle adds the time again.</p><ul class="gd-ul"><li>Sales see <b class="gd-ui">Being handled by</b> your first name and your function with the time, on the lead and in every list. They cannot claim it, call, text or email it, or set an outcome meanwhile, and <b class="gd-ui">Next lead</b> skips it.</li><li>Another customer service or Fleet person can still work it; their call or note takes the hold over.</li><li>When it ends, the lead goes back to the salesperson who had a claim on it or who brought it, else to the open list. An Admin can <b class="gd-ui">Release hold</b> earlier.</li><li>A booking made from the lead is credited as always: customer service and Fleet get no sales commission for it.</li><li>Nobody who has not finished onboarding holds a lead.</li></ul></section><section class="gd-task" id="fleet-check-in-and-check-out-on-one-screen-release-42" data-gd-task><h2 class="gd-h2">Check-in and check-out on one screen (release 42)</h2><p class="gd-p"><b class="gd-ui">Start the check-in (pickup)</b> and <b class="gd-ui">Start the check-out (return)</b> on the booking, and <b class="gd-ui">Check in</b> or <b class="gd-ui">Check out</b> on the To do list, open the same screen field staff use, made for a phone held in one hand:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Every part is on one page in the order you do it, with a green tick once it is complete: the ready check, the renter, licence and card (one tap each), the odometer, fuel and keys, the photos, damage, the tracker, then the signatures.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">What is known is filled in: the odometer and fuel from the Tracker when it reported in the last 30 minutes (else from the car&#39;s last report), the keys, and Standard for the cleanliness of a return. Check each against the car and change what differs.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Photos are one tap each: <b class="gd-ui">Take this photo</b> always shows the next angle.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">What is optional is folded away: new damage, a note, belongings, a renter who is not there or will not sign.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">The button at the bottom says what is still needed (for example &quot;Next: Odometer&quot;) and takes you to it. When everything is in, press <b class="gd-ui">Hand over the keys</b> or <b class="gd-ui">Complete the return</b>.</div></li></ol></div><p class="gd-p">Nothing was dropped: the condition report still needs every photo, the readings and the signatures, and the database refuses a handover with anything missing. Leave the page and come back: your answers and photos are still there.</p><p class="gd-p"><b class="gd-ui">Check in with photos already taken (from the gallery)</b> is still under the button, for a car that was photographed earlier.</p></section><section class="gd-task" id="fleet-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside></section><section class="gd-task" id="fleet-every-view-generated-from-the-car-s-photos-release-47" data-gd-task><h2 class="gd-h2">Every view generated from the car&#39;s photos (release 47)</h2><p class="gd-p">Every car now shows nine views generated by Gemini (in the order of the sample photos: front three-quarter first, then side, rear three-quarter, front, rear, dashboard, front seats, rear seats, trunk), made from the car&#39;s own photos, the sample view of the angle and the stock photo of the model, then cut out on the dealership background. A car with no listing photo of that side uses its check-in and check-out photos as references (never shown on the site). A view the check refuses three times is flagged (release 50: only views that passed are on the site). The real photos stay on the car&#39;s record. On <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Generated set</b> shows each car&#39;s views made out of nine; <b class="gd-ui">Redo this car now</b> makes them again.</p></section><section class="gd-task" id="fleet-picked-up-deposit-pending-release-48" data-gd-task><h2 class="gd-h2">Picked up, deposit pending (release 48)</h2><p class="gd-p">When the renter cannot place the deposit hold at the pickup (the card is declined, the bank wants a call) and the car must go, you can let it go with the deposit owed. On the job, under the deposit line, open <b class="gd-ui">Let the car go with the deposit owed</b>, say why, and go on with the check-in. On a booking, <b class="gd-ui">Record the pickup now</b> has the box <b class="gd-ui">Deposit not taken yet: let the car go owing it, because</b>, and the check-in panel has <b class="gd-ui">Deposit not taken: let the car go owing it</b>. The booking then shows <b class="gd-ui">Deposit pending $X</b> everywhere. Each morning the renter&#39;s saved card is tried once; if that fails, the renter gets the deposit link by text (or email). After 48 hours an Admin gets a To do. You do nothing more: once the deposit is taken the chip changes by itself.</p></section><section class="gd-task" id="fleet-studio-renders-release-48" data-gd-task><h2 class="gd-h2">Studio renders (release 48)</h2><ul class="gd-ul"><li>Every car&#39;s first photos are studio views made from its own photos, the front three-quarter first. Its real outside photos come after them, cut out on the same background.</li><li>Renders go live by themselves. You get &quot;Studio photos live&quot; in your next digest: check the colour, wheels and trim, and that the side profile faces left.</li><li>Something is off: open the car, <b class="gd-ui">Studio photos</b>, then <b class="gd-ui">Make again</b> or <b class="gd-ui">Take off the site</b>.</li><li>To render every published car now: <b class="gd-ui">Listings</b>, <b class="gd-ui">Photo standard</b>, <b class="gd-ui">Render every published car</b>.</li></ul></section><section class="gd-task" id="fleet-evidence-for-every-fee-release-48" data-gd-task><h2 class="gd-h2">Evidence for every fee (release 48)</h2><p class="gd-p">Every fee is charged only with its evidence. On a booking&#39;s Money tab, <b class="gd-ui">Evidence for every fee</b> lists each fee with what it needs, what was found by itself and what is missing.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee that Needs evidence has a To do in the Fleet queue (titled &quot;Field:&quot; when the field staff capture it) saying exactly what to take: the guided cleanliness photos and description, a damage close-up, photos of where the car was left, a receipt.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Attach evidence</b> on the line, choose what it is and add the photo or PDF (or a note). It is checked again at once; the To do closes by itself.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">After a return the car is available again at once. It goes to cleaning only when the return report says it needs cleaning (Cleaning, Heavy, Pet or Smoking), until its detail job is done. The return checklist does not complete a return that is not clean without 3 guided photos and a description. The smoking or cleaning fee it drafts waits for your review of the return, then Finance.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Add a return charge</b>: non-return, improper return, theft recovery, a flat tire or a roadside call-out (cost plus $50; not for a mechanical fault that is not the renter&#39;s). Add each actual cost with its receipt.</div></li></ol></div></section><section class="gd-task" id="fleet-tracker-events-and-pound-flags-release-48" data-gd-task><h2 class="gd-h2">Tracker events and pound flags (release 48)</h2><p class="gd-p">On the <b class="gd-ui">Fleet map</b>, below the map and the alerts. It shows once an Admin has turned Tracker events on.</p><p class="gd-p"><b class="gd-ui">Tracker events</b> lists each event with its evidence: when, the car and booking, the speed and the map point, the charge and the clause, and who was told. One event per car, kind and 30 minutes. The renter and the car&#39;s owner are told by themselves; you do not need to message them about the event itself.</p><ul class="gd-ul"><li>A speeding record over 180, 220 or 300 km/h carries one charge, at the highest limit reached in the event. An Admin or Finance presses <b class="gd-ui">Charge</b>; you do not.</li><li>Harsh driving and a speed over the alert level are a heads-up only.</li><li>A Tracker unplugged or tampered with, or a car outside Ontario: call the renter.</li></ul><p class="gd-p"><b class="gd-ui">A car that leaves Ontario or Canada</b>: you get an alert, an email and a text at once. Call the renter. For Canada there is an urgent To do: leaving Canada needs written approval, so with no approval and no answer, tell an Admin.</p><p class="gd-p"><b class="gd-ui">Pound flags</b>: a car parked at a known pound.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">You get an urgent To do and alert. Open <b class="gd-ui">Pound flags</b>: the lot&#39;s phone and hours are on the row.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Call the lot to confirm the car is there and what releases it. Call the renter. Keep every receipt.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Record the path</b> and choose: the non-return charge with the costs, the theft recovery charge with the costs (add the police report number), <b class="gd-ui">Recovered, nothing to charge</b>, or <b class="gd-ui">Not a pound</b>. Write what happened in a sentence.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Not sure which charge applies? Non-return is for a car not back after the final late notice. Theft recovery is for a car stolen, or recovered by the police or a repossession. Ask an Admin when it is neither.</div></aside><p class="gd-p"><b class="gd-ui">Pound lots</b> are listed below, read only. Tell an Admin when a lot&#39;s phone or hours are wrong, or a pound is missing.</p></section><section class="gd-task" id="fleet-one-look-studio-renders-only-release-50" data-gd-task><h2 class="gd-h2">One look: studio renders only (release 50)</h2><p class="gd-p">Once a car has a studio view that passed, the site shows its studio views: each car is cut out and put on the same dealership background with the CarmaCars sign, one image exactly the same for every view of every car. The views are the sample photos&#39; angles in the same order (front three-quarter, side, rear three-quarter, front, rear, dashboard, seats, wheel); a view the car has no photo of is made by Gemini from its other photos. Its real outside photos follow, cut out the same way. Where the home page, a hero or a sample card showed a sample car, a real car takes its place only as a cutout, never its full photo. A car with none yet shows its photos as before. Its own photos stay on the car&#39;s record. <b class="gd-ui">Photo standard</b> &gt; <b class="gd-ui">Studio grid</b> shows every car&#39;s views side by side with <b class="gd-ui">Live</b>, <b class="gd-ui">Gate refused</b> or <b class="gd-ui">Flagged</b> and why.</p></section><section class="gd-task" id="fleet-sign-first-then-cars" data-gd-task><h2 class="gd-h2">Sign first, then cars</h2><p class="gd-p">An owner&#39;s cars move only once the owner has signed their agreement and each car&#39;s Schedule A entry. On the owner&#39;s page, Agreements before cars lists what is missing and who it waits on; Send reminder emails the owner with the in-app notice and the push. A fleet supplier can add cars from a list of VINs too, with each car&#39;s tier and plate.</p><p class="gd-p">A confirmed booking whose pickup was never recorded shows as &quot;Pickup not recorded, car presumed out&quot;: record the handover (or the return, or a no-show) from the booking. Until then the car takes no new offer.</p></section><section class="gd-task" id="fleet-check-in-visits-release-50" data-gd-task><h2 class="gd-h2">Check-in visits (release 50)</h2><p class="gd-p">A renter on a long rental (28 days or more, a long-term weekly rental, or a rideshare driver) is asked to bring the car in about once a month. It is a suggestion, never a requirement and never a fee.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Checks</b> &gt; <b class="gd-ui">Check-in visits</b>. <b class="gd-ui">Booked</b> comes first, then <b class="gd-ui">Due</b>, <b class="gd-ui">Overdue</b> (soft: a friendly call is fine) and <b class="gd-ui">Done</b>. You get an email and a notice when a renter picks a time, and the morning of a visit.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Do the visit</b>: take the five photos (front, rear, left side, right side, odometer), type the odometer, say whether there is new damage (where and what), the tire tread in mm, whether the fluids look right and any warning light, and notes.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Save the visit</b>. The reading and the tread go into the car&#39;s maintenance, which shows the next service due. Anything to look after (a service due, tread under 3 mm, fluids, a warning light) becomes a Fleet To do; damage is logged on the Damage tab with an Admin To do.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Book a time for the renter</b> picks an office slot for them; <b class="gd-ui">Skip this month</b> needs the reason; <b class="gd-ui">Start a visit now</b> is for a renter who drops by.</div></li></ol></div><p class="gd-p">On the booking page, <b class="gd-ui">Check-in visits</b> shows the next one and turns them on for any rental, off for this one, or back to the rule.</p></section><section class="gd-task" id="fleet-log-an-expense-from-the-receipt" data-gd-task><h2 class="gd-h2">Log an expense from the receipt</h2><p class="gd-p"><b class="gd-ui">Maintenance</b> &gt; <b class="gd-ui">Expenses</b>, on a phone or a computer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Take a photo</b> (or <b class="gd-ui">Upload photos</b>). Add more photos of the same receipt if it is long.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Who pays: the car&#39;s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose <b class="gd-ui">My own money (pay me back)</b> to be paid back.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save</b>. The expense is listed under Logged from receipts, with its photos.</div></li></ol></div></section><section class="gd-task" id="fleet-ownership-documents-in-bulk" data-gd-task><h2 class="gd-h2">Ownership documents in bulk</h2><p class="gd-p"><b class="gd-ui">Fleet</b> &gt; <b class="gd-ui">Cars</b> &gt; <b class="gd-ui">Ownership documents</b></p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Choose the files</b> and pick every permit photo or PDF at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each file is read for its VIN and plate and filed on the car with that VIN. A file whose plate matches a car but whose VIN does not waits below with that car chosen: check it and press <b class="gd-ui">File it on this car</b>. The owner sees it in their portal under Documents and gets an email.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A file that matched no car waits under Waiting for a car: open the file, choose the car and press <b class="gd-ui">File it on this car</b>, or set it aside with the reason. Fleet has a To do while any file waits.</div></li></ol></div></section><section class="gd-task" id="fleet-add-old-photos" data-gd-task><h2 class="gd-h2">Add old photos</h2><p class="gd-p"><b class="gd-ui">Add old photos</b> (a tab beside <b class="gd-ui">Check-in visits</b>: Fleet under <b class="gd-ui">Checks</b>, customer service under its <b class="gd-ui">Check-in visits</b> link) puts photos of an earlier check-in or check-out on its booking: every booking picked up or returned in the last 60 days (<span class="gd-url">old_photos_days</span>), searchable by plate, car, renter or number. Choose <b class="gd-ui">Check-in</b> or <b class="gd-ui">Check-out</b> and pick many photos at once; they upload in the background and resume after a bad signal. <b class="gd-ui">A pile of photos</b> groups a pile by the time each was taken (<span class="gd-url">old_photos_group_minutes</span>), reads the plate where it can, and suggests the check-in or check-out within <span class="gd-url">old_photos_match_hours</span> of it; one tap confirms a group. The photos show on the booking&#39;s photo report as &quot;added later by&quot; the person, with the time they were taken. No email or text goes to the renter or the owner, and the booking does not change.</p><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Every car list has a search box (make, model, year, plate or car ID) and a <b class="gd-ui">Whose car</b> choice: company cars, one partner (01 Motors, Sauga City) or one owner.</div></aside></section>');
-- GUIDES 7688 END
