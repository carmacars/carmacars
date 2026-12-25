-- 7410 (REQ-1231, owner Dec 21 2026: "Make sure the ticket checkers are working. I don't want to be checking tickets on my own
-- every single time."): the deposit check sweep no longer needs a CarmaCars staff sign-in in the agent's browser.
-- Live Dec 23: the browser started, but the sweep To do sent the agent to Money > Deposit reviews, where its browser is not signed
-- in, so no plate was checked. And most cities only find a ticket by its number, so "every plate at every place" never ends.
--   1. ticket_sweep (connector, read): the plates and places of the newest sweep still to check, with their lookup pages.
--   2. record_ticket_check (connector, write): one place, several plates: none found, a ticket (logged in Tolls and tickets), or
--      the place cannot be searched by plate (number_needed, kept) or its page did not work (blocked, this sweep only). The
--      sweep To do closes by itself.
--   3. Each ticket place has a lookup: plate, number, or none yet (the agent finds out once).
--   4. An unfinished sweep goes back to the agent while it makes progress, at most 4 runs a sweep (REQ-1276 spend).
--   5. New steps for the agent; the open sweep is sent to it again.
-- The deposit review itself is unchanged: Finance still signs the tickets item after every place.
-- No applied migration is edited: functions are patched from their live text or wrapped.
-- SCHEMA_MARKER 7410.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7410: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ 1. how each place is searched (read on their own pages, Dec 23 2026)
alter table deposit_review_sweeps add column place_results jsonb not null default '{}'::jsonb,
                                  add column last_check_at timestamptz;
comment on column deposit_review_sweeps.place_results is 'What the sweep found (7410): by place key, the last result and when.';
comment on column deposit_review_sweeps.last_check_at is 'The last result recorded on this sweep (7410): an unfinished sweep goes back to the agent only while this moves.';

create function pg_temp.req1231_places(p jsonb) returns jsonb language sql stable as $$
  select coalesce(jsonb_agg(x.pl || coalesce(l.add, '{}'::jsonb) order by x.o), '[]'::jsonb)
    from jsonb_array_elements(p) with ordinality x(pl, o)
    left join (values
      ('burlington', '{"lookup": "plate", "lookup_url": "https://bylaw.burlington.ca/tickets/"}'::jsonb),
      ('mississauga', '{"lookup_url": "https://ampstickets.mississauga.ca/userportal/mississauga/ticketSearch.xhtml"}'),
      ('toronto', '{"lookup_url": "https://secure.toronto.ca/webapps/parking/"}'),
      ('newmarket', '{"lookup_url": "https://parking.newmarket.ca/"}'),
      ('vaughan', '{"lookup": "number"}'), ('markham', '{"lookup": "number"}'), ('whitby', '{"lookup": "number"}'),
      ('oakville', '{"lookup": "number"}'), ('barrie', '{"lookup": "number"}'), ('pickering', '{"lookup": "number"}'),
      ('toronto_cameras', '{"lookup": "number"}'), ('ontario_cameras', '{"lookup": "number"}')) l(key, add) on l.key = x.pl ->> 'key'
$$;
update program_settings set deposit_review_ticket_places = pg_temp.req1231_places(deposit_review_ticket_places);
-- a new settings row starts with the same places
do $$
declare v jsonb;
begin
  execute 'select ' || (select pg_get_expr(d.adbin, d.adrelid) from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
                         where d.adrelid = 'public.program_settings'::regclass and a.attname = 'deposit_review_ticket_places') into v;
  execute format('alter table program_settings alter column deposit_review_ticket_places set default %L::jsonb', pg_temp.req1231_places(v));
end $$;
comment on column program_settings.deposit_review_ticket_places is 'Deposit review (1010): the places Finance checks for tickets before a deposit is released, each {key, name, url} with its official lookup link. lookup (7410): plate (searched by plate), number (needs the ticket number, so only the mailed notice shows it), or none yet; lookup_url: the search page itself. A new place applies to the reviews made after the change.';

-- ================================================================ 2. the newest sweep, pair by pair
create function app.ticket_sweep_pairs(p_sweep uuid)
returns table (place_key text, place jsonb, lookup text, plate text, booking_id uuid, booking_number text, checked boolean)
language sql stable security definer set search_path = public, app, pg_temp as $$
  select pl.x ->> 'key', pl.x, coalesce(nullif(pl.x ->> 'lookup', ''), 'unknown'), y.v ->> 'plate', b.id, b.booking_number,
         -- a page that did not work is over for this sweep, and tried again on the next one
         w.place_results #>> array[pl.x ->> 'key', 'result'] is not distinct from 'blocked'
           or exists (select 1 from deposit_review_ticket_checks c where c.booking_id = b.id and c.place_key = pl.x ->> 'key' and c.checked_at >= w.created_at)
    from deposit_review_sweeps w
    cross join lateral jsonb_array_elements(w.plates) y(v)
    cross join lateral jsonb_array_elements(y.v -> 'bookings') k(v)
    join bookings b on b.booking_number = k.v ->> 'booking_number'
    join deposit_reviews r on r.booking_id = b.id
    cross join lateral jsonb_array_elements((app.settings()).deposit_review_ticket_places) pl(x)
   where w.id = p_sweep and y.v ->> 'plate' <> '(no plate)'
     and exists (select 1 from jsonb_array_elements(r.places) rp where rp ->> 'key' = pl.x ->> 'key')
$$;

-- what is left to check, for the agent: a place is checked by plate, or not known yet; the others wait for the mailed notice
create function app.ticket_sweep_state(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  s program_settings := app.settings();
  w deposit_review_sweeps;
  v_places jsonb;
begin
  if not app.user_runs_finance(p_user) then raise exception 'Finance or an Admin checks the ticket places' using errcode = '42501'; end if;
  select * into w from deposit_review_sweeps order by run_on desc, created_at desc limit 1;
  if w.id is null then return jsonb_build_object('sweep', null, 'finished', true, 'note', 'No deposit check sweep has run yet.'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('key', q.place_key, 'name', q.place ->> 'name', 'url', coalesce(q.place ->> 'lookup_url', q.place ->> 'url'),
                                               'lookup', q.lookup, 'plates_left', q.plates) order by q.lookup, q.place_key), '[]'::jsonb)
    into v_places
    from (select p.place_key, p.place, p.lookup, jsonb_agg(distinct p.plate) as plates
            from app.ticket_sweep_pairs(w.id) p where not p.checked and p.lookup in ('plate', 'unknown') group by 1, 2, 3) q;
  return jsonb_build_object('sweep', w.run_on, 'todo_id', (select t.id from tasks t where t.task_type = 'deposit_review_sweep' and t.status in ('open', 'in_progress', 'waiting') order by t.created_at desc limit 1), 'finished', jsonb_array_length(v_places) = 0, 'places_left', v_places,
    'plates', (select coalesce(jsonb_agg(jsonb_build_object('plate', y ->> 'plate', 'bookings', (select jsonb_agg(jsonb_build_object('booking', b.booking_number, 'from', b.pickup_at, 'to', coalesce(b.checked_in_at, b.return_at)) order by b.pickup_at)
                        from jsonb_array_elements(y -> 'bookings') k join bookings b on b.booking_number = k ->> 'booking_number'))), '[]'::jsonb)
                 from jsonb_array_elements(w.plates) y where y ->> 'plate' <> '(no plate)'),
    'not_searched', (select coalesce(jsonb_agg(jsonb_build_object('name', x ->> 'name', 'why', 'needs the ticket number')), '[]'::jsonb)
                       from jsonb_array_elements(s.deposit_review_ticket_places) x where x ->> 'lookup' = 'number'),
    'company_rin', nullif(btrim(coalesce(s.company_rin, '')), ''), 'account_407_url', s.deposit_review_toll_url,
    'results', w.place_results);
end $$;

-- one place, several plates. A ticket: one plate a call. Nothing is paid or charged here.
create function app.ticket_sweep_record(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  w deposit_review_sweeps;
  pl jsonb;
  v_key text := p ->> 'place';
  v_result text := coalesce(p ->> 'result', '');
  v_note text := left(nullif(btrim(coalesce(p ->> 'note', '')), ''), 500);
  v_lookup text;
  v_plates text[];
  v_bad text;
  v_at timestamptz;
  v_booking uuid;
  v_toll uuid;
  v_new boolean := false;
  v_state jsonb;
  v_n integer := 0;
begin
  if not app.user_runs_finance(p_user) then raise exception 'Finance or an Admin checks the ticket places' using errcode = '42501'; end if;
  select * into w from deposit_review_sweeps order by run_on desc, created_at desc limit 1 for update;
  if w.id is null then raise exception 'No deposit check sweep has run yet' using errcode = 'P0002'; end if;
  select x into pl from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x where x ->> 'key' = v_key;
  if pl is null then raise exception 'Choose a place of the sweep (ticket_sweep lists their keys)' using errcode = '22023'; end if;
  v_lookup := coalesce(nullif(pl ->> 'lookup', ''), 'unknown');
  if v_result not in ('none_found', 'ticket', 'number_needed', 'blocked') then
    raise exception 'result: none_found, ticket, number_needed or blocked' using errcode = '22023';
  end if;

  if v_result in ('number_needed', 'blocked') then
    if v_note is null then raise exception 'Say in note what the page asked for or showed' using errcode = '22023'; end if;
    if v_result = 'number_needed' then
      -- kept for every later sweep, so never over a place where a plate search already worked
      if v_lookup = 'plate' then raise exception '% is searched by plate: record blocked if its page does not work today', pl ->> 'name' using errcode = '23514'; end if;
      update program_settings s set deposit_review_ticket_places = (
        select jsonb_agg(case when x.pl ->> 'key' = v_key then x.pl || jsonb_build_object('lookup', 'number', 'lookup_note', v_note) else x.pl end order by x.o)
          from jsonb_array_elements(s.deposit_review_ticket_places) with ordinality x(pl, o))
       where s.id = (app.settings()).id;
    end if;
  else
    -- "nothing found" counts only where a plate can be searched
    if v_lookup = 'number' then
      raise exception '% is not searched by plate: only its mailed notice shows a ticket', pl ->> 'name' using errcode = '23514';
    end if;
    select array_agg(distinct upper(btrim(x))) into v_plates from jsonb_array_elements_text(case when jsonb_typeof(p -> 'plates') = 'array' then p -> 'plates' else '[]'::jsonb end) x where btrim(x) <> '';
    if v_plates is null then raise exception 'plates: the plates you looked up at this place' using errcode = '22023'; end if;
    select string_agg(x, ', ') into v_bad from unnest(v_plates) x
     where not exists (select 1 from app.ticket_sweep_pairs(w.id) q where q.place_key = v_key and app.norm_plate(q.plate) = app.norm_plate(x));
    if v_bad is not null then raise exception 'Not a plate of this sweep: %', v_bad using errcode = '22023'; end if;

    if v_result = 'ticket' then
      if array_length(v_plates, 1) <> 1 then raise exception 'A ticket: one plate a call' using errcode = '22023'; end if;
      if nullif(btrim(coalesce(p ->> 'notice_number', '')), '') is null or nullif(p ->> 'amount_cents', '') is null or nullif(p ->> 'occurred_at', '') is null then
        raise exception 'A ticket needs its number, the amount and when it happened' using errcode = '22023';
      end if;
      -- found again on a later sweep, or its notice was read first: the same ticket, never logged twice
      select t.id into v_toll from toll_tickets t
       where app.norm_plate(t.plate) = app.norm_plate(v_plates[1])
         and upper(regexp_replace(t.notice_number, '[^A-Za-z0-9]', '', 'g')) = upper(regexp_replace(p ->> 'notice_number', '[^A-Za-z0-9]', '', 'g'))
       order by t.created_at limit 1;
      if v_toll is null then
        v_toll := app.log_toll_ticket(jsonb_strip_nulls(jsonb_build_object('kind', coalesce(nullif(p ->> 'kind', ''), 'parking'), 'authority', pl ->> 'name',
          'notice_number', btrim(p ->> 'notice_number'), 'plate', v_plates[1], 'occurred_at', p ->> 'occurred_at', 'amount_cents', p ->> 'amount_cents',
          'due_on', nullif(p ->> 'due_on', ''), 'received_on', app.local_date(now()), 'note', concat_ws('. ', 'Found on the deposit check sweep of ' || w.run_on, v_note))), p_user);
        v_new := true;
      end if;
      select t.occurred_at into v_at from toll_tickets t where t.id = v_toll;
      -- the booking the ticket was matched to, else the one that had the car that day (a page may show the date only)
      select b.id into v_booking from app.ticket_sweep_pairs(w.id) q join bookings b on b.id = q.booking_id
       where q.place_key = v_key and app.norm_plate(q.plate) = app.norm_plate(v_plates[1])
         and (b.id = (select t.booking_id from toll_tickets t where t.id = v_toll)
              or app.local_date(v_at) between app.local_date(b.pickup_at) and app.local_date(coalesce(b.checked_in_at, b.return_at)))
       order by (b.id = (select t.booking_id from toll_tickets t where t.id = v_toll)) desc nulls last,
                (v_at >= b.pickup_at and v_at <= coalesce(b.checked_in_at, b.return_at)) desc, b.pickup_at desc limit 1;
    end if;

    -- a ticket already recorded for a booking stays; only the time of the check moves
    insert into deposit_review_ticket_checks (booking_id, place_key, place_name, url, result, toll_ticket_id, note, checked_by)
    select q.booking_id, v_key, pl ->> 'name', coalesce(pl ->> 'lookup_url', pl ->> 'url'), case when q.booking_id = v_booking then 'ticket' else 'none_found' end,
           case when q.booking_id = v_booking then v_toll end, v_note, p_user
      from app.ticket_sweep_pairs(w.id) q
     where q.place_key = v_key and app.norm_plate(q.plate) in (select app.norm_plate(x) from unnest(v_plates) x)
    on conflict (booking_id, place_key) do update set checked_at = now(), checked_by = excluded.checked_by,
       result = case when deposit_review_ticket_checks.result = 'ticket' then 'ticket' else excluded.result end,
       toll_ticket_id = coalesce(deposit_review_ticket_checks.toll_ticket_id, excluded.toll_ticket_id),
       note = case when deposit_review_ticket_checks.result = 'ticket' then deposit_review_ticket_checks.note else excluded.note end;
    get diagnostics v_n = row_count;
    -- the plate search worked: this place is searched by plate from now on
    if v_lookup = 'unknown' then
      update program_settings s set deposit_review_ticket_places = (
        select jsonb_agg(case when x.pl ->> 'key' = v_key then x.pl || '{"lookup": "plate"}'::jsonb else x.pl end order by x.o)
          from jsonb_array_elements(s.deposit_review_ticket_places) with ordinality x(pl, o))
       where s.id = (app.settings()).id;
    end if;
  end if;

  update deposit_review_sweeps set last_check_at = clock_timestamp(),
         place_results = place_results || jsonb_build_object(v_key, jsonb_build_object('name', pl ->> 'name', 'result', v_result, 'at', now(),
           'tickets', (select coalesce(jsonb_agg(distinct i), '[]'::jsonb) from (select jsonb_array_elements_text(coalesce(place_results #> array[v_key, 'tickets'], '[]'::jsonb)) i
                         union select v_toll::text where v_toll is not null) q)))
   where id = w.id;
  v_state := app.ticket_sweep_state(p_user);
  if (v_state ->> 'finished')::boolean then perform app.ticket_sweep_close(w.id, p_user); end if;
  return jsonb_build_object('place', v_key, 'result', v_result, 'bookings_checked', v_n, 'toll_ticket_id', v_toll, 'already_logged', case when v_toll is not null then not v_new end,
    'finished', v_state -> 'finished', 'places_left', jsonb_array_length(v_state -> 'places_left'));
end $$;

-- every place that can be searched is done: the To do closes with a result per place (an older open sweep too: this one held its plates)
create function app.ticket_sweep_close(p_sweep uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  w deposit_review_sweeps;
  v_note text;
  v_read timestamptz;
begin
  select * into w from deposit_review_sweeps where id = p_sweep;
  select max(r.created_at) into v_read from toll_notice_reads r where r.authority like '407%' and r.discarded_at is null;
  select concat_ws(' ',
      'Searched by plate: ' || coalesce((select string_agg((x.v ->> 'name') || case when jsonb_array_length(x.v -> 'tickets') > 0 then ' (' || jsonb_array_length(x.v -> 'tickets') || ' found)' else ' (nothing)' end, ', ' order by x.v ->> 'name')
         from jsonb_each(w.place_results) x(k, v) where x.v ->> 'result' in ('none_found', 'ticket')), 'none') || '.',
      'Not searchable by plate, so only the mailed notice shows a ticket: ' || (select string_agg(x ->> 'name', ', ' order by x ->> 'name')
         from jsonb_array_elements((app.settings()).deposit_review_ticket_places) x where x ->> 'lookup' = 'number') || '.',
      'The page did not work, tried again on the next sweep: ' || (select string_agg(x.v ->> 'name', ', ' order by x.v ->> 'name') from jsonb_each(w.place_results) x(k, v) where x.v ->> 'result' = 'blocked') || '.',
      case when v_read is null then 'No 407 statement has been read in yet.' else 'Last 407 statement read in: ' || app.local_date(v_read) || '.' end)
    into v_note;
  update tasks t set status = 'done', completed_at = now(), completed_by = p_user, completion_note = left(v_note, 2000)
   where t.task_type = 'deposit_review_sweep' and t.status in ('open', 'in_progress', 'waiting');
end $$;

-- a ticket logged from the city's page ("Burlington") and its notice read after ("City of Burlington") are one ticket: the same
-- plate and notice number, so the renter is never charged twice (a 407 invoice number covers many trips: unchanged)
select pg_temp.patch_fn('app.toll_intake_row(jsonb, uuid, uuid, boolean)'::regprocedure,
  $o$   where (v_notice is not null and authority = v_auth and notice_number = v_notice)$o$,
  $n$   where (v_notice is not null and authority = v_auth and notice_number = v_notice)
      or (v_notice is not null and v_kind <> 'toll_invoice' and kind <> 'toll_invoice' and v_plate is not null and app.norm_plate(plate) = v_plate and notice_number = v_notice)$n$);
select pg_temp.patch_fn('app.toll_read_save(uuid, jsonb)'::regprocedure,
  $o$t.authority = coalesce(nullif(btrim(l.authority), ''), x.authority) and t.notice_number = btrim(l.notice_number)$o$,
  $n$(t.authority = coalesce(nullif(btrim(l.authority), ''), x.authority) or (t.kind <> 'toll_invoice' and app.norm_plate(l.plate) is not null)) and t.notice_number = btrim(l.notice_number)$n$);

-- ================================================================ 3. the doors: the same dispatcher as the deposit review
select pg_temp.patch_fn('app.door_pre1030(uuid, text, text, text, jsonb)'::regprocedure,
  $o$p_name in ('deposit_review_sign', 'deposit_review_ticket',$o$, $n$p_name in ('deposit_review_sign', 'ticket_sweep_record', 'deposit_review_ticket',$n$);
select pg_temp.patch_fn('app.door_pre1030(uuid, text, text, text, jsonb)'::regprocedure,
  $o$when 'deposit_review_ticket' then app.drr_ticket_check(p_user, p_)$o$,
  $n$when 'deposit_review_ticket' then app.drr_ticket_check(p_user, p_)
      when 'ticket_sweep_record' then app.ticket_sweep_record(p_user, p_)$n$);

alter function app.api_action(text) rename to api_action_pre7410;
create function app.api_action(p_tool text) returns jsonb
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_tool
    when 'record_ticket_check' then '{"call":"ops_do","name":"ticket_sweep_record","target":"ticket_sweep"}'::jsonb
    else app.api_action_pre7410(p_tool) end
$$;
select pg_temp.copy_grants('app.api_action(text)'::regprocedure, 'app.api_action_pre7410(text)'::regprocedure);
alter function app.api_target(text, jsonb) rename to api_target_pre7410;
create function app.api_target(p_target text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  if p_target = 'ticket_sweep' then
    return (select jsonb_build_object('sweep', w.run_on, 'place', w.place_results -> (p ->> 'place'), 'open_todos', (select count(*) from tasks t where t.task_type = 'deposit_review_sweep' and t.status in ('open', 'in_progress', 'waiting')))
              from deposit_review_sweeps w order by w.run_on desc, w.created_at desc limit 1);
  end if;
  return app.api_target_pre7410(p_target, p);
end $$;
select pg_temp.copy_grants('app.api_target(text, jsonb)'::regprocedure, 'app.api_target_pre7410(text, jsonb)'::regprocedure);

alter function app.api_call(text, text, jsonb, text) rename to api_call_pre7410;
create function app.api_call(p_hash text, p_tool text, p_args jsonb, p_client text default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  a jsonb := case when jsonb_typeof(p_args) = 'object' then p_args else '{}'::jsonb end;
  chk jsonb;
  k api_keys;
  v_result jsonb;
begin
  if p_tool is distinct from 'ticket_sweep' then return app.api_call_pre7410(p_hash, p_tool, p_args, p_client); end if;
  chk := app.api_key_check(p_hash, 'admin:read', p_tool, a, p_client);
  if not (chk ->> 'ok')::boolean then return chk; end if;
  k := jsonb_populate_record(null::api_keys, chk -> 'key');
  perform app.door_begin(k.user_id, 'aal2');
  begin
    v_result := app.ticket_sweep_state(k.user_id);
  exception when others then
    insert into api_calls (key_id, user_id, tool, target, args, ok, error, client) values (k.id, k.user_id, p_tool, p_tool, a, false, left(sqlerrm, 500), left(p_client, 64));
    return jsonb_build_object('ok', false, 'status', case sqlstate when '42501' then 403 else 400 end, 'error', sqlerrm);
  end;
  insert into api_calls (key_id, user_id, tool, target, args, ok, client) values (k.id, k.user_id, p_tool, p_tool, a, true, left(p_client, 64));
  return jsonb_build_object('ok', true, 'result', v_result);
end $$;
select pg_temp.copy_grants('app.api_call(text, text, jsonb, text)'::regprocedure, 'app.api_call_pre7410(text, text, jsonb, text)'::regprocedure);

-- ================================================================ 4. the agent's steps, and an unfinished sweep goes on
alter function app.agent_finance_steps(text) rename to agent_finance_steps_pre7410;
create function app.agent_finance_steps(p_type text) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select case p_type
    when 'deposit_review_sweep' then
      'Do the deposit check sweep now, with ticket_sweep and record_ticket_check. Never open the CarmaCars site in your browser: it has no sign-in there and the tools hold everything. '
      '1. Call ticket_sweep: places_left are the places and the plates still to check. '
      '2. Places with lookup plate first: open the url, search every plate in plates_left, then one record_ticket_check for the place with every plate that showed nothing (result none_found). A ticket: record_ticket_check result ticket with its number, amount and time (one plate a call), then save its page or notice as a PDF or picture and read_toll_notice that file. '
      '3. Places with lookup unknown: open the url and find the ticket search page. It takes a plate alone: search as in step 2. It also needs a ticket or notice number: result number_needed. The page is down, or asks for a sign-in or a robot check: result blocked. Say in note what it asked for. number_needed is kept for every later sweep, so read the form before you decide; blocked counts for this sweep only. Never record none_found for a plate you did not search. '
      '4. 407 ETR, only when this message says the 407 sign-in is set up: open account_407_url, sign in by the names CARMA_407_USER and CARMA_407_PASSWORD typed exactly as written, download each statement newer than the last one read and read_toll_notice it with file = its name. A code asked for: skip it and say so. '
      'Record as you go: a run that stops early goes on later from what is left. The To do closes by itself when no place is left: do not hand it back for the 407 account or for a place that needs the ticket number.'
    else app.agent_finance_steps_pre7410(p_type) end
$$;
select pg_temp.copy_grants('app.agent_finance_steps(text)'::regprocedure, 'app.agent_finance_steps_pre7410(text)'::regprocedure);

create function app.ticket_sweep_continue(p_now timestamptz default now()) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  w deposit_review_sweeps;
  t tasks;
  e agent_escalations;
  v_runs integer;
begin
  select * into w from deposit_review_sweeps order by run_on desc, created_at desc limit 1;
  -- a new sweep's To do is merged into an older one that is still open, so the open one counts, whichever sweep made it
  select * into t from tasks where task_type = 'deposit_review_sweep' and status in ('open', 'in_progress', 'waiting') order by created_at desc limit 1;
  if t.id is null or w.last_check_at is null then return null; end if;
  select x.* into e from agent_escalations x join tasks k on k.id::text = x.source_ref and k.task_type = 'deposit_review_sweep'
   where x.role = 'finance' and x.source = 'todo' order by x.created_at desc limit 1;
  -- the last run is over and recorded something: it goes on; a run that recorded nothing is not repeated
  if e.id is null or e.status in ('queued', 'running') or w.last_check_at < coalesce(e.claimed_at, e.created_at) then return null; end if;
  select count(*) into v_runs from agent_escalations x join tasks k on k.id::text = x.source_ref and k.task_type = 'deposit_review_sweep'
   where x.role = 'finance' and x.source = 'todo' and x.created_at >= w.created_at;
  if v_runs >= 4 then return null; end if;
  return app.agent_enqueue('finance', 'todo', t.id::text, t.title, app.agent_finance_steps('deposit_review_sweep') || E'\n\nThis sweep was started and is not finished: go on from what ticket_sweep shows. The To do (' || t.id || ')', null, 3);
end $$;
select pg_temp.patch_fn('app.agent_sweep(timestamptz)'::regprocedure,
  $o$  -- 3c. the daily round of each role, from 9 am Toronto$o$,
  $n$  -- 7410 (REQ-1231): a ticket sweep that stopped half way goes on
  perform app.ticket_sweep_continue(p_now);

  -- 3c. the daily round of each role, from 9 am Toronto$n$);

-- ================================================================ privileges: the server only
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('ticket_sweep_pairs', 'ticket_sweep_state', 'ticket_sweep_record', 'ticket_sweep_close', 'ticket_sweep_continue',
                                                      'api_action_pre7410', 'api_target_pre7410', 'api_call_pre7410', 'agent_finance_steps_pre7410') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- ================================================================ 5. now: the newest open sweep goes to the agent again
select app.agent_enqueue('finance', 'todo', k.id::text, k.title, app.agent_finance_steps(k.task_type) || E'\n\nThe To do (' || k.id || ')', null, 3)
  from tasks k
 where k.id = (select t.id from tasks t where t.task_type = 'deposit_review_sweep' and t.status in ('open', 'in_progress', 'waiting') order by t.created_at desc limit 1);

-- GUIDES 7410 START (generated by supabase/seed/gen-guides.mjs from docs/guides/content; do not edit by hand)
select app.guide_release_section('admin', 'tolls-and-tickets', 'chapter', 'owner-money', 'Toll notices and tickets arrive by mail and email. Read them into the system, check each line against the notice, and the matching, charges and emails follow.

## The work queue

**Money** > **Tolls and tickets**

1. Filter the queue: Unmatched, Needs review, Matched not charged, Owner not billed, Staff, Charged not notified, Disputed.
2. Each toll shows its notice, kind, issuer, plate, when, amount and who it was matched to.
3. Add one by one with **Log one**, then **Save and match**. **Import a CSV** takes a statement file.

![](/guides/img/admin-19-tolls-desktop-baa198d0.jpg "desktop; size: 1440 500; address: carmacars.ca/admin/tolls; pins: 1 31.6 32.6, 2 59.7 52.0, 3 85.8 21.8")

## Inside a toll

1. Open a toll from the queue. With grounds it is disputed first; without, it is paid and charged by itself. To bill it another way, choose who pays: **Charge the renter**, **Bill to the owner** or **CarmaCars pays**.
2. A notice that matches no booking is an urgent To do for the Admin until someone matches it. A parking or traffic ticket still unmatched an hour after it was logged goes to dispute (the car was not on a rental). Finance can press **Match again**. See **Dispute or pay, then charge**.
3. Reading profiles (top right on Read a notice) teach the reader an issuer''s layout. Paste a notice''s text under "Try it" to test one.

## Dispute or pay, then charge

A notice is disputed only when it has grounds: the plate is not one of our cars, the same charge is already on another notice, or (a parking or traffic ticket) no booking matches it an hour after it was logged. Every other notice is paid and charged to whoever had the car, by itself.

1. Open the notice (**Money** > **Tolls and tickets**, or the To do''s button). The card **Dispute or pay, then charge** shows the grounds (if any), the steps, which one is next, and every link: the issuer''s page, the notice, the booking, its Money tab and its deposit review.
2. With grounds: a Finance To do **Dispute a toll or ticket** opens. File the dispute on the issuer''s page with the facts from the booking, then press **I filed the dispute** with the grounds and the issuer''s reference. When the issuer decides, press **Dispute won** (closed, nobody pays) or **Dispute lost** (it is paid and charged).
3. Without grounds: nothing to press. To dispute one anyway (the notice itself is wrong), file it and press **I disputed it anyway**.
4. Charging: every hour from 8 am to 9 pm the site charges each confirmed match: the deposit first, and what the deposit does not cover stays owed and the renter gets the pay link by email. A near-edge match waits until a person confirms it. The deposit is never released by this.
5. Paying: an Admin To do **Pay a ticket** (one per 407 statement) opens for every notice without grounds and every lost dispute. Pay it on the issuer''s page, then press **Paid the authority** with the payment reference; the To do closes once every notice of it is recorded. Nobody types a card number into an agent.
6. Twice or three times a week the deposit check sweep asks for the 407 account and every ticket place. The Finance agent does it: it signs in to 407, downloads every new statement and reads it in, and looks up every plate at each ticket place. A statement read again attaches its copy to the trips already logged, and the hourly run charges them. You can still upload a statement on **Read a notice**.

> Good to know: the km overage, fuel, late return, cleaning and key charges are billed the same way a day after the return. A return with new damage or a missing reading waits for Fleet; one older than 14 days waits for Finance to bill or waive it.

## Read a notice

1. Press **Read a notice**. Choose the file: a PDF, a photo (JPEG or PNG) or a CSV, under 15 MB. For a ticket shown on a city''s site, press **Take a screenshot** and pick that tab, or paste a screenshot (Ctrl+V or Cmd+V).
2. Leave Reading profile on finding it from the text, or choose the issuer.
3. Press **Read it**. The file is stored first, then read in your browser.
4. Notices read lists every read with its status and counts.

![](/guides/img/admin-20-tolls-read-desktop-d733b5f1.jpg "desktop; size: 1440 760; address: carmacars.ca/admin/tolls/read; pins: 1 25.8 41.2, 2 36.1 52.2, 3 21.0 59.3, 4 25.8 79.7")

## Check the lines and import

1. The notice is on the left (**Zoom**, **Open the file**). The lines are on the right.
2. Check each line beside the notice: kind, issuer, notice number, plate, date and time, amount, fees, due date.
3. Fix what was read wrong, then press **Checked against the notice**. **Leave out** skips a line; **Put it back** returns it.
4. Press **Save as checked**, then **Confirm and import**.

![](/guides/img/admin-21-tolls-review-desktop-c59d0a1c.jpg "desktop; size: 1440 1150; address: carmacars.ca/admin/tolls/read/76f10bea-9140-487b-89c8-a5cc8f15b59b; pins: 1 42.6 16.8, 2 56.7 43.8, 3 90.3 60.9, 4 76.0 38.0")

> Tip: Renters matched with high confidence are charged at import, with the notice and the administration fee, when "Charge renters matched with high confidence now" is ticked. Other lines go to the work queue or stay as exceptions with the reason.


## Deposit reviews before a release

Every returned booking with a deposit is reviewed twice before any of the deposit is released: Fleet signs fuel, kilometres, damage, late return, cleaning, tickets and highway tolls against the pickup photos, then Finance double-checks each, checks the toll operator and every ticket place. **Money** > **Deposits** > **Deposit reviews** lists them; each booking has a **Deposit review** card. You may sign either side. To release a deposit before the review is done, use the settlement on the booking''s **Money** with the reason; it is recorded.

**Settings** > **Program settings**: **Deposit review required** (on), **Deposit review sweep days** (mon,wed,fri), **Deposit review toll url**, and **Deposit review ticket places**: each place''s name and official lookup link, edited as a list. A place you add applies to the reviews made after the change. **Money** > **Deposits** > **Countdowns** shows the time left on every deposit hold, deposit return and plan payment, soonest first.

The accident card of a booking with the plan sold with the rental shows the renter''s own policy number and the provider''s claim page (Program settings, accident plan claim url). When the number was not captured at purchase, enter it on the booking''s accident card with **Enter the plan policy number**.

## 407 ETR statements

1. Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).
2. Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line''s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.
3. The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.
4. A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.
5. Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental''s start or end, a person confirms who had it; nothing is charged by itself there.', 'Tolls and tickets', 'The work queue, reading a notice, checking its lines and charging the right person.',
  'Toll notices and tickets arrive by mail and email. Read them into the system, check each line against the notice, and the matching, charges and emails follow.

## The work queue

**Money** > **Tolls and tickets**

1. Filter the queue: Unmatched, Needs review, Matched not charged, Owner not billed, Staff, Charged not notified, Disputed.
2. Each toll shows its notice, kind, issuer, plate, when, amount and who it was matched to.
3. Add one by one with **Log one**, then **Save and match**. **Import a CSV** takes a statement file.

![](/guides/img/admin-19-tolls-desktop-baa198d0.jpg "desktop; size: 1440 500; address: carmacars.ca/admin/tolls; pins: 1 31.6 32.6, 2 59.7 52.0, 3 85.8 21.8")

## Inside a toll

1. Open a toll from the queue. With grounds it is disputed first; without, it is paid and charged by itself. To bill it another way, choose who pays: **Charge the renter**, **Bill to the owner** or **CarmaCars pays**.
2. A notice that matches no booking is an urgent To do for the Admin until someone matches it. A parking or traffic ticket still unmatched an hour after it was logged goes to dispute (the car was not on a rental). Finance can press **Match again**. See **Dispute or pay, then charge**.
3. Reading profiles (top right on Read a notice) teach the reader an issuer''s layout. Paste a notice''s text under "Try it" to test one.

## Dispute or pay, then charge

A notice is disputed only when it has grounds: the plate is not one of our cars, the same charge is already on another notice, or (a parking or traffic ticket) no booking matches it an hour after it was logged. Every other notice is paid and charged to whoever had the car, by itself.

1. Open the notice (**Money** > **Tolls and tickets**, or the To do''s button). The card **Dispute or pay, then charge** shows the grounds (if any), the steps, which one is next, and every link: the issuer''s page, the notice, the booking, its Money tab and its deposit review.
2. With grounds: a Finance To do **Dispute a toll or ticket** opens. File the dispute on the issuer''s page with the facts from the booking, then press **I filed the dispute** with the grounds and the issuer''s reference. When the issuer decides, press **Dispute won** (closed, nobody pays) or **Dispute lost** (it is paid and charged).
3. Without grounds: nothing to press. To dispute one anyway (the notice itself is wrong), file it and press **I disputed it anyway**.
4. Charging: every hour from 8 am to 9 pm the site charges each confirmed match: the deposit first, and what the deposit does not cover stays owed and the renter gets the pay link by email. A near-edge match waits until a person confirms it. The deposit is never released by this.
5. Paying: an Admin To do **Pay a ticket** (one per 407 statement) opens for every notice without grounds and every lost dispute. Pay it on the issuer''s page, then press **Paid the authority** with the payment reference; the To do closes once every notice of it is recorded. Nobody types a card number into an agent.
6. Twice or three times a week the deposit check sweep asks for the 407 account and every ticket place. The Finance agent does it: when a 407 sign-in is set up it downloads every new statement and reads it in, and looks up every plate at each place that can be searched by plate. Most cities need the ticket number, so a ticket there shows up only when its notice arrives: read every mailed notice in. A statement read again attaches its copy to the trips already logged, and the hourly run charges them. You can still upload a statement on **Read a notice**.

> Good to know: the km overage, fuel, late return, cleaning and key charges are billed the same way a day after the return. A return with new damage or a missing reading waits for Fleet; one older than 14 days waits for Finance to bill or waive it.

## Read a notice

1. Press **Read a notice**. Choose the file: a PDF, a photo (JPEG or PNG) or a CSV, under 15 MB. For a ticket shown on a city''s site, press **Take a screenshot** and pick that tab, or paste a screenshot (Ctrl+V or Cmd+V).
2. Leave Reading profile on finding it from the text, or choose the issuer.
3. Press **Read it**. The file is stored first, then read in your browser.
4. Notices read lists every read with its status and counts.

![](/guides/img/admin-20-tolls-read-desktop-d733b5f1.jpg "desktop; size: 1440 760; address: carmacars.ca/admin/tolls/read; pins: 1 25.8 41.2, 2 36.1 52.2, 3 21.0 59.3, 4 25.8 79.7")

## Check the lines and import

1. The notice is on the left (**Zoom**, **Open the file**). The lines are on the right.
2. Check each line beside the notice: kind, issuer, notice number, plate, date and time, amount, fees, due date.
3. Fix what was read wrong, then press **Checked against the notice**. **Leave out** skips a line; **Put it back** returns it.
4. Press **Save as checked**, then **Confirm and import**.

![](/guides/img/admin-21-tolls-review-desktop-c59d0a1c.jpg "desktop; size: 1440 1150; address: carmacars.ca/admin/tolls/read/76f10bea-9140-487b-89c8-a5cc8f15b59b; pins: 1 42.6 16.8, 2 56.7 43.8, 3 90.3 60.9, 4 76.0 38.0")

> Tip: Renters matched with high confidence are charged at import, with the notice and the administration fee, when "Charge renters matched with high confidence now" is ticked. Other lines go to the work queue or stay as exceptions with the reason.


## Deposit reviews before a release

Every returned booking with a deposit is reviewed twice before any of the deposit is released: Fleet signs fuel, kilometres, damage, late return, cleaning, tickets and highway tolls against the pickup photos, then Finance double-checks each, checks the toll operator and every ticket place. **Money** > **Deposits** > **Deposit reviews** lists them; each booking has a **Deposit review** card. You may sign either side. To release a deposit before the review is done, use the settlement on the booking''s **Money** with the reason; it is recorded.

**Settings** > **Program settings**: **Deposit review required** (on), **Deposit review sweep days** (mon,wed,fri), **Deposit review toll url**, and **Deposit review ticket places**: each place''s name and official lookup link, edited as a list. A place you add applies to the reviews made after the change. **Money** > **Deposits** > **Countdowns** shows the time left on every deposit hold, deposit return and plan payment, soonest first.

The accident card of a booking with the plan sold with the rental shows the renter''s own policy number and the provider''s claim page (Program settings, accident plan claim url). When the number was not captured at purchase, enter it on the booking''s accident card with **Enter the plan policy number**.

## 407 ETR statements

1. Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).
2. Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line''s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.
3. The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.
4. A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.
5. Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental''s start or end, a person confirms who had it; nothing is charged by itself there.',
  '<p class="gd-p">Toll notices and tickets arrive by mail and email. Read them into the system, check each line against the notice, and the matching, charges and emails follow.</p><section class="gd-task" id="tolls-and-tickets-the-work-queue" data-gd-task><h2 class="gd-h2">The work queue</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Tolls and tickets</b></p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Filter the queue: Unmatched, Needs review, Matched not charged, Owner not billed, Staff, Charged not notified, Disputed.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each toll shows its notice, kind, issuer, plate, when, amount and who it was matched to.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Add one by one with <b class="gd-ui">Log one</b>, then <b class="gd-ui">Save and match</b>. <b class="gd-ui">Import a CSV</b> takes a statement file.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/tolls</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/500"><img src="/guides/img/admin-19-tolls-desktop-baa198d0.jpg" alt="" loading="lazy" decoding="async" width="1440" height="500"><span class="gd-pin" style="left:31.6%;top:32.6%" aria-hidden="true">1</span><span class="gd-pin" style="left:59.7%;top:52%" aria-hidden="true">2</span><span class="gd-pin" style="left:85.8%;top:21.8%" aria-hidden="true">3</span></div></div></figure></div></section><section class="gd-task" id="tolls-and-tickets-inside-a-toll" data-gd-task><h2 class="gd-h2">Inside a toll</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open a toll from the queue. With grounds it is disputed first; without, it is paid and charged by itself. To bill it another way, choose who pays: <b class="gd-ui">Charge the renter</b>, <b class="gd-ui">Bill to the owner</b> or <b class="gd-ui">CarmaCars pays</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A notice that matches no booking is an urgent To do for the Admin until someone matches it. A parking or traffic ticket still unmatched an hour after it was logged goes to dispute (the car was not on a rental). Finance can press <b class="gd-ui">Match again</b>. See <b class="gd-ui">Dispute or pay, then charge</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Reading profiles (top right on Read a notice) teach the reader an issuer&#39;s layout. Paste a notice&#39;s text under &quot;Try it&quot; to test one.</div></li></ol></div></section><section class="gd-task" id="tolls-and-tickets-dispute-or-pay-then-charge" data-gd-task><h2 class="gd-h2">Dispute or pay, then charge</h2><p class="gd-p">A notice is disputed only when it has grounds: the plate is not one of our cars, the same charge is already on another notice, or (a parking or traffic ticket) no booking matches it an hour after it was logged. Every other notice is paid and charged to whoever had the car, by itself.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the notice (<b class="gd-ui">Money</b> &gt; <b class="gd-ui">Tolls and tickets</b>, or the To do&#39;s button). The card <b class="gd-ui">Dispute or pay, then charge</b> shows the grounds (if any), the steps, which one is next, and every link: the issuer&#39;s page, the notice, the booking, its Money tab and its deposit review.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">With grounds: a Finance To do <b class="gd-ui">Dispute a toll or ticket</b> opens. File the dispute on the issuer&#39;s page with the facts from the booking, then press <b class="gd-ui">I filed the dispute</b> with the grounds and the issuer&#39;s reference. When the issuer decides, press <b class="gd-ui">Dispute won</b> (closed, nobody pays) or <b class="gd-ui">Dispute lost</b> (it is paid and charged).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Without grounds: nothing to press. To dispute one anyway (the notice itself is wrong), file it and press <b class="gd-ui">I disputed it anyway</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Charging: every hour from 8 am to 9 pm the site charges each confirmed match: the deposit first, and what the deposit does not cover stays owed and the renter gets the pay link by email. A near-edge match waits until a person confirms it. The deposit is never released by this.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Paying: an Admin To do <b class="gd-ui">Pay a ticket</b> (one per 407 statement) opens for every notice without grounds and every lost dispute. Pay it on the issuer&#39;s page, then press <b class="gd-ui">Paid the authority</b> with the payment reference; the To do closes once every notice of it is recorded. Nobody types a card number into an agent.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Twice or three times a week the deposit check sweep asks for the 407 account and every ticket place. The Finance agent does it: when a 407 sign-in is set up it downloads every new statement and reads it in, and looks up every plate at each place that can be searched by plate. Most cities need the ticket number, so a ticket there shows up only when its notice arrives: read every mailed notice in. A statement read again attaches its copy to the trips already logged, and the hourly run charges them. You can still upload a statement on <b class="gd-ui">Read a notice</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>the km overage, fuel, late return, cleaning and key charges are billed the same way a day after the return. A return with new damage or a missing reading waits for Fleet; one older than 14 days waits for Finance to bill or waive it.</div></aside></section><section class="gd-task" id="tolls-and-tickets-read-a-notice" data-gd-task><h2 class="gd-h2">Read a notice</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Read a notice</b>. Choose the file: a PDF, a photo (JPEG or PNG) or a CSV, under 15 MB. For a ticket shown on a city&#39;s site, press <b class="gd-ui">Take a screenshot</b> and pick that tab, or paste a screenshot (Ctrl+V or Cmd+V).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Leave Reading profile on finding it from the text, or choose the issuer.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Read it</b>. The file is stored first, then read in your browser.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Notices read lists every read with its status and counts.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/tolls/read</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/760"><img src="/guides/img/admin-20-tolls-read-desktop-d733b5f1.jpg" alt="" loading="lazy" decoding="async" width="1440" height="760"><span class="gd-pin" style="left:25.8%;top:41.2%" aria-hidden="true">1</span><span class="gd-pin" style="left:36.1%;top:52.2%" aria-hidden="true">2</span><span class="gd-pin" style="left:21%;top:59.3%" aria-hidden="true">3</span><span class="gd-pin" style="left:25.8%;top:79.7%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="tolls-and-tickets-check-the-lines-and-import" data-gd-task><h2 class="gd-h2">Check the lines and import</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The notice is on the left (<b class="gd-ui">Zoom</b>, <b class="gd-ui">Open the file</b>). The lines are on the right.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Check each line beside the notice: kind, issuer, notice number, plate, date and time, amount, fees, due date.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Fix what was read wrong, then press <b class="gd-ui">Checked against the notice</b>. <b class="gd-ui">Leave out</b> skips a line; <b class="gd-ui">Put it back</b> returns it.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save as checked</b>, then <b class="gd-ui">Confirm and import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/admin/tolls/read/76f10bea-9140-487b-89c8-a5cc8f15b59b</span></div><div class="gd-imgwrap" style="aspect-ratio:1440/1150"><img src="/guides/img/admin-21-tolls-review-desktop-c59d0a1c.jpg" alt="" loading="lazy" decoding="async" width="1440" height="1150"><span class="gd-pin" style="left:42.6%;top:16.8%" aria-hidden="true">1</span><span class="gd-pin" style="left:56.7%;top:43.8%" aria-hidden="true">2</span><span class="gd-pin" style="left:90.3%;top:60.9%" aria-hidden="true">3</span><span class="gd-pin" style="left:76%;top:38%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>Renters matched with high confidence are charged at import, with the notice and the administration fee, when &quot;Charge renters matched with high confidence now&quot; is ticked. Other lines go to the work queue or stay as exceptions with the reason.</div></aside></section><section class="gd-task" id="tolls-and-tickets-deposit-reviews-before-a-release" data-gd-task><h2 class="gd-h2">Deposit reviews before a release</h2><p class="gd-p">Every returned booking with a deposit is reviewed twice before any of the deposit is released: Fleet signs fuel, kilometres, damage, late return, cleaning, tickets and highway tolls against the pickup photos, then Finance double-checks each, checks the toll operator and every ticket place. <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Deposit reviews</b> lists them; each booking has a <b class="gd-ui">Deposit review</b> card. You may sign either side. To release a deposit before the review is done, use the settlement on the booking&#39;s <b class="gd-ui">Money</b> with the reason; it is recorded.</p><p class="gd-p"><b class="gd-ui">Settings</b> &gt; <b class="gd-ui">Program settings</b>: <b class="gd-ui">Deposit review required</b> (on), <b class="gd-ui">Deposit review sweep days</b> (mon,wed,fri), <b class="gd-ui">Deposit review toll url</b>, and <b class="gd-ui">Deposit review ticket places</b>: each place&#39;s name and official lookup link, edited as a list. A place you add applies to the reviews made after the change. <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Countdowns</b> shows the time left on every deposit hold, deposit return and plan payment, soonest first.</p><p class="gd-p">The accident card of a booking with the plan sold with the rental shows the renter&#39;s own policy number and the provider&#39;s claim page (Program settings, accident plan claim url). When the number was not captured at purchase, enter it on the booking&#39;s accident card with <b class="gd-ui">Enter the plan policy number</b>.</p></section><section class="gd-task" id="tolls-and-tickets-407-etr-statements" data-gd-task><h2 class="gd-h2">407 ETR statements</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line&#39;s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental&#39;s start or end, a person confirms who had it; nothing is charged by itself there.</div></li></ol></div></section>');
select app.guide_release_section('va', 'finance', 'chapter', 'chauffeur-requests', 'You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. **Money** opens with a row of tabs on top, as in Admin: **To handle** (payments, deposits, refunds), **By day** (with Today, 7 days, 30 days and 90 days), **All payments**, **Refunds**, **Deposits** and **Reconciliation**. **Owner money** lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.

## Your queue

Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.

![The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.](/guides/img/va-finance-01-queue-desktop-2f37513d.jpg "desktop; size: 1230 940; address: carmacars.ca/va; pins: 1 20.3 24.3")

## Payments by day

**Money**, the **By day** tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.

1. Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press **Show**.
2. Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.
3. At the end of the day count the drawer and press **Record the count**. The difference shows "balanced", or "over" or "short" with the amount.
4. Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press **Approve** or **Decline** with the reason in the same row; above your limit it says an Admin approves. Approved: **Issue the refund**.
5. **Export CSV** gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.

## Payments, deposits, refunds

**Money**, the **To handle** tab.

1. Failed payments: each with the purpose, amount and the bank''s reason.
2. Deposits to take before pickup, and deposits due back.
3. Refunds in progress. Press **Request the refund** and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then **Issue the refund**.
4. Owner invoices that failed, and owner statements to prepare.

![](/guides/img/va-finance-02-money-desktop-486a8fbc.jpg "desktop; size: 1230 865; address: carmacars.ca/va/money; pins: 1 10.6 60.3, 2 72.4 21.6, 3 73.2 33.8, 4 11.0 45.9")

## A payment received another way

An owner or renter paid by e-Transfer, cheque, cash or bank transfer.

1. Owner invoice: on **Payments, deposits, refunds**, find it under Owner invoices owing and press **Record payment**.
2. Renter: beside the failed payment, press **Paid another way**. Or open the booking''s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose **Cash, e-Transfer or another way (record it)** and how it was paid, then record it. Each panel collects its own part only.
3. Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.
4. Add the proof if you have it (a screenshot or a photo of the cheque), then press **Record payment**.

The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.

Each month''s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.


A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking''s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking''s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.
## Cards, holds and deposits given back

On the booking''s Money tab.

1. After the return, **Charge the renter**: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press **Charge $...**. Before the return, Rental charges, **A later charge**, with the same reason list on the renter''s receipt. A deposit that cannot be held: Security deposit, **Charge the card on file as the deposit**.
2. A deposit hold, in the Security deposit panel: **Keep part (damage/fees)** with the amount and the reason from the list (the rest is released), or **Release**. **Hold expired**: nothing can be kept from it; press **Charge the card on file instead** (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.
3. A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press **Returned** with the reference or receipt number.

## Settle a deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: an Admin keeps the whole deposit (**Keep the whole deposit (damage)**) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.
5. Press **Settle**. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## Read a toll notice

1. Open **Tolls and tickets** and press **Read a notice**.
2. Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.
3. Press **Read it**. Then check each line beside the notice and fix what was read wrong.
4. Press **Checked against the notice** on each line (**Leave out** to skip one), then **Save as checked** and **Confirm and import**.

![](/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg "desktop; size: 1230 580; address: carmacars.ca/va/tolls/read; pins: 2 19.5 44.1, 3 4.1 64.8, 4 4.1 89.7")

> Tip: In the work queue, **Match again** retries the match after a fix. Renters matched with high confidence still wait for their dispute: a notice is charged only after its dispute is lost.

![The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice''s plate, date, amount and match.](/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg "desktop; size: 1230 540; address: carmacars.ca/va/tolls; pins: 1 23.6 12.2")

## Dispute or pay, then charge

A notice is disputed only when it has grounds: the plate is not one of our cars, the same charge is already on another notice, or (a parking or traffic ticket) no booking matches it an hour after it was logged. Every other notice is paid and charged to whoever had the car, by itself.

1. Open the notice (**Tolls and tickets**, then **Steps and links** on its row, or the To do''s button). The card **Dispute or pay, then charge** shows the grounds (if any), the steps, which one is next, and every link: the issuer''s page, the notice, the booking, its Money tab and its deposit review.
2. With grounds: a Finance To do **Dispute a toll or ticket** opens. File the dispute on the issuer''s page with the facts from the booking, then press **I filed the dispute** with the grounds and the issuer''s reference. When the issuer decides, press **Dispute won** (closed, nobody pays) or **Dispute lost** (it is paid and charged).
3. Without grounds: nothing to press. To dispute one anyway (the notice itself is wrong), file it and press **I disputed it anyway**.
4. Charging: every hour from 8 am to 9 pm the site charges each confirmed match: the deposit first, and what the deposit does not cover stays owed and the renter gets the pay link by email. A near-edge match waits until a person confirms it. The deposit is never released by this.
5. Paying: an Admin To do **Pay a ticket** (one per 407 statement) opens for every notice without grounds and every lost dispute. The Admin pays it and records the payment. You never pay a notice yourself.
6. Twice or three times a week the deposit check sweep asks for the 407 account and every ticket place. The Finance agent does it: it signs in to 407, downloads every new statement and reads it in, and looks up every plate at each ticket place. A statement read again attaches its copy to the trips already logged, and the hourly run charges them. You can still upload a statement on **Read a notice**.

> Good to know: the km overage, fuel, late return, cleaning and key charges are billed the same way a day after the return. A return with new damage or a missing reading waits for Fleet; one older than 14 days waits for Finance to bill or waive it.

## Reconciliation and Turo trips

1. **Money**, the **Reconciliation** tab: press **Record a processor payout**, then **Match** it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.
2. **Turo trips**: press **Add a trip** for one trip, or paste CSV rows and press **Import**.

![](/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg "desktop; size: 1230 540; address: carmacars.ca/va/turo; pins: 2 95.1 14.8")

## Deposits to release

A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: "Release the deposit for" the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.

1. Open the task: it opens the booking''s **Money** tab.
2. Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.
3. The task closes by itself once nothing is left to give back.

### Card payments outside the site
On a booking''s **Money** tab: **Record card payment** records a card taken in the Airwallex dashboard outside the site (the last 4 digits always; an Airwallex payment id, int_..., checks it, and a deposit hold needs it). On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.

## Deposit holds and partner invoices (release 28)

Deposits stay as holds with Airwallex and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert **Deposit hold not re-authorized**. A **The deposit hold expires soon** To do opens the booking: **Re-authorize the hold** places a new hold on the saved card and releases the old one; or **Keep part (damage/fees)** for only what is owed. A deposit not taken yet: in the Security deposit panel, **Hold on the card on file**. Under **Money** > **Partner invoices** you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.

## Kickbacks and repairs

**Money** > **Kickbacks and repairs**: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under **Partner invoices** and press **Choose the car**. Add a repair cost with **Add a repair cost**; Fleet adds them on the car''s page too.

### A debit deposit''s card fee
A deposit charged (not held) on a debit or prepaid card carries the non-refundable **Card processing fee for a debit deposit**, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.

## Partners, the timesheet and ended trips

1. **Finance** > **Owner money**, the **Rental partners** and **Referral partners** tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.
2. **Hours** > **Timesheet**: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.
3. **Close ended trips**: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.


## Deposit review: double-check, tolls and tickets, then bill or release

Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.

1. Open **Deposits** > **Deposit reviews** and open the booking.
2. Press **Double-check** on each item: read Fleet''s finding and the photos, then **OK** or **Issue** with the amount to bill. Someone else double-checks an item you signed for Fleet.
3. Highway tolls: open the toll operator''s site from the review, search the plate for the rental dates, then double-check the item.
4. **Tickets**: open each place in the list (its official lookup link), search the plate, and press **None found** or **A ticket**. A ticket is logged in **Tolls and tickets** with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.
5. Then open **Money** on the booking: bill what is owed with the charge after the return, or release the deposit.

### Record a payment received
Finance, then Record a payment, records cash, an e-Transfer, a cheque or a card typed in by hand in one short form: the booking number, what it is for (rental and fees, rental, fees, deposit or tip), how it came, the amount, your initials and a note. It goes on the booking at once (Money tab) with your initials in its note.

### Invoices in one place
Finance, then Invoices, lists the three kinds. A renter''s booking invoice opens by booking number. Owner invoices show the latest with their balance (an Admin can add a **New owner invoice** from there). Insurer invoices show the latest with their PDF (an Admin drafts them from a booking billed to an insurer). Each links to its own page; nothing moved.

### The sweep, Monday, Wednesday and Friday
On each sweep day a To do **Deposit check sweep** lists every plate returned since the last sweep and every booking still inside the toll and ticket window. **Deposit reviews** > **This sweep** shows them by plate with every link, so you check them in one go. The days are in Program settings.

The top of **This sweep** shows **Next check** (the next sweep day), our RIN with **Copy RIN**, **Open the 407 ETR account** (check the plate and download the statement there), **Upload a statement or screenshot**, and one button for each city or region''s ticket page. A statement or a screenshot you upload is read and each line is matched to the booking that had the car. A line that matches no booking goes to the Admin at once as an urgent To do.

### Countdowns
**Deposits** > **Countdowns** (and the top of **To handle**, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.

### Do sales too
Under **My numbers** > **Do sales too**, press **I want to do sales too**: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.


## The fuel line on the deposit review (release 35)

The fuel item shows **Suggested** with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking''s Money. A pump receipt still wins: enter it when the car was filled up.

## Statements and payroll (release 35)

- Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.
- Payroll monthly: the run of the month before is ready on the 10th; add any bonus or deduction and its reason before an Admin approves it, or prepare it earlier and send it for approval. An Admin approves and records the payments.
- Field spending (release 50): each expense says whose money paid. You get an alert for each one. To approve their own money, first choose who it is for: **Billed to a renter''s rental** (type the booking number: you get a To do to add the charge and take it from the deposit when it is settled), **Not on rental: employee driving** (type the employee''s name) or **Our own expense**, and check the car''s plate. It never goes on an owner''s statement. Then **Approve**, or **Decline** with the reason (the person sees it). Own money is then owed to the person: **Reimbursements owed** on Payroll and Field spending lists it per person; press **Mark paid back** once it is paid with their pay.
- Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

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

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.

## Evidence for every fee (release 48)

1. A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.
2. A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (**Attach evidence**).
3. When the evidence of a held fee arrives after the Check-out statement, you get **Evidence attached: bill the fee that was waiting**: bill it from the Money tab.
4. Only an Admin charges a fee without its evidence, with the reason.

## Finance dashboard and the bank (release 49)

**Money** > **Finance** is the money of the business on one page, read only: each figure opens the page where it is worked.

1. **Cash position**: the bank balance from the latest RBC import and **Free cash**: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week''s download.
2. **Money in** and **Money out** for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.
3. **Held for others**: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.
4. **HST** for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.
5. **Renter balances overdue** (past the statement''s 7 days) and **Insurer invoices unpaid** by age (0 to 30, 31 to 60, 61 to 90, over 90 days).
6. **Twelve months**: money in, money out and net by month, beside the monthly statement''s net where one is built.

**Bank lines** is the reconciliation:

1. In RBC online banking open the account, **Download transactions**, CSV or OFX (OFX also has the balance), and drop the file on **Import from RBC online banking**. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.
2. A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.
3. **No match**: **Match** shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. **Set aside** a bank fee or a transfer between CarmaCars accounts, saying what it is. **Undo** takes a reason.
4. A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.

## Check e-Transfer (release 49)

Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, **Check e-Transfer**.

1. Open the To do: the booking opens on its **Money** tab. The card shows the amount, what it covers, the sender, who reported it and **Open the screenshot**, and says what **Confirm received** will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).
2. In the bank: type the **Bank reference (optional)**, then **Confirm received**. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment''s proof.
3. Not there: **Not received**, say why, **Send back to the rep**. Nothing is recorded; the rep is told.
4. You never check an e-Transfer you reported yourself.

The bank''s e-Transfer emails and the Interac texts to our phone line make the same **Check e-Transfer** by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter''s open e-Transfer request of that amount. Its card says it came from the bank email (with "sender checked" when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.

## Match e-Transfer

An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.

1. Find the booking (the sender''s name, the amount, the date), then press **Match to a booking** and type its number. It becomes a **Check e-Transfer** on that booking: confirm it there.
2. Not for a booking (a refund from a supplier, the owner moving money): **Not a booking payment**, say what it is. Nothing is recorded. Set aside by mistake or with the wrong reason: the **Finance** page, **Set aside**, under e-Transfer notices set aside type the right reason, then **Change the reason** or **Put back** (it comes back here to match).
3. A **Check e-Transfer** you send back with **Not received** comes back here to match again, so no e-Transfer is left without a To do.


## 407 ETR statements

1. Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).
2. Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line''s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.
3. The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.
4. A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.
5. Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental''s start or end, a person confirms who had it; nothing is charged by itself there.

## Log an expense from the receipt

**Finance** > **Expenses** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose **My own money (pay me back)** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Winter tire fee on a rental

Open the booking''s **Money** tab. In the fees area (shown once, never above the money summary), press the **Winter tire fee** row: it opens the editor that sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## Insurance replacements

**Money** > **Insurance replacements** (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.

1. **Add an insurance replacement**: the renter''s name, the insurer and claim, and the dates are enough. **Paste text** reads an adjuster''s email for you to check (**Use these**). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.
2. On the rental, change any field of the invoice, then **Send as an estimate** or **Send the invoice**, as often as needed: each send is a version with its PDF and what changed. **Extend** moves the return when the insurer authorizes more days, also to a date already passed. **View PDF (latest)** shows the latest changes; **Agreement and invoice (one PDF)** downloads the Blind Spot agreement and the invoice as one file. **This invoice differs from the booking** means the booking changed: press **Use the booking''s figures**.
3. **Set the status** on the claim (Call back needed, Email sent, Still negotiating with insurer, Cheque mailed or Paid, with a note): the list shows it. **Add a note** (kept with its date and your name), mark the cheque mailed with its date and, when it arrives, **Mark the cheque arrived and paid** (Finance or an Admin: it records the payment). **Record a payment** (cheque, e-Transfer, direct deposit; part payments too), **Approved amount**, **Negotiating** and **Write off the rest** with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.
4. **Authorized and billed** on the rental shows what the insurer authorized (rate, days, total, day, reference), what we entered on the invoice and the difference, with a warning when we are above it. **Record an authorization** adds the insurer''s new figures (the vehicle and class authorized too: the insurer''s paperwork names that vehicle, never the car driven); **Extend** adds one for each extension. **Authorized vs billed** on the list downloads every rental as CSV or PDF.



## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.', 'Finance', 'Payments, deposits and refunds, tolls and tickets, reconciliation, the Finance dashboard and Turo trips.',
  'You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.

Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. **Money** opens with a row of tabs on top, as in Admin: **To handle** (payments, deposits, refunds), **By day** (with Today, 7 days, 30 days and 90 days), **All payments**, **Refunds**, **Deposits** and **Reconciliation**. **Owner money** lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.

## Your queue

Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.

![The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.](/guides/img/va-finance-01-queue-desktop-2f37513d.jpg "desktop; size: 1230 940; address: carmacars.ca/va; pins: 1 20.3 24.3")

## Payments by day

**Money**, the **By day** tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.

1. Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press **Show**.
2. Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.
3. At the end of the day count the drawer and press **Record the count**. The difference shows "balanced", or "over" or "short" with the amount.
4. Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press **Approve** or **Decline** with the reason in the same row; above your limit it says an Admin approves. Approved: **Issue the refund**.
5. **Export CSV** gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.

## Payments, deposits, refunds

**Money**, the **To handle** tab.

1. Failed payments: each with the purpose, amount and the bank''s reason.
2. Deposits to take before pickup, and deposits due back.
3. Refunds in progress. Press **Request the refund** and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then **Issue the refund**.
4. Owner invoices that failed, and owner statements to prepare.

![](/guides/img/va-finance-02-money-desktop-486a8fbc.jpg "desktop; size: 1230 865; address: carmacars.ca/va/money; pins: 1 10.6 60.3, 2 72.4 21.6, 3 73.2 33.8, 4 11.0 45.9")

## A payment received another way

An owner or renter paid by e-Transfer, cheque, cash or bank transfer.

1. Owner invoice: on **Payments, deposits, refunds**, find it under Owner invoices owing and press **Record payment**.
2. Renter: beside the failed payment, press **Paid another way**. Or open the booking''s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose **Cash, e-Transfer or another way (record it)** and how it was paid, then record it. Each panel collects its own part only.
3. Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.
4. Add the proof if you have it (a screenshot or a photo of the cheque), then press **Record payment**.

The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.

Each month''s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.


A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking''s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking''s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.
## Cards, holds and deposits given back

On the booking''s Money tab.

1. After the return, **Charge the renter**: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press **Charge $...**. Before the return, Rental charges, **A later charge**, with the same reason list on the renter''s receipt. A deposit that cannot be held: Security deposit, **Charge the card on file as the deposit**.
2. A deposit hold, in the Security deposit panel: **Keep part (damage/fees)** with the amount and the reason from the list (the rest is released), or **Release**. **Hold expired**: nothing can be kept from it; press **Charge the card on file instead** (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.
3. A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press **Returned** with the reference or receipt number.

## Settle a deposit

The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking''s Money tab, under Deposit, press **Settle the deposit**. Issue the Check-out statement first.

1. The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.
2. Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.
3. Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.
4. Damage: an Admin keeps the whole deposit (**Keep the whole deposit (damage)**) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.
5. Press **Settle**. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.

> Good to know: A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.

## Read a toll notice

1. Open **Tolls and tickets** and press **Read a notice**.
2. Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.
3. Press **Read it**. Then check each line beside the notice and fix what was read wrong.
4. Press **Checked against the notice** on each line (**Leave out** to skip one), then **Save as checked** and **Confirm and import**.

![](/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg "desktop; size: 1230 580; address: carmacars.ca/va/tolls/read; pins: 2 19.5 44.1, 3 4.1 64.8, 4 4.1 89.7")

> Tip: In the work queue, **Match again** retries the match after a fix. Renters matched with high confidence still wait for their dispute: a notice is charged only after its dispute is lost.

![The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice''s plate, date, amount and match.](/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg "desktop; size: 1230 540; address: carmacars.ca/va/tolls; pins: 1 23.6 12.2")

## Dispute or pay, then charge

A notice is disputed only when it has grounds: the plate is not one of our cars, the same charge is already on another notice, or (a parking or traffic ticket) no booking matches it an hour after it was logged. Every other notice is paid and charged to whoever had the car, by itself.

1. Open the notice (**Tolls and tickets**, then **Steps and links** on its row, or the To do''s button). The card **Dispute or pay, then charge** shows the grounds (if any), the steps, which one is next, and every link: the issuer''s page, the notice, the booking, its Money tab and its deposit review.
2. With grounds: a Finance To do **Dispute a toll or ticket** opens. File the dispute on the issuer''s page with the facts from the booking, then press **I filed the dispute** with the grounds and the issuer''s reference. When the issuer decides, press **Dispute won** (closed, nobody pays) or **Dispute lost** (it is paid and charged).
3. Without grounds: nothing to press. To dispute one anyway (the notice itself is wrong), file it and press **I disputed it anyway**.
4. Charging: every hour from 8 am to 9 pm the site charges each confirmed match: the deposit first, and what the deposit does not cover stays owed and the renter gets the pay link by email. A near-edge match waits until a person confirms it. The deposit is never released by this.
5. Paying: an Admin To do **Pay a ticket** (one per 407 statement) opens for every notice without grounds and every lost dispute. The Admin pays it and records the payment. You never pay a notice yourself.
6. Twice or three times a week the deposit check sweep asks for the 407 account and every ticket place. The Finance agent does it: when a 407 sign-in is set up it downloads every new statement and reads it in, and looks up every plate at each place that can be searched by plate. Most cities need the ticket number, so a ticket there shows up only when its notice arrives: read every mailed notice in. A statement read again attaches its copy to the trips already logged, and the hourly run charges them. You can still upload a statement on **Read a notice**.

> Good to know: the km overage, fuel, late return, cleaning and key charges are billed the same way a day after the return. A return with new damage or a missing reading waits for Fleet; one older than 14 days waits for Finance to bill or waive it.

## Reconciliation and Turo trips

1. **Money**, the **Reconciliation** tab: press **Record a processor payout**, then **Match** it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.
2. **Turo trips**: press **Add a trip** for one trip, or paste CSV rows and press **Import**.

![](/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg "desktop; size: 1230 540; address: carmacars.ca/va/turo; pins: 2 95.1 14.8")

## Deposits to release

A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: "Release the deposit for" the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.

1. Open the task: it opens the booking''s **Money** tab.
2. Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.
3. The task closes by itself once nothing is left to give back.

### Card payments outside the site
On a booking''s **Money** tab: **Record card payment** records a card taken in the Airwallex dashboard outside the site (the last 4 digits always; an Airwallex payment id, int_..., checks it, and a deposit hold needs it). On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.

## Deposit holds and partner invoices (release 28)

Deposits stay as holds with Airwallex and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert **Deposit hold not re-authorized**. A **The deposit hold expires soon** To do opens the booking: **Re-authorize the hold** places a new hold on the saved card and releases the old one; or **Keep part (damage/fees)** for only what is owed. A deposit not taken yet: in the Security deposit panel, **Hold on the card on file**. Under **Money** > **Partner invoices** you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.

## Kickbacks and repairs

**Money** > **Kickbacks and repairs**: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under **Partner invoices** and press **Choose the car**. Add a repair cost with **Add a repair cost**; Fleet adds them on the car''s page too.

### A debit deposit''s card fee
A deposit charged (not held) on a debit or prepaid card carries the non-refundable **Card processing fee for a debit deposit**, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.

## Partners, the timesheet and ended trips

1. **Finance** > **Owner money**, the **Rental partners** and **Referral partners** tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.
2. **Hours** > **Timesheet**: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.
3. **Close ended trips**: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.


## Deposit review: double-check, tolls and tickets, then bill or release

Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.

1. Open **Deposits** > **Deposit reviews** and open the booking.
2. Press **Double-check** on each item: read Fleet''s finding and the photos, then **OK** or **Issue** with the amount to bill. Someone else double-checks an item you signed for Fleet.
3. Highway tolls: open the toll operator''s site from the review, search the plate for the rental dates, then double-check the item.
4. **Tickets**: open each place in the list (its official lookup link), search the plate, and press **None found** or **A ticket**. A ticket is logged in **Tolls and tickets** with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.
5. Then open **Money** on the booking: bill what is owed with the charge after the return, or release the deposit.

### Record a payment received
Finance, then Record a payment, records cash, an e-Transfer, a cheque or a card typed in by hand in one short form: the booking number, what it is for (rental and fees, rental, fees, deposit or tip), how it came, the amount, your initials and a note. It goes on the booking at once (Money tab) with your initials in its note.

### Invoices in one place
Finance, then Invoices, lists the three kinds. A renter''s booking invoice opens by booking number. Owner invoices show the latest with their balance (an Admin can add a **New owner invoice** from there). Insurer invoices show the latest with their PDF (an Admin drafts them from a booking billed to an insurer). Each links to its own page; nothing moved.

### The sweep, Monday, Wednesday and Friday
On each sweep day a To do **Deposit check sweep** lists every plate returned since the last sweep and every booking still inside the toll and ticket window. **Deposit reviews** > **This sweep** shows them by plate with every link, so you check them in one go. The days are in Program settings.

The top of **This sweep** shows **Next check** (the next sweep day), our RIN with **Copy RIN**, **Open the 407 ETR account** (check the plate and download the statement there), **Upload a statement or screenshot**, and one button for each city or region''s ticket page. A statement or a screenshot you upload is read and each line is matched to the booking that had the car. A line that matches no booking goes to the Admin at once as an urgent To do.

### Countdowns
**Deposits** > **Countdowns** (and the top of **To handle**, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.

### Do sales too
Under **My numbers** > **Do sales too**, press **I want to do sales too**: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.


## The fuel line on the deposit review (release 35)

The fuel item shows **Suggested** with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking''s Money. A pump receipt still wins: enter it when the car was filled up.

## Statements and payroll (release 35)

- Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.
- Payroll monthly: the run of the month before is ready on the 10th; add any bonus or deduction and its reason before an Admin approves it, or prepare it earlier and send it for approval. An Admin approves and records the payments.
- Field spending (release 50): each expense says whose money paid. You get an alert for each one. To approve their own money, first choose who it is for: **Billed to a renter''s rental** (type the booking number: you get a To do to add the charge and take it from the deposit when it is settled), **Not on rental: employee driving** (type the employee''s name) or **Our own expense**, and check the car''s plate. It never goes on an owner''s statement. Then **Approve**, or **Decline** with the reason (the person sees it). Own money is then owed to the person: **Reimbursements owed** on Payroll and Field spending lists it per person; press **Mark paid back** once it is paid with their pay.
- Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.

## Calls first, texts after (release 37)

Your main priority is always to be on the phone with people.

1. Answer a ringing call before anything else, and return a missed call at once.
2. **Call before you text.** On a lead, a renter or a booking, **Call** is the first button and **Text** the second.
3. A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.
4. On your To do and on **Unanswered**, missed calls and call-backs are listed above unanswered texts.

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

## Payments by e-Transfer or cash, deposits and tips

1. **Record a payment**: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.
2. **The deposit by e-Transfer or cash is doubled**: twice the car''s deposit by default (Program settings). The Security deposit card shows both amounts ("Credit card hold $300.00; e-Transfer or cash $600.00 (2x)"), and the renter sees them on the offer and the pay page before paying.
3. **Collect the deposit** > Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says **under, still owed $X** and **Collect the $X still owed** takes the rest); more is held and given back with the deposit (**over, to return $X**).
4. **Change the deposit** on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.
5. **Voided a deposit by mistake?** After the void the deposit is **Not collected** again everywhere (the header too): record it again.
6. **Tips**: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: **Tips** > **Record a tip**. Half goes to the booking''s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (**All to ...**, **Back to the usual split**). A tip is never part of the rental or the owner''s share.
7. A greyed-out button says under it what to do first.

## Evidence for every fee (release 48)

1. A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.
2. A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (**Attach evidence**).
3. When the evidence of a held fee arrives after the Check-out statement, you get **Evidence attached: bill the fee that was waiting**: bill it from the Money tab.
4. Only an Admin charges a fee without its evidence, with the reason.

## Finance dashboard and the bank (release 49)

**Money** > **Finance** is the money of the business on one page, read only: each figure opens the page where it is worked.

1. **Cash position**: the bank balance from the latest RBC import and **Free cash**: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week''s download.
2. **Money in** and **Money out** for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.
3. **Held for others**: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.
4. **HST** for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.
5. **Renter balances overdue** (past the statement''s 7 days) and **Insurer invoices unpaid** by age (0 to 30, 31 to 60, 61 to 90, over 90 days).
6. **Twelve months**: money in, money out and net by month, beside the monthly statement''s net where one is built.

**Bank lines** is the reconciliation:

1. In RBC online banking open the account, **Download transactions**, CSV or OFX (OFX also has the balance), and drop the file on **Import from RBC online banking**. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.
2. A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.
3. **No match**: **Match** shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. **Set aside** a bank fee or a transfer between CarmaCars accounts, saying what it is. **Undo** takes a reason.
4. A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.

## Check e-Transfer (release 49)

Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, **Check e-Transfer**.

1. Open the To do: the booking opens on its **Money** tab. The card shows the amount, what it covers, the sender, who reported it and **Open the screenshot**, and says what **Confirm received** will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).
2. In the bank: type the **Bank reference (optional)**, then **Confirm received**. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment''s proof.
3. Not there: **Not received**, say why, **Send back to the rep**. Nothing is recorded; the rep is told.
4. You never check an e-Transfer you reported yourself.

The bank''s e-Transfer emails and the Interac texts to our phone line make the same **Check e-Transfer** by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter''s open e-Transfer request of that amount. Its card says it came from the bank email (with "sender checked" when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.

## Match e-Transfer

An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.

1. Find the booking (the sender''s name, the amount, the date), then press **Match to a booking** and type its number. It becomes a **Check e-Transfer** on that booking: confirm it there.
2. Not for a booking (a refund from a supplier, the owner moving money): **Not a booking payment**, say what it is. Nothing is recorded. Set aside by mistake or with the wrong reason: the **Finance** page, **Set aside**, under e-Transfer notices set aside type the right reason, then **Change the reason** or **Put back** (it comes back here to match).
3. A **Check e-Transfer** you send back with **Not received** comes back here to match again, so no e-Transfer is left without a To do.


## 407 ETR statements

1. Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).
2. Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line''s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.
3. The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.
4. A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.
5. Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental''s start or end, a person confirms who had it; nothing is charged by itself there.

## Log an expense from the receipt

**Finance** > **Expenses** > **Expenses**, on a phone or a computer.

1. Press **Take a photo** (or **Upload photos**). Add more photos of the same receipt if it is long.
2. The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.
3. Who pays: the car''s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose **My own money (pay me back)** to be paid back.
4. Press **Save**. The expense is listed under Logged from receipts, with its photos.

## Winter tire fee on a rental

Open the booking''s **Money** tab. In the fees area (shown once, never above the money summary), press the **Winter tire fee** row: it opens the editor that sets this rental''s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.

1. It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer''s invoice).
2. The change is kept in the booking''s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.

## Insurance replacements

**Money** > **Insurance replacements** (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.

1. **Add an insurance replacement**: the renter''s name, the insurer and claim, and the dates are enough. **Paste text** reads an adjuster''s email for you to check (**Use these**). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.
2. On the rental, change any field of the invoice, then **Send as an estimate** or **Send the invoice**, as often as needed: each send is a version with its PDF and what changed. **Extend** moves the return when the insurer authorizes more days, also to a date already passed. **View PDF (latest)** shows the latest changes; **Agreement and invoice (one PDF)** downloads the Blind Spot agreement and the invoice as one file. **This invoice differs from the booking** means the booking changed: press **Use the booking''s figures**.
3. **Set the status** on the claim (Call back needed, Email sent, Still negotiating with insurer, Cheque mailed or Paid, with a note): the list shows it. **Add a note** (kept with its date and your name), mark the cheque mailed with its date and, when it arrives, **Mark the cheque arrived and paid** (Finance or an Admin: it records the payment). **Record a payment** (cheque, e-Transfer, direct deposit; part payments too), **Approved amount**, **Negotiating** and **Write off the rest** with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.
4. **Authorized and billed** on the rental shows what the insurer authorized (rate, days, total, day, reference), what we entered on the invoice and the difference, with a warning when we are above it. **Record an authorization** adds the insurer''s new figures (the vehicle and class authorized too: the insurer''s paperwork names that vehicle, never the car driven); **Extend** adds one for each extension. **Authorized vs billed** on the list downloads every rental as CSV or PDF.



## When an insurer''s mail server refuses our email (release 51)

Some insurers'' mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version **bounced** under **Versions sent** with the reason, and writes it in the claim history.

1. If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.
2. Admin gets one urgent To do, "Insurer email bounced", with the reason, the adjuster, the insurer''s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.
3. Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.

> Good to know: A refusal like this is the insurer''s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.',
  '<p class="gd-p">You keep the money right: payments, deposits and refunds, toll notices, processor payouts and Turo trips. There is no commission for Finance, but your help is credited on the booking (Helped by) and on your scorecard.</p><p class="gd-p">Your rail: Queue, Today, Money, Tolls and tickets, Turo trips, Find a renter, Calendar and Scorecard. <b class="gd-ui">Money</b> opens with a row of tabs on top, as in Admin: <b class="gd-ui">To handle</b> (payments, deposits, refunds), <b class="gd-ui">By day</b> (with Today, 7 days, 30 days and 90 days), <b class="gd-ui">All payments</b>, <b class="gd-ui">Refunds</b>, <b class="gd-ui">Deposits</b> and <b class="gd-ui">Reconciliation</b>. <b class="gd-ui">Owner money</b> lists every owner invoice and owner statement. The old Payments by day and Reconciliation addresses open their tabs.</p><section class="gd-task" id="finance-your-queue" data-gd-task><h2 class="gd-h2">Your queue</h2><p class="gd-p">Finance tasks include failed owner debits, toll notices with no match, statements to review and refunds to issue.</p><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/940"><img src="/guides/img/va-finance-01-queue-desktop-2f37513d.jpg" alt="The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below." loading="lazy" decoding="async" width="1230" height="940"><span class="gd-pin" style="left:20.3%;top:24.3%" aria-hidden="true">1</span></div></div><figcaption>The lanes show what Finance handles: payments to fix, refunds waiting, tolls and tickets, deposits to settle and owner statements. Money today counts them below.</figcaption></figure></div></section><section class="gd-task" id="finance-payments-by-day" data-gd-task><h2 class="gd-h2">Payments by day</h2><p class="gd-p"><b class="gd-ui">Money</b>, the <b class="gd-ui">By day</b> tab, is your day in one screen: every payment and refund, by method, with the cash drawer and the refunds to decide.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Choose From and To (today by default) and tick the methods you want (card, e-Transfer, cash, cheque, platform payout, insurer and others; none ticked shows all), then press <b class="gd-ui">Show</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Totals by method: received, refunded and net. Each day: the same by method, the cash expected in the drawer (cash received less cash given back) and the cash counted.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">At the end of the day count the drawer and press <b class="gd-ui">Record the count</b>. The difference shows &quot;balanced&quot;, or &quot;over&quot; or &quot;short&quot; with the amount.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Refunds waiting: every refund asked for anywhere (a cancellation, a booking, Finance), with the policy maths (paid, the tier, the percentage back, what is kept). Press <b class="gd-ui">Approve</b> or <b class="gd-ui">Decline</b> with the reason in the same row; above your limit it says an Admin approves. Approved: <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Export CSV</b> gives the same rows for the bank or the bookkeeper: refunds as negative amounts, holds marked as not money in.</div></li></ol></div></section><section class="gd-task" id="finance-payments-deposits-refunds" data-gd-task><h2 class="gd-h2">Payments, deposits, refunds</h2><p class="gd-p"><b class="gd-ui">Money</b>, the <b class="gd-ui">To handle</b> tab.</p><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Failed payments: each with the purpose, amount and the bank&#39;s reason.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Deposits to take before pickup, and deposits due back.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Refunds in progress. Press <b class="gd-ui">Request the refund</b> and choose What it refunds (the rental charge, delivery or pickup, kilometres, add-ons or other charges); above your limit it waits for an Admin. Then <b class="gd-ui">Issue the refund</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Owner invoices that failed, and owner statements to prepare.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/money</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/865"><img src="/guides/img/va-finance-02-money-desktop-486a8fbc.jpg" alt="" loading="lazy" decoding="async" width="1230" height="865"><span class="gd-pin" style="left:10.6%;top:60.3%" aria-hidden="true">1</span><span class="gd-pin" style="left:72.4%;top:21.6%" aria-hidden="true">2</span><span class="gd-pin" style="left:73.2%;top:33.8%" aria-hidden="true">3</span><span class="gd-pin" style="left:11%;top:45.9%" aria-hidden="true">4</span></div></div></figure></div></section><section class="gd-task" id="finance-a-payment-received-another-way" data-gd-task><h2 class="gd-h2">A payment received another way</h2><p class="gd-p">An owner or renter paid by e-Transfer, cheque, cash or bank transfer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Owner invoice: on <b class="gd-ui">Payments, deposits, refunds</b>, find it under Owner invoices owing and press <b class="gd-ui">Record payment</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Renter: beside the failed payment, press <b class="gd-ui">Paid another way</b>. Or open the booking&#39;s Money tab: in Rental charges press Collect (the amount) rental, or in Security deposit Collect (the amount) deposit, choose <b class="gd-ui">Cash, e-Transfer or another way (record it)</b> and how it was paid, then record it. Each panel collects its own part only.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Choose Paid by, the Date received and the Reference (the cheque number for a cheque). Leave Amount empty for the full balance; type less for a partial payment.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Add the proof if you have it (a screenshot or a photo of the cheque), then press <b class="gd-ui">Record payment</b>.</div></li></ol></div><p class="gd-p">The invoice is marked paid or partly paid, the automatic debit stops for that amount and the owner gets a receipt. Above your single limit the payment needs an Admin. Recorded something wrong? Ask an Admin to void it; you cannot void a payment.</p><p class="gd-p">Each month&#39;s payments recorded by hand are listed under Reconciliation, with the totals by method, to check against the bank.</p><p class="gd-p">A pay link for the rental, the fees or the balance asks for what is owed and never more (release 48): the booking&#39;s total less every payment of it, refunds counted back. After a change to the total, the link is for the difference. A booking paid in full gets no balance link: anything on top is a later charge, with its reason. A new link replaces any open one for the booking&#39;s money, and a link still open when a payment lands is cancelled by itself (the booking history says so), so the renter is never charged twice.</p></section><section class="gd-task" id="finance-cards-holds-and-deposits-given-back" data-gd-task><h2 class="gd-h2">Cards, holds and deposits given back</h2><p class="gd-p">On the booking&#39;s Money tab.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">After the return, <b class="gd-ui">Charge the renter</b>: the Reason from the list (Other with its note), the Amount, and the line that says where the money comes from (the deposit hold while it is valid, else the card on file, else a pay link) before you press <b class="gd-ui">Charge $...</b>. Before the return, Rental charges, <b class="gd-ui">A later charge</b>, with the same reason list on the renter&#39;s receipt. A deposit that cannot be held: Security deposit, <b class="gd-ui">Charge the card on file as the deposit</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A deposit hold, in the Security deposit panel: <b class="gd-ui">Keep part (damage/fees)</b> with the amount and the reason from the list (the rest is released), or <b class="gd-ui">Release</b>. <b class="gd-ui">Hold expired</b>: nothing can be kept from it; press <b class="gd-ui">Charge the card on file instead</b> (the amount and the reason are filled in). While the car is out, inside the toll window or while something is open, both wait for the settlement; an Admin may do it with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A deposit taken in cash or by e-Transfer is given back the same way: the task Give the deposit back the way it came; then press <b class="gd-ui">Returned</b> with the reference or receipt number.</div></li></ol></div></section><section class="gd-task" id="finance-settle-a-deposit" data-gd-task><h2 class="gd-h2">Settle a deposit</h2><p class="gd-p">The deposit is never given back by itself. Finance or an Admin settles it after the return: on the booking&#39;s Money tab, under Deposit, press <b class="gd-ui">Settle the deposit</b>. Issue the Check-out statement first.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">The form shows the deposit, what is still available, the charges owed from the statement and what is taken from the deposit for them. What the deposit does not cover is charged to the card on file; with no card (or a card declined), the renter gets a pay link by email and text, and Finance has a task until it is paid.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Tolls and tickets can take up to 7 days to come in. Inside that window the whole rest of the deposit is filled in as the hold-back, until the window ends. To give it back sooner, tick Release now anyway: a toll that comes in later is charged to the card on file.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Something still open keeps the whole deposit: an incident, a claim, new damage at the return not priced, damage found later not billed, a toll or ticket on the car during the rental not matched or not charged, a card dispute, or charges not on a statement yet. The form lists them. Only an Admin can release part of it, with the reason; it is recorded.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Damage: an Admin keeps the whole deposit (<b class="gd-ui">Keep the whole deposit (damage)</b>) or bills a damage charge up to the $2,500 deductible. Ask an Admin, with the photos.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Press <b class="gd-ui">Settle</b>. The money moves at Airwallex at once: the charges are collected and what is not owed is refunded or the hold released. A step Airwallex refuses is tried again by itself, and Finance gets a task if it keeps failing.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A card hold lapses after about 30 days on Visa, Mastercard, Amex and Discover cards, and about 7 days otherwise. While the car is out, or returned and not settled, the hold is collected in full a day and a half before it lapses: that keeps the money, and the settlement refunds what is not owed. A hold that lapses anyway is charged to the saved card, and Finance is told at once.</div></aside></section><section class="gd-task" id="finance-read-a-toll-notice" data-gd-task><h2 class="gd-h2">Read a toll notice</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Tolls and tickets</b> and press <b class="gd-ui">Read a notice</b>.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Choose the file: a PDF, a photo or a CSV, under 15 MB. Leave the reading profile to find it from the text.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Press <b class="gd-ui">Read it</b>. Then check each line beside the notice and fix what was read wrong.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Checked against the notice</b> on each line (<b class="gd-ui">Leave out</b> to skip one), then <b class="gd-ui">Save as checked</b> and <b class="gd-ui">Confirm and import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/tolls/read</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/580"><img src="/guides/img/va-finance-04-tolls-read-desktop-aa04a6b2.jpg" alt="" loading="lazy" decoding="async" width="1230" height="580"><span class="gd-pin" style="left:19.5%;top:44.1%" aria-hidden="true">2</span><span class="gd-pin" style="left:4.1%;top:64.8%" aria-hidden="true">3</span><span class="gd-pin" style="left:4.1%;top:89.7%" aria-hidden="true">4</span></div></div></figure></div><aside class="gd-box"><span class="gd-lbl">Tip</span><div>In the work queue, <b class="gd-ui">Match again</b> retries the match after a fix. Renters matched with high confidence still wait for their dispute: a notice is charged only after its dispute is lost.</div></aside><div class="gd-figblock"><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/tolls</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/540"><img src="/guides/img/va-finance-03-tolls-desktop-37b6f99c.jpg" alt="The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice&#39;s plate, date, amount and match." loading="lazy" decoding="async" width="1230" height="540"><span class="gd-pin" style="left:23.6%;top:12.2%" aria-hidden="true">1</span></div></div><figcaption>The work queue: Unmatched, Needs review, Matched not charged and Disputed, with each notice&#39;s plate, date, amount and match.</figcaption></figure></div></section><section class="gd-task" id="finance-dispute-or-pay-then-charge" data-gd-task><h2 class="gd-h2">Dispute or pay, then charge</h2><p class="gd-p">A notice is disputed only when it has grounds: the plate is not one of our cars, the same charge is already on another notice, or (a parking or traffic ticket) no booking matches it an hour after it was logged. Every other notice is paid and charged to whoever had the car, by itself.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the notice (<b class="gd-ui">Tolls and tickets</b>, then <b class="gd-ui">Steps and links</b> on its row, or the To do&#39;s button). The card <b class="gd-ui">Dispute or pay, then charge</b> shows the grounds (if any), the steps, which one is next, and every link: the issuer&#39;s page, the notice, the booking, its Money tab and its deposit review.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">With grounds: a Finance To do <b class="gd-ui">Dispute a toll or ticket</b> opens. File the dispute on the issuer&#39;s page with the facts from the booking, then press <b class="gd-ui">I filed the dispute</b> with the grounds and the issuer&#39;s reference. When the issuer decides, press <b class="gd-ui">Dispute won</b> (closed, nobody pays) or <b class="gd-ui">Dispute lost</b> (it is paid and charged).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Without grounds: nothing to press. To dispute one anyway (the notice itself is wrong), file it and press <b class="gd-ui">I disputed it anyway</b>.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Charging: every hour from 8 am to 9 pm the site charges each confirmed match: the deposit first, and what the deposit does not cover stays owed and the renter gets the pay link by email. A near-edge match waits until a person confirms it. The deposit is never released by this.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Paying: an Admin To do <b class="gd-ui">Pay a ticket</b> (one per 407 statement) opens for every notice without grounds and every lost dispute. The Admin pays it and records the payment. You never pay a notice yourself.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t">Twice or three times a week the deposit check sweep asks for the 407 account and every ticket place. The Finance agent does it: when a 407 sign-in is set up it downloads every new statement and reads it in, and looks up every plate at each place that can be searched by plate. Most cities need the ticket number, so a ticket there shows up only when its notice arrives: read every mailed notice in. A statement read again attaches its copy to the trips already logged, and the hourly run charges them. You can still upload a statement on <b class="gd-ui">Read a notice</b>.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>the km overage, fuel, late return, cleaning and key charges are billed the same way a day after the return. A return with new damage or a missing reading waits for Fleet; one older than 14 days waits for Finance to bill or waive it.</div></aside></section><section class="gd-task" id="finance-reconciliation-and-turo-trips" data-gd-task><h2 class="gd-h2">Reconciliation and Turo trips</h2><div class="gd-stepblock gd-stepblock--below"><div class="gd-stepcol"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Money</b>, the <b class="gd-ui">Reconciliation</b> tab: press <b class="gd-ui">Record a processor payout</b>, then <b class="gd-ui">Match</b> it to the payments it contains. Anything still unmatched at the closing check goes to an Admin.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Turo trips</b>: press <b class="gd-ui">Add a trip</b> for one trip, or paste CSV rows and press <b class="gd-ui">Import</b>.</div></li></ol></div><figure class="gd-fig gd-fig--desk"><div class="gd-browser"><div class="gd-bar" aria-hidden="true"><i></i><i></i><i></i><span class="gd-addr">carmacars.ca/va/turo</span></div><div class="gd-imgwrap" style="aspect-ratio:1230/540"><img src="/guides/img/va-finance-06-turo-desktop-b59cc7f9.jpg" alt="" loading="lazy" decoding="async" width="1230" height="540"><span class="gd-pin" style="left:95.1%;top:14.8%" aria-hidden="true">2</span></div></div></figure></div></section><section class="gd-task" id="finance-deposits-to-release" data-gd-task><h2 class="gd-h2">Deposits to release</h2><p class="gd-p">A deposit is never released by itself. Each morning the system puts one task in your queue for every deposit due back: &quot;Release the deposit for&quot; the booking, with the amount and the day it is due (7 business days after the check-out, or after the return when no check-out was recorded). On the day, and every day after, you and the Admins also get a notice in the portal. Nothing is emailed.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the task: it opens the booking&#39;s <b class="gd-ui">Money</b> tab.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Settle the deposit: apply what is owed, hold back what an open item needs, release the rest.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The task closes by itself once nothing is left to give back.</div></li></ol></div><h3 class="gd-h3">Card payments outside the site</h3><p class="gd-p">On a booking&#39;s <b class="gd-ui">Money</b> tab: <b class="gd-ui">Record card payment</b> records a card taken in the Airwallex dashboard outside the site (the last 4 digits always; an Airwallex payment id, int_..., checks it, and a deposit hold needs it). On a credit card coverage rental the whole rental is paid on the same card: another card is refused with the reason, and only an Admin can allow another one.</p></section><section class="gd-task" id="finance-deposit-holds-and-partner-invoices-release-28" data-gd-task><h2 class="gd-h2">Deposit holds and partner invoices (release 28)</h2><p class="gd-p">Deposits stay as holds with Airwallex and are never captured by itself. A job re-authorizes a hold by itself about 24 hours before it expires; when it cannot, you get the alert <b class="gd-ui">Deposit hold not re-authorized</b>. A <b class="gd-ui">The deposit hold expires soon</b> To do opens the booking: <b class="gd-ui">Re-authorize the hold</b> places a new hold on the saved card and releases the old one; or <b class="gd-ui">Keep part (damage/fees)</b> for only what is owed. A deposit not taken yet: in the Security deposit panel, <b class="gd-ui">Hold on the card on file</b>. Under <b class="gd-ui">Money</b> &gt; <b class="gd-ui">Partner invoices</b> you write invoices to body shops, tow trucks and storage yards for their kickback, send them, record the cheques and e-Transfers that come in, and export the CSV for the bookkeeper.</p></section><section class="gd-task" id="finance-kickbacks-and-repairs" data-gd-task><h2 class="gd-h2">Kickbacks and repairs</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Kickbacks and repairs</b>: the kickbacks received on partner invoices (before HST) and the repair costs paid by CarmaCars for a period, by owner and by car, with the CSV. An invoice with no car counts nowhere until you choose it: open the invoice under <b class="gd-ui">Partner invoices</b> and press <b class="gd-ui">Choose the car</b>. Add a repair cost with <b class="gd-ui">Add a repair cost</b>; Fleet adds them on the car&#39;s page too.</p><h3 class="gd-h3">A debit deposit&#39;s card fee</h3><p class="gd-p">A deposit charged (not held) on a debit or prepaid card carries the non-refundable <b class="gd-ui">Card processing fee for a debit deposit</b>, shown on its line in the history and on the receipt. The deposit refund returns the deposit only.</p></section><section class="gd-task" id="finance-partners-the-timesheet-and-ended-trips" data-gd-task><h2 class="gd-h2">Partners, the timesheet and ended trips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Owner money</b>, the <b class="gd-ui">Rental partners</b> and <b class="gd-ui">Referral partners</b> tabs: the rental partners (their pages, cars, rates, invoices) and the referral partners (kickbacks, payments), with every action an Admin has there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Hours</b> &gt; <b class="gd-ui">Timesheet</b>: the hours customer service, Fleet and Finance clocked. Add forgotten hours or void a wrong entry, with the reason.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Close ended trips</b>: mark trips that ended and were never closed, and choose the deposit decision. An Admin presses Release; nothing is released by itself.</div></li></ol></div></section><section class="gd-task" id="finance-deposit-review-double-check-tolls-and-tickets-then-bill-or-r" data-gd-task><h2 class="gd-h2">Deposit review: double-check, tolls and tickets, then bill or release</h2><p class="gd-p">Once Fleet signed every item of a returned booking you get a To do to double-check the deposit review. The deposit stays held until you signed every item too; only an Admin can release it earlier, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open <b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Deposit reviews</b> and open the booking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Press <b class="gd-ui">Double-check</b> on each item: read Fleet&#39;s finding and the photos, then <b class="gd-ui">OK</b> or <b class="gd-ui">Issue</b> with the amount to bill. Someone else double-checks an item you signed for Fleet.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Highway tolls: open the toll operator&#39;s site from the review, search the plate for the rental dates, then double-check the item.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Tickets</b>: open each place in the list (its official lookup link), search the plate, and press <b class="gd-ui">None found</b> or <b class="gd-ui">A ticket</b>. A ticket is logged in <b class="gd-ui">Tolls and tickets</b> with the place and the plate and matched to the booking there. The Tickets item waits until every place is checked.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Then open <b class="gd-ui">Money</b> on the booking: bill what is owed with the charge after the return, or release the deposit.</div></li></ol></div><h3 class="gd-h3">Record a payment received</h3><p class="gd-p">Finance, then Record a payment, records cash, an e-Transfer, a cheque or a card typed in by hand in one short form: the booking number, what it is for (rental and fees, rental, fees, deposit or tip), how it came, the amount, your initials and a note. It goes on the booking at once (Money tab) with your initials in its note.</p><h3 class="gd-h3">Invoices in one place</h3><p class="gd-p">Finance, then Invoices, lists the three kinds. A renter&#39;s booking invoice opens by booking number. Owner invoices show the latest with their balance (an Admin can add a <b class="gd-ui">New owner invoice</b> from there). Insurer invoices show the latest with their PDF (an Admin drafts them from a booking billed to an insurer). Each links to its own page; nothing moved.</p><h3 class="gd-h3">The sweep, Monday, Wednesday and Friday</h3><p class="gd-p">On each sweep day a To do <b class="gd-ui">Deposit check sweep</b> lists every plate returned since the last sweep and every booking still inside the toll and ticket window. <b class="gd-ui">Deposit reviews</b> &gt; <b class="gd-ui">This sweep</b> shows them by plate with every link, so you check them in one go. The days are in Program settings.</p><p class="gd-p">The top of <b class="gd-ui">This sweep</b> shows <b class="gd-ui">Next check</b> (the next sweep day), our RIN with <b class="gd-ui">Copy RIN</b>, <b class="gd-ui">Open the 407 ETR account</b> (check the plate and download the statement there), <b class="gd-ui">Upload a statement or screenshot</b>, and one button for each city or region&#39;s ticket page. A statement or a screenshot you upload is read and each line is matched to the booking that had the car. A line that matches no booking goes to the Admin at once as an urgent To do.</p><h3 class="gd-h3">Countdowns</h3><p class="gd-p"><b class="gd-ui">Deposits</b> &gt; <b class="gd-ui">Countdowns</b> (and the top of <b class="gd-ui">To handle</b>, and each booking) shows the time left before each deposit hold expires (with when the automatic re-authorization runs, 24 hours before), before each deposit is due back to the renter, and before the next payment of a weekly, biweekly or monthly plan. Red is within 24 hours or late, amber within 48. Sort by any column. You get an alert at 48 and 24 hours, and the counts are in your morning digest.</p><h3 class="gd-h3">Do sales too</h3><p class="gd-p">Under <b class="gd-ui">My numbers</b> &gt; <b class="gd-ui">Do sales too</b>, press <b class="gd-ui">I want to do sales too</b>: the Sales path is added to your academy (your Finance work is never held by it), and the Sales pages open once you pass it.</p></section><section class="gd-task" id="finance-the-fuel-line-on-the-deposit-review-release-35" data-gd-task><h2 class="gd-h2">The fuel line on the deposit review (release 35)</h2><p class="gd-p">The fuel item shows <b class="gd-ui">Suggested</b> with its working: the tank x the fuel missing x the pump price x 1.25, plus the $20 refuelling fee. It is a line on the return charges, never charged by itself: sign the item, then bill it with the rest from the booking&#39;s Money. A pump receipt still wins: enter it when the car was filled up.</p></section><section class="gd-task" id="finance-statements-and-payroll-release-35" data-gd-task><h2 class="gd-h2">Statements and payroll (release 35)</h2><ul class="gd-ul"><li>Statements cover the 8th to the 7th, paid on the 10th; amounts not yet collected from the renter are listed apart and paid on the statement after they come in.</li><li>Payroll monthly: the run of the month before is ready on the 10th; add any bonus or deduction and its reason before an Admin approves it, or prepare it earlier and send it for approval. An Admin approves and records the payments.</li><li>Field spending (release 50): each expense says whose money paid. You get an alert for each one. To approve their own money, first choose who it is for: <b class="gd-ui">Billed to a renter&#39;s rental</b> (type the booking number: you get a To do to add the charge and take it from the deposit when it is settled), <b class="gd-ui">Not on rental: employee driving</b> (type the employee&#39;s name) or <b class="gd-ui">Our own expense</b>, and check the car&#39;s plate. It never goes on an owner&#39;s statement. Then <b class="gd-ui">Approve</b>, or <b class="gd-ui">Decline</b> with the reason (the person sees it). Own money is then owed to the person: <b class="gd-ui">Reimbursements owed</b> on Payroll and Field spending lists it per person; press <b class="gd-ui">Mark paid back</b> once it is paid with their pay.</li><li>Email: Settings, Usage shows the real daily capacity of our sending services together; nothing to count by hand.</li></ul></section><section class="gd-task" id="finance-calls-first-texts-after-release-37" data-gd-task><h2 class="gd-h2">Calls first, texts after (release 37)</h2><p class="gd-p">Your main priority is always to be on the phone with people.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Answer a ringing call before anything else, and return a missed call at once.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Call before you text.</b> On a lead, a renter or a booking, <b class="gd-ui">Call</b> is the first button and <b class="gd-ui">Text</b> the second.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A text is a follow-up: after a call attempt (no answer, a voicemail left), or when the person asked for a text.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">On your To do and on <b class="gd-ui">Unanswered</b>, missed calls and call-backs are listed above unanswered texts.</div></li></ol></div></section><section class="gd-task" id="finance-a-late-return-is-a-choice-release-42" data-gd-task><h2 class="gd-h2">A late return is a choice (release 42)</h2><p class="gd-p">A car that comes back after the grace period is never charged by itself. The booking shows <b class="gd-ui">Late return</b> with how late the car was and five choices, each with what it costs:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Charge as an extension</b>: every started day late at the booking&#39;s daily rate, as an extension would have cost.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Charge extra days</b>: you choose the days, from 1 up to the started days, at the daily rate.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Charge the late return fee</b>: the fee of the rental terms (whole days at the daily rate, the started hours after them at the hourly fee, capped a day).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Charge a custom amount</b>: type the amount before tax and what it is for. The renter sees the reason.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Waive it</b>: no charge, with the reason.</div></li></ol></div><p class="gd-p">Press <b class="gd-ui">Save the late return charge</b>. The charge goes on the return statement and is taken as every return charge is: from the deposit, then the card on file, then a pay link. The renter gets a message on the booking that says what was chosen, and the booking history keeps who chose and why.</p><p class="gd-p">Until someone chooses, nothing is charged for the late return and Fleet has the To do &quot;Late return: choose the charge&quot;. Field staff can choose on the return screen as they complete the return.</p><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A custom amount above your single limit, and a waiver by anyone other than an Admin, Finance or Fleet, waits for an Admin: they get the To do &quot;Late return: approve the charge&quot; and press <b class="gd-ui">Approve as asked</b>, or choose another way. Only an Admin changes a late return that is already decided, and not once it is on a statement or paid.</div></aside></section><section class="gd-task" id="finance-payments-by-e-transfer-or-cash-deposits-and-tips" data-gd-task><h2 class="gd-h2">Payments by e-Transfer or cash, deposits and tips</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Record a payment</b>: a payment of the whole total pays every line of the booking (the rental, short notice, the young driver fee, the Protection Plan), whichever part you record it for. When nothing is open, a booking waiting for payment is confirmed by itself.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">The deposit by e-Transfer or cash is doubled</b>: twice the car&#39;s deposit by default (Program settings). The Security deposit card shows both amounts (&quot;Credit card hold $300.00; e-Transfer or cash $600.00 (2x)&quot;), and the renter sees them on the offer and the pay page before paying.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Collect the deposit</b> &gt; Cash or e-Transfer: leave the amount empty to take what is owed. Less is recorded as a part (the card says <b class="gd-ui">under, still owed $X</b> and <b class="gd-ui">Collect the $X still owed</b> takes the rest); more is held and given back with the deposit (<b class="gd-ui">over, to return $X</b>).</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Change the deposit</b> on Edit booking (an Admin, with the reason), even while the booking waits for payment: the Money tab, the deposit link and Collect $X deposit follow at once.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Voided a deposit by mistake?</b> After the void the deposit is <b class="gd-ui">Not collected</b> again everywhere (the header too): record it again.</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Tips</b>: the renter can add one when paying, on the receipt and from the after-trip email. A tip in cash or by e-Transfer: <b class="gd-ui">Tips</b> &gt; <b class="gd-ui">Record a tip</b>. Half goes to the booking&#39;s salesperson and half to the staff member at the handover; with no staff salesperson (a direct booking) CarmaCars keeps that half; one person who did both gets it all. An Admin can give one tip another split (<b class="gd-ui">All to ...</b>, <b class="gd-ui">Back to the usual split</b>). A tip is never part of the rental or the owner&#39;s share.</div></li><li><span class="gd-n" aria-hidden="true">7</span><div class="gd-t">A greyed-out button says under it what to do first.</div></li></ol></div></section><section class="gd-task" id="finance-evidence-for-every-fee-release-48" data-gd-task><h2 class="gd-h2">Evidence for every fee (release 48)</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">A fee waiting for its evidence stays off the statement; the rest goes as usual. Issuing a statement with only such a fee says what is missing.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A To do in the Finance queue asks for a toll or ticket notice, a receipt or an invoice. Attach it on the Money tab (<b class="gd-ui">Attach evidence</b>).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">When the evidence of a held fee arrives after the Check-out statement, you get <b class="gd-ui">Evidence attached: bill the fee that was waiting</b>: bill it from the Money tab.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Only an Admin charges a fee without its evidence, with the reason.</div></li></ol></div></section><section class="gd-task" id="finance-finance-dashboard-and-the-bank-release-49" data-gd-task><h2 class="gd-h2">Finance dashboard and the bank (release 49)</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Finance</b> is the money of the business on one page, read only: each figure opens the page where it is worked.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Cash position</b>: the bank balance from the latest RBC import and <b class="gd-ui">Free cash</b>: all of that less the deposits held as cash, the owner payouts due, the refunds owed and the HST owed. An account whose balance is more than a week old is marked: import this week&#39;s download.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t"><b class="gd-ui">Money in</b> and <b class="gd-ui">Money out</b> for the month (Earlier month, Later month): rentals and charges taken, owner fees, insurers, tips (for the staff, never revenue); owner payouts due and paid on the 10th, commissions, expenses with HST and refunds.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Held for others</b>: deposits held as cash (owed back unless applied), deposit holds on cards (not money in the bank), what is kept back for claims and tolls, and refunds owed.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">HST</b> for the quarter: collected (renters, owners, insurers) less paid (expenses, payouts to registered owners) is what is owed. An Insurance Fee never carries HST: a line that does is listed in red to correct.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t"><b class="gd-ui">Renter balances overdue</b> (past the statement&#39;s 7 days) and <b class="gd-ui">Insurer invoices unpaid</b> by age (0 to 30, 31 to 60, 61 to 90, over 90 days).</div></li><li><span class="gd-n" aria-hidden="true">6</span><div class="gd-t"><b class="gd-ui">Twelve months</b>: money in, money out and net by month, beside the monthly statement&#39;s net where one is built.</div></li></ol></div><p class="gd-p"><b class="gd-ui">Bank lines</b> is the reconciliation:</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">In RBC online banking open the account, <b class="gd-ui">Download transactions</b>, CSV or OFX (OFX also has the balance), and drop the file on <b class="gd-ui">Import from RBC online banking</b>. The file stays on your computer; only its lines are saved, with the last four digits of the account. Importing the same days again adds nothing. With a CSV, type the balance shown in online banking.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">A line that fits exactly one record matches by itself: money in from a card payout, an e-Transfer, bank transfer or cheque recorded on a booking or owner invoice, or an insurer invoice; money out to an owner payout, a commission or referral partner payout, an expense or a refund sent by transfer.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">No match</b>: <b class="gd-ui">Match</b> shows the records that fit (amount, and a date within a few days), nearest first: pick one. Nothing fits: record the payment, payout or expense first, then match. <b class="gd-ui">Set aside</b> a bank fee or a transfer between CarmaCars accounts, saying what it is. <b class="gd-ui">Undo</b> takes a reason.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A line with no match after two days is a To do for Finance and in the Finance morning email; matching it closes the To do. Every step is in the audit log.</div></li></ol></div></section><section class="gd-task" id="finance-check-e-transfer-release-49" data-gd-task><h2 class="gd-h2">Check e-Transfer (release 49)</h2><p class="gd-p">Sales reports an e-Transfer a renter sent, with the screenshot; nothing is recorded until you check the bank. You get an alert and a To do, <b class="gd-ui">Check e-Transfer</b>.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Open the To do: the booking opens on its <b class="gd-ui">Money</b> tab. The card shows the amount, what it covers, the sender, who reported it and <b class="gd-ui">Open the screenshot</b>, and says what <b class="gd-ui">Confirm received</b> will record (for both, the deposit part is the deposit still owed by e-Transfer and the rest is the rental and fees).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">In the bank: type the <b class="gd-ui">Bank reference (optional)</b>, then <b class="gd-ui">Confirm received</b>. It is recorded as Record a payment does (method e-Transfer; your single limit applies) and a booking waiting for payment with nothing open is confirmed. The screenshot becomes the payment&#39;s proof.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Not there: <b class="gd-ui">Not received</b>, say why, <b class="gd-ui">Send back to the rep</b>. Nothing is recorded; the rep is told.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">You never check an e-Transfer you reported yourself.</div></li></ol></div><p class="gd-p">The bank&#39;s e-Transfer emails and the Interac texts to our phone line make the same <b class="gd-ui">Check e-Transfer</b> by themselves: the site finds the booking from the booking number in the e-Transfer message, or from the renter&#39;s open e-Transfer request of that amount. Its card says it came from the bank email (with &quot;sender checked&quot; when Google confirmed the email came from Interac). Check the bank and confirm it in one tap as above. Nothing is recorded until you do.</p></section><section class="gd-task" id="finance-match-e-transfer" data-gd-task><h2 class="gd-h2">Match e-Transfer</h2><p class="gd-p">An e-Transfer arrived and the site could not find its booking (no booking number in the message, or two bookings could fit). You get an email and a To do titled Match e-Transfer, with the amount, the sender, the message and why.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Find the booking (the sender&#39;s name, the amount, the date), then press <b class="gd-ui">Match to a booking</b> and type its number. It becomes a <b class="gd-ui">Check e-Transfer</b> on that booking: confirm it there.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Not for a booking (a refund from a supplier, the owner moving money): <b class="gd-ui">Not a booking payment</b>, say what it is. Nothing is recorded. Set aside by mistake or with the wrong reason: the <b class="gd-ui">Finance</b> page, <b class="gd-ui">Set aside</b>, under e-Transfer notices set aside type the right reason, then <b class="gd-ui">Change the reason</b> or <b class="gd-ui">Put back</b> (it comes back here to match).</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">A <b class="gd-ui">Check e-Transfer</b> you send back with <b class="gd-ui">Not received</b> comes back here to match again, so no e-Transfer is left without a To do.</div></li></ol></div></section><section class="gd-task" id="finance-407-etr-statements" data-gd-task><h2 class="gd-h2">407 ETR statements</h2><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Read the statement PDF or its CSV download (the PDF and the CSV of one statement are the same trips: read one of them).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Each trip is read from its column: the date and the entry time, the plate (from its own column, or the Licence Plate line above its trips), the entry and the exit, and the toll with its camera and trip toll charges. The line&#39;s amount is what the renter owes for the trip; Of which fees is the camera and trip toll charges. A distance is never read as money.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">The monthly account fee and a late payment charge are not trips: they are listed under the read as left out.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">A credit or a reversal is left out and said. A line whose charges do not add up to its total is marked for you to check.</div></li><li><span class="gd-n" aria-hidden="true">5</span><div class="gd-t">Each trip goes to whoever had the car at that minute. Within the boundary margin of Program settings (30 minutes) of a rental&#39;s start or end, a person confirms who had it; nothing is charged by itself there.</div></li></ol></div></section><section class="gd-task" id="finance-log-an-expense-from-the-receipt" data-gd-task><h2 class="gd-h2">Log an expense from the receipt</h2><p class="gd-p"><b class="gd-ui">Finance</b> &gt; <b class="gd-ui">Expenses</b> &gt; <b class="gd-ui">Expenses</b>, on a phone or a computer.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">Press <b class="gd-ui">Take a photo</b> (or <b class="gd-ui">Upload photos</b>). Add more photos of the same receipt if it is long.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The amount before tax, the HST, the date, the shop, the category and the car are read from the photo. Check each one; anything not read clearly is said above the fields.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Who pays: the car&#39;s owner (it goes on their next statement as a cost, with the receipt in their documents, and they get an email) or CarmaCars (a company expense on the car). Choose <b class="gd-ui">My own money (pay me back)</b> to be paid back.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t">Press <b class="gd-ui">Save</b>. The expense is listed under Logged from receipts, with its photos.</div></li></ol></div></section><section class="gd-task" id="finance-winter-tire-fee-on-a-rental" data-gd-task><h2 class="gd-h2">Winter tire fee on a rental</h2><p class="gd-p">Open the booking&#39;s <b class="gd-ui">Money</b> tab. In the fees area (shown once, never above the money summary), press the <b class="gd-ui">Winter tire fee</b> row: it opens the editor that sets this rental&#39;s rate a day (0 removes the tires) and, if needed, a cap for the rental, with the reason.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">It works on a rental the renter pays and on an insurer-billed rental (the tires are then one of the charges on the insurer&#39;s invoice).</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">The change is kept in the booking&#39;s history with who made it and why, and the total is worked out again. The renter of a rental they pay gets an email.</div></li></ol></div></section><section class="gd-task" id="finance-insurance-replacements" data-gd-task><h2 class="gd-h2">Insurance replacements</h2><p class="gd-p"><b class="gd-ui">Money</b> &gt; <b class="gd-ui">Insurance replacements</b> (customer service: the button on Bookings) lists every rental an insurer pays for, with its claim, car, dates, invoice versions, what was billed, approved and paid, and the aging.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t"><b class="gd-ui">Add an insurance replacement</b>: the renter&#39;s name, the insurer and claim, and the dates are enough. <b class="gd-ui">Paste text</b> reads an adjuster&#39;s email for you to check (<b class="gd-ui">Use these</b>). A car not in the fleet is typed in (year, make and model; the plate when known) and stays off the calendar and owner notices. Type the rate a day or the total: the other fills in. Dates in the past are fine: the rental stays open (on rent) until closed by hand.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">On the rental, change any field of the invoice, then <b class="gd-ui">Send as an estimate</b> or <b class="gd-ui">Send the invoice</b>, as often as needed: each send is a version with its PDF and what changed. <b class="gd-ui">Extend</b> moves the return when the insurer authorizes more days, also to a date already passed. <b class="gd-ui">View PDF (latest)</b> shows the latest changes; <b class="gd-ui">Agreement and invoice (one PDF)</b> downloads the Blind Spot agreement and the invoice as one file. <b class="gd-ui">This invoice differs from the booking</b> means the booking changed: press <b class="gd-ui">Use the booking&#39;s figures</b>.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t"><b class="gd-ui">Set the status</b> on the claim (Call back needed, Email sent, Still negotiating with insurer, Cheque mailed or Paid, with a note): the list shows it. <b class="gd-ui">Add a note</b> (kept with its date and your name), mark the cheque mailed with its date and, when it arrives, <b class="gd-ui">Mark the cheque arrived and paid</b> (Finance or an Admin: it records the payment). <b class="gd-ui">Record a payment</b> (cheque, e-Transfer, direct deposit; part payments too), <b class="gd-ui">Approved amount</b>, <b class="gd-ui">Negotiating</b> and <b class="gd-ui">Write off the rest</b> with the reason. Customer service adds and edits rentals; Finance sends invoices and records the money.</div></li><li><span class="gd-n" aria-hidden="true">4</span><div class="gd-t"><b class="gd-ui">Authorized and billed</b> on the rental shows what the insurer authorized (rate, days, total, day, reference), what we entered on the invoice and the difference, with a warning when we are above it. <b class="gd-ui">Record an authorization</b> adds the insurer&#39;s new figures (the vehicle and class authorized too: the insurer&#39;s paperwork names that vehicle, never the car driven); <b class="gd-ui">Extend</b> adds one for each extension. <b class="gd-ui">Authorized vs billed</b> on the list downloads every rental as CSV or PDF.</div></li></ol></div></section><section class="gd-task" id="finance-when-an-insurer-s-mail-server-refuses-our-email-release-51" data-gd-task><h2 class="gd-h2">When an insurer&#39;s mail server refuses our email (release 51)</h2><p class="gd-p">Some insurers&#39; mailboxes accept only senders on their list. Their server then sends back a bounce email. The site reads it, marks that version <b class="gd-ui">bounced</b> under <b class="gd-ui">Versions sent</b> with the reason, and writes it in the claim history.</p><div class="gd-stepblock"><ol class="gd-ol"><li><span class="gd-n" aria-hidden="true">1</span><div class="gd-t">If the insurer has a general claims email (Settings, Insurers), the same invoice or estimate goes again there at once, one time.</div></li><li><span class="gd-n" aria-hidden="true">2</span><div class="gd-t">Admin gets one urgent To do, &quot;Insurer email bounced&quot;, with the reason, the adjuster, the insurer&#39;s claims contact and an allowlist request ready to copy. Send it from the Blind Spot email, or call the adjuster.</div></li><li><span class="gd-n" aria-hidden="true">3</span><div class="gd-t">Each version shows how each email went: queued, sent, delivered (no bounce in 24 hours), bounced or failed.</div></li></ol></div><aside class="gd-box"><span class="gd-lbl">Good to know</span><div>A refusal like this is the insurer&#39;s setting, not ours: the email passed every check on our side. It stops once they add our sender address to their list.</div></aside></section>');
-- GUIDES 7410 END
