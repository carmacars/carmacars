-- REQ-1231, REQ-1230 (the owner Dec 26): "If the agents are running into blocks, then I should be finding out about this so that we
-- can fix it, right?" A sweep with places that did not work closed as finished with nothing found, the note of what the page showed was
-- thrown away, and nobody heard. Three cities had also rebuilt their sites, so our stored links were dead (read in a browser Dec 26).

-- 1. the pages as they are now, and what each search asks for
update program_settings s set deposit_review_ticket_places = (
  select jsonb_agg(case when n.v is null then x.pl else x.pl || n.v end order by x.o)
    from jsonb_array_elements(s.deposit_review_ticket_places) with ordinality x(pl, o)
    left join (values
      ('milton', '{"url": "https://www.milton.ca/parking-transportation/parking/pay-or-dispute-a-ticket/", "lookup_url": "https://portal.gtechna.com/userportal/milton/ticketSearch1.xhtml", "lookup": "number", "lookup_note": "The search asks for the ticket number (read Dec 26)"}'::jsonb),
      ('oshawa', '{"url": "https://www.oshawa.ca/city-hall/tickets-and-fines/", "lookup_url": "https://portal.gtechna.com/userportal/oshawa/ticketSearch1.xhtml", "lookup": "number", "lookup_note": "The search asks for the ticket number (read Dec 26)"}'),
      ('burlington', '{"url": "https://www.burlington.ca/roads-parking-and-traffic/parking/pay-or-appeal-a-parking-ticket/", "lookup_url": "https://bylaw.burlington.ca/tickets/", "lookup": "number", "lookup_note": "The search asks for the penalty notice number and the plate, both (read Dec 26)"}'),
      ('peel_cameras', '{"url": "https://www.brampton.ca/EN/residents/Court-Services/Provincial-Offences-Act/Pages/Ticket-Payments.aspx", "lookup": "number", "lookup_note": "The notice is mailed and paid at the Provincial Offences office with its number (read Dec 26)"}'),
      ('richmond_hill', '{"url": "https://www.richmondhill.ca/roads-parking/parking/pay-ticketpenalty-notice/", "lookup_url": "https://richmondhill.aimsparking.com/tickets/", "lookup_note": "A robot check stands before the search (seen Dec 26): record blocked, never try to pass it"}'),
      ('toronto', '{"lookup_note": "The search opens with terms to accept and a robot check (seen Dec 26): record blocked, never accept or pass them"}')) n(k, v) on n.k = x.pl ->> 'key')
 where jsonb_typeof(s.deposit_review_ticket_places) = 'array' and jsonb_array_length(s.deposit_review_ticket_places) > 0;

-- 2. a notice to the Admins once for each new state, closed by itself when it no longer holds
create function app.ticket_watch_todo(p_type text, p_key text, p_title text, p_detail text) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  update tasks set status = 'done', completed_at = now(), completion_note = 'No longer the case.'
   where task_type = p_type and status in ('open', 'in_progress', 'waiting') and dedupe_key is distinct from p_type || ':' || p_key;
  -- the same thing is said once: an Admin who closed it is not told again
  if p_key is null or exists (select 1 from tasks where task_type = p_type and dedupe_key = p_type || ':' || p_key) then return; end if;
  perform app.raise_task(p_type => p_type, p_queue => 'admin', p_title => left(p_title, 200), p_detail => left(p_detail, 2000), p_priority => 'high', p_dedupe => p_type || ':' || p_key);
end $$;

-- 3. every hour: the 407 trips we do not have, and a ticket check that stopped half way
create function app.ticket_watch(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_last date;
  v_trips integer;
  v_held integer;
  w deposit_review_sweeps;
  v_left text;
begin
  v_last := app.tolls_checked_until();   -- 7830
  select count(*) into v_trips from bookings b where b.status in ('returned', 'closed', 'on_rent') and not coalesce(b.is_test, false)
     and app.local_date(coalesce(b.checked_in_at, b.return_at)) > v_last;
  select count(*) into v_held from bookings b join deposits d on d.booking_id = b.id and d.status in ('held', 'captured') and d.amount_cents - d.applied_cents - d.released_cents > 0
   where b.status in ('returned', 'closed') and not coalesce(b.is_test, false) and app.local_date(coalesce(b.checked_in_at, b.return_at)) > v_last;
  -- a bill comes monthly: 35 days without a check while cars were out means a statement is missing; ten when a deposit waits for it
  perform app.ticket_watch_todo('toll_statement_missing',
    case when v_last is not null and app.local_date(p_now) - v_last > case when v_held > 0 then 10 else 35 end and v_trips > 0 then to_char(v_last, 'YYYY-MM-DD') end,
    format('407 tolls are not checked after %s', to_char(v_last, 'FMMonth FMDD')),
    format('407 trips are on file up to %s. %s rentals ended after it, so their tolls are not billed, and %s deposits wait for them. Download the newer statements from the 407 account and give them to Read a notice (Money > Tolls and tickets): the trips are then matched and billed without another step. This closes when newer trips are on file.',
           to_char(v_last, 'FMMonth FMDD, YYYY'), v_trips, v_held));

  select * into w from deposit_review_sweeps order by run_on desc, created_at desc limit 1;
  if w.id is not null and exists (select 1 from tasks k where k.task_type = 'deposit_review_sweep' and k.status in ('open', 'in_progress', 'waiting')) then
    select string_agg(distinct q.place ->> 'name', ', ') into v_left from app.ticket_sweep_pairs(w.id) q where not q.checked and q.lookup in ('plate', 'unknown');
  end if;
  perform app.ticket_watch_todo('ticket_sweep_stuck',
    case when v_left is not null and w.created_at < p_now - interval '20 hours' then to_char(w.run_on, 'YYYY-MM-DD') end,
    format('The ticket check of %s did not finish', to_char(w.run_on, 'FMMonth FMDD')),
    format('Not checked yet: %s. The Finance agent stopped before the end (Admin > Agents shows its last run). Its To do stays open. This closes when the check is finished or the next one starts.', v_left));
end $$;

-- 4. the end of a sweep says what was not checked, first
create or replace function app.ticket_sweep_close(p_sweep uuid, p_user uuid) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  w deposit_review_sweeps;
  v_note text;
  v_read timestamptz;
  v_blocked text;
  v_keys text;
  v_why text;
begin
  select * into w from deposit_review_sweeps where id = p_sweep;
  select max(r.created_at) into v_read from toll_notice_reads r where r.authority like '407%' and r.discarded_at is null;
  select string_agg(x.v ->> 'name', ', ' order by x.v ->> 'name'), string_agg(x.k, ',' order by x.k),
         string_agg(format('%s: %s', x.v ->> 'name', coalesce(x.v ->> 'note', 'the page did not work')), E'\n' order by x.v ->> 'name')
    into v_blocked, v_keys, v_why
    from jsonb_each(w.place_results) x(k, v) where x.v ->> 'result' = 'blocked';
  select concat_ws(' ',
      'NOT COMPLETE. Not checked, the page did not work, tried again on the next sweep: ' || v_blocked || '.',
      'Searched by plate: ' || coalesce((select string_agg((x.v ->> 'name') || case when jsonb_array_length(x.v -> 'tickets') > 0 then ' (' || jsonb_array_length(x.v -> 'tickets') || ' found)' else ' (nothing)' end, ', ' order by x.v ->> 'name')
         from jsonb_each(w.place_results) x(k, v) where x.v ->> 'result' in ('none_found', 'ticket')), 'none') || '.',
      'Not searchable by plate, so only the mailed notice shows a ticket: ' || (select string_agg(x ->> 'name', ', ' order by x ->> 'name')
         from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x where x ->> 'lookup' = 'number') || '.',
      case when v_read is null then 'No 407 statement has been read in yet.' else 'Last 407 statement read in: ' || app.local_date(v_read) || '.' end)
    into v_note;
  update tasks t set status = 'done', completed_at = now(), completed_by = p_user, completion_note = left(v_note, 2000)
   where t.task_type = 'deposit_review_sweep' and t.status in ('open', 'in_progress', 'waiting');
  perform app.ticket_watch_todo('ticket_places_blocked', v_keys,
    format('Tickets cannot be checked at: %s', v_blocked),
    format(E'The Finance agent could not search these places on %s. What each page showed:\n%s\nA ticket there is seen only when its notice arrives by mail: give the notice to Read a notice the day it comes. The agent tries again on every sweep. This closes when the pages work.', to_char(w.run_on, 'FMMonth FMDD'), v_why));
end $$;

-- 5. small changes to the live functions
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
-- what the page showed is kept with the result
select pg_temp.patch_fn('app.ticket_sweep_record(uuid,jsonb)', $o$'result', v_result, 'at', now(),$o$, $n$'result', v_result, 'note', v_note, 'at', now(),$n$);
-- the agent (and a person) reads which places were not checked, and what the page is known to ask for
select pg_temp.patch_fn('app.ticket_sweep_state(uuid)', $o$'lookup', q.lookup, 'plates_left'$o$, $n$'lookup', q.lookup, 'note', q.place ->> 'lookup_note', 'plates_left'$n$);
select pg_temp.patch_fn('app.ticket_sweep_state(uuid)', $o$'not_searched', ($o$, $n$'not_checked', (select coalesce(jsonb_agg(jsonb_build_object('name', x.v ->> 'name', 'why', x.v ->> 'note')), '[]'::jsonb) from jsonb_each(w.place_results) x(k, v) where x.v ->> 'result' = 'blocked'),
    'not_searched', ($n$);
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)', $o$    n_regraded := app.ticket_regrade(p_now);$o$, $n$    n_regraded := app.ticket_regrade(p_now);
    begin perform app.ticket_watch(p_now); exception when others then raise warning 'ticket watch: %', sqlerrm; end;$n$);
-- the agent reads what the page asked for last time before it opens it
select pg_temp.patch_fn('app.agent_finance_steps(text)', $o$3. Places with lookup unknown: open the url and find the ticket search page.$o$, $n$3. Places with lookup unknown: read the note first (it says what the page asked for last time), then open the url and find the ticket search page. Never accept terms or pass a robot check.$n$);

revoke all on function app.ticket_watch_todo(text, text, text, text), app.ticket_watch(timestamptz) from public, anon, authenticated;
grant execute on function app.ticket_watch_todo(text, text, text, text), app.ticket_watch(timestamptz) to service_role;
