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

-- 2. a notice to the Admins once for each new state, closed by itself when it no longer holds. p_scope: only this one of its kind (one
-- ticket place); without it, every other of its kind ends. What ended is forgotten (:past:), so it is said again when it comes back;
-- one that an Admin closed while it is still true is not
create function app.ticket_watch_todo(p_type text, p_key text, p_title text, p_detail text, p_scope text default null) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  update tasks set dedupe_key = dedupe_key || ':past:' || id,
         completion_note = case when status in ('open', 'in_progress', 'waiting') then 'No longer the case.' else completion_note end,
         completed_at = case when status in ('open', 'in_progress', 'waiting') then now() else completed_at end,
         status = case when status in ('open', 'in_progress', 'waiting') then 'done' else status end
   where task_type = p_type and dedupe_key not like '%:past:%' and dedupe_key is distinct from p_type || ':' || p_key
     and (p_scope is null or dedupe_key = p_type || ':' || p_scope);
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
  select count(*) into v_trips from bookings b where b.status in ('returned', 'closed') and not coalesce(b.is_test, false)
     and app.local_date(coalesce(b.checked_in_at, b.return_at)) > v_last;
  select count(*) into v_held from bookings b join deposits d on d.booking_id = b.id and d.status in ('held', 'captured') and d.amount_cents - d.applied_cents - d.released_cents > 0
   where b.status in ('returned', 'closed') and not coalesce(b.is_test, false) and app.local_date(coalesce(b.checked_in_at, b.return_at)) > v_last;
  -- a bill comes monthly: 35 days without a check while cars were out means a statement is missing; ten when a deposit waits for it
  perform app.ticket_watch_todo('toll_statement_missing',
    case when v_last is not null and app.local_date(p_now) - v_last > case when v_held > 0 then 10 else 35 end and v_trips > 0 then to_char(v_last, 'YYYY-MM-DD') end,
    format('407 tolls are not checked after %s', to_char(v_last, 'FMMonth FMDD')),
    format('407 trips are on file up to %s. Rentals that ended after it, so their tolls are not billed: %s. Deposits that wait for them: %s. Sign in to the 407 account once so the agent can read them, or give the newer statements to Read a notice (Money > Tolls and tickets). This closes by itself when the account is recorded as checked.',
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
  v_place record;
begin
  select * into w from deposit_review_sweeps where id = p_sweep;
  select max(r.created_at) into v_read from toll_notice_reads r where r.authority like '407%' and r.discarded_at is null;
  select string_agg(q.v ->> 'name', ', ' order by q.v ->> 'name') into v_blocked
    from jsonb_each(w.place_results) q(k, v) where q.v ->> 'result' = 'blocked';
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
  -- one To do for each place: a place that never opens is said once, and one that worked in between is said again
  for v_place in select u.k, w.place_results -> u.k v from (select jsonb_object_keys(w.place_results) k
             union select substr(t.dedupe_key, 23) from tasks t where t.task_type = 'ticket_places_blocked' and t.dedupe_key not like '%:past:%') u loop
    perform app.ticket_watch_todo('ticket_places_blocked', case when v_place.v ->> 'result' = 'blocked' then v_place.k end,
      format('Tickets cannot be checked at %s', v_place.v ->> 'name'),
      format(E'The Finance agent could not search it on %s. The page showed: %s\nA ticket there is seen only when its notice arrives by mail: give the notice to Read a notice the day it comes. The agent tries again on every sweep. This closes when the page works.', to_char(w.run_on, 'FMMonth FMDD'), coalesce(v_place.v ->> 'note', 'nothing was noted')), v_place.k);
  end loop;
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

revoke all on function app.ticket_watch_todo(text, text, text, text, text), app.ticket_watch(timestamptz) from public, anon, authenticated;
grant execute on function app.ticket_watch_todo(text, text, text, text, text), app.ticket_watch(timestamptz) to service_role;
