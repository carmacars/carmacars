-- REQ-1495, REQ-1496: what the first real call with an insurer showed (Dec 31 2026). "Last date would be the 01/05/2026" is how the
-- transcript writes a spoken January 5: the agent saved nothing. A person then typed 27 days, and the last day was counted from the days,
-- which is a day off when both ends are counted (Jan 6 for a cover that ends Jan 5), so the renter was told nothing.
-- From now on the last day is the one that was said: typed beside the days, and the renter only ever hears a day that was said.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7905: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- an extension with no days typed is covered to its new return; a day before the pickup is a typing mistake
select pg_temp.patch_fn('app.insurer_auth_record(uuid,uuid,text,jsonb)'::regprocedure, $o$coalesce(nullif(p ->> 'authorized_through', '')::date, $o$,
  $n$coalesce(nullif(p ->> 'authorized_through', '')::date, case when p_kind = 'extension' and nullif(p ->> 'authorized_days', '') is null then app.local_date(b.return_at) end, $n$);
select pg_temp.patch_fn('app.insurer_auth_record(uuid,uuid,text,jsonb)'::regprocedure, $o$  if char_length(coalesce(v_ref, '')) > 120$o$,
  $n$  if nullif(p ->> 'authorized_through', '')::date < app.local_date(b.pickup_at) then raise exception 'authorized_through: the last day covered is before the pickup' using errcode = '22023'; end if;
  if char_length(coalesce(v_ref, '')) > 120$n$);

-- the connector asks for the last day with new days
select pg_temp.patch_fn('app.insurer_tool_run(uuid,text,jsonb)'::regprocedure, E'begin\n  return case p_tool', $n$begin
  if p_tool in ('insurer_rental_update', 'insurer_rental_extend') and nullif(a ->> 'authorized_days', '') is not null and nullif(a ->> 'authorized_through', '') is null
     and (app.insurer_booking(a ->> 'booking')).insurer_authorized_days is distinct from (a ->> 'authorized_days')::integer then
    raise exception 'Give authorized_through with new days: the last day the insurer covers (yyyy-mm-dd). The renter is told that day.' using errcode = '22023';
  end if;
  if p_tool = 'insurer_rental_update' and nullif(a ->> 'authorized_through', '') is not null then a := a || '{"record_authorization": true}'; end if;   -- a last day on its own is an authorization
  return case p_tool$n$);

-- fault "unknown" with no words for it is nothing said about fault, not a question for a person
select pg_temp.patch_fn('app.insurer_call_record(uuid,jsonb)'::regprocedure, $o$    if nullif(c ->> 'at_fault', '') is not null then$o$,
  $n$    if c ->> 'at_fault' = 'unknown' and nullif(btrim(coalesce(q ->> 'at_fault', '')), '') is null then c := c - 'at_fault'; end if;
    if nullif(c ->> 'at_fault', '') is not null then$n$);

-- the renter is told a day that was said, never one counted from the days
select pg_temp.patch_fn('app.insurer_calls_sweep(timestamptz)'::regprocedure,
  $o$(z.covered_to is not null or z.created_at > timestamptz '2026-12-31 05:00+00')$o$, $n$(z.covered_to is not null and z.days is not distinct from k.insurer_authorized_days)$n$);

-- the rental of that call: the insurer said January 5
do $$ declare v uuid; begin
  select id into v from bookings where booking_number = 'CC-10864' and status = 'on_rent' and insurer_authorized_days = 27;
  if v is not null then
    perform app.insurer_auth_record(null, v, 'change', '{"authorized_through": "2027-01-05", "authorized_on": "2026-12-31", "authorization_note": "Insurer call Dec 31: \"Last date would be the 01/05/2026.\" The last day is Jan 5, 2027."}');
  end if;
end $$;
