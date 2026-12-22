-- 7372 (REQ-1269, CC-10837 Dec 21): a renter called twice to say the car was parked at our old address with the key in
-- the gas tank. The agents still told them to keep the car, the site sent the overdue and final notices, and every
-- reminder said the return place was "To be confirmed". Causes and fixes:
--   1. app.msg_items (Messages and the agents' message_thread) printed a call as "Call, 1 min" with app's own ai_summary,
--      which is empty: the summary Quo writes is in quo_summary (the connector's list_comms already read it, 2995). A call
--      line now carries Quo's summary, else ours.
--   2. A call whose summary says the renter returned, dropped off or left the car (or where the key is) on a booking still
--      out near or past its return time files the renter's "I've returned the car" report (0532) from the call: the
--      overdue notices stop, the booking waits for staff to confirm, and Fleet gets the urgent To do with the summary.
--   3. Booking notices printed "To be confirmed" when a leg has no place of its own. A leg at our location has no place by
--      design (7010); every notice now prints app.booking_leg_place: the CarmaCars address, the airport or the owner's.
-- No applied migration is edited: the functions are patched in place from their live definitions. SCHEMA_MARKER 7372.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7372: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. the call's summary in Messages and message_thread
create function app.call_summary_text(a phone_activity) returns text
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(nullif(btrim(array_to_string(array(select jsonb_array_elements_text(case when jsonb_typeof(a.quo_summary) = 'array' then a.quo_summary else '[]'::jsonb end)), ' ')), ''),
                  nullif(btrim(a.ai_summary), ''))
$$;
revoke all on function app.call_summary_text(phone_activity) from public, anon, authenticated;
grant execute on function app.call_summary_text(phone_activity) to service_role;
select pg_temp.patch_fn('app.msg_items(text, integer)'::regprocedure,
  $o$coalesce('. ' || a.ai_summary, '')$o$,
  $n$coalesce('. ' || app.call_summary_text(a), '')$n$);

-- 2. a call that says the car is back files the return report
create function app.call_says_returned(p text) returns boolean
language sql immutable set search_path = public, app, pg_temp as $$
  select coalesce(p, '') ~* ('\m(dropped|left|parked|returned)\M( off)? (the |his |her |their |our )?(car|vehicle|rental|suv|van|truck|key|keys)\M'
                           || '|\mdropped (it|the \w+) off\M|\m(returned|dropped off) it\M'
                           || '|\mleav(e|ing) the keys? (in|under|behind|at|on|inside)\M'
                           || '|\mkeys? (is|are|was|were|will be|would be) (left )?(in|under|behind|inside)\M')
     and coalesce(p, '') !~* '\m(not|never|hasn''t|has not|haven''t|didn''t|did not|cannot|can''t|won''t|will not)\M( yet)? (been )?(returned|dropped|left|parked)\M'
$$;
revoke all on function app.call_says_returned(text) from public, anon, authenticated;
grant execute on function app.call_says_returned(text) to service_role;

create function app.tg_call_return_report() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_sum text := app.call_summary_text(new);
  b bookings;
begin
  if new.kind <> 'call' or new.direction <> 'in' or new.booking_id is null or not app.call_says_returned(v_sum) then return new; end if;
  if tg_op = 'UPDATE' and app.call_says_returned(app.call_summary_text(old)) then return new; end if;   -- already handled
  select * into b from bookings where id = new.booking_id;
  if b.id is null or b.status <> 'on_rent' or b.return_state is not null or now() < b.return_at - interval '1 day' then return new; end if;
  begin
    perform public.server_return_claim_submit(b.return_link_token,
      jsonb_build_object('returned_at', least(new.started_at, now()), 'note', left('From the renter''s call at ' || app.fmt_at(new.started_at) || ': ' || v_sum, 1000)), null);
  exception when others then
    raise warning '7372: the call % did not file a return report for %: %', new.id, b.booking_number, sqlerrm;
  end;
  return new;
end $$;
revoke all on function app.tg_call_return_report() from public, anon, authenticated;
grant execute on function app.tg_call_return_report() to service_role;
create trigger phone_activity_call_return_report after insert or update of quo_summary, ai_summary on phone_activity
  for each row execute function app.tg_call_return_report();

-- 3. no "To be confirmed" place in a booking notice
select pg_temp.patch_fn('app.ntf_booking_pre0681(uuid)'::regprocedure,
  $o$'pickup_place', coalesce(nullif(b.pickup_place, ''), 'To be confirmed'),$o$,
  $n$'pickup_place', app.booking_leg_place(b.id, 'pickup'),$n$);
select pg_temp.patch_fn('app.ntf_booking_pre0681(uuid)'::regprocedure,
  $o$'return_place', coalesce(nullif(b.return_place, ''), nullif(b.pickup_place, ''), 'To be confirmed'),$o$,
  $n$'return_place', app.booking_leg_place(b.id, 'return'),$n$);
