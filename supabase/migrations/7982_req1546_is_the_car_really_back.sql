-- REQ-1546: on Jan 1 2027 a return was entered from old photos on a rental that runs four more weeks, so the site counted the car as back while
-- the renter had it; another was saved with the time of the save, 14 days after the real return. A person who records a return more than a day
-- before the booked end, or more than a day after it, now confirms first that the car is here and that the time is right (return_confirmed).
-- Every way a person records one: one screen, "no photos now" and the old photos (also the connector), the field checklist, and the Override, which
-- is offered after a refusal. The site's own closings of past trips and a renter's report that staff decide on are not touched.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.return_time_doubt(p_booking text, p_at timestamptz default now()) returns text
    language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select case
    when x.at < b.return_at - interval '1 day' then
      format('This rental runs to %s. Is the car really back?', to_char(b.return_at at time zone 'America/Toronto', 'FMMon FMDD, FMHH12:MI am'))
    when x.at > x.due + interval '1 day' then
      format('This records the car as back %s day%s late: it was due %s. Came back earlier? Record it with that time.', x.days, case when x.days = 1 then '' else 's' end,
             to_char(x.due at time zone 'America/Toronto', 'FMMon FMDD, FMHH12:MI am')) end
    from bookings b
    cross join lateral (select coalesce(p_at, now()) as at, greatest(b.return_at, app.agreed_return(b.id)) as due) y
    cross join lateral (select y.at, y.due, floor(extract(epoch from (y.at - y.due)) / 86400)::integer as days) x
   where (b.id::text = p_booking or b.booking_number = upper(btrim(p_booking))) and b.status = 'on_rent'
$$;
comment on function app.return_time_doubt(text, timestamptz) is 'REQ-1546: why the time of a return is asked about again (a day or more from the booked end), or null.';

create function app.return_time_check(p jsonb) returns void
    language plpgsql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare v text;
begin
  if p ->> 'kind' is distinct from 'return' or coalesce(p ->> 'return_confirmed', '') = 'true' then return; end if;
  if nullif(p ->> 'at', '')::timestamptz > now() + interval '5 minutes' then return; end if;  -- a time in the future has its own refusal
  v := app.return_time_doubt(p ->> 'booking', nullif(p ->> 'at', '')::timestamptz);
  if v is not null then raise exception '% Confirm that the car is here and the time is right', v using errcode = '23514'; end if;
end $$;
revoke all on function app.return_time_doubt(text, timestamptz), app.return_time_check(jsonb) from public, anon, authenticated;
grant execute on function app.return_time_doubt(text, timestamptz), app.return_time_check(jsonb) to service_role;

select pg_temp.patch_fn('app.handover_one_screen(uuid,jsonb)', $o$  r := app.handover_one_screen_pre6415(p_by, p - 'condition');$o$,
  $n$  perform app.return_time_check(p);
  r := app.handover_one_screen_pre6415(p_by, p - 'condition' - 'return_confirmed');$n$);
select pg_temp.patch_fn('app.door_pre0196(uuid,text,text,text,jsonb)', $o$    return app.handover_record_now(p_user, p_);$o$,
  $n$    perform app.return_time_check(p_);
    return app.handover_record_now(p_user, p_ - 'return_confirmed');$n$);
select pg_temp.patch_fn('app.field_do_pre7634(uuid,text,jsonb)', $o$    v_out := app.complete_return(j.booking_id, p_user, d, j.id);$o$,
  $n$    perform app.return_time_check(jsonb_build_object('kind', 'return', 'booking', j.booking_id, 'return_confirmed', d ->> 'return_confirmed'));
    v_out := app.complete_return(j.booking_id, p_user, d - 'return_confirmed', j.id);$n$);
select pg_temp.patch_fn('app.handover_override(uuid,jsonb)', $o$  return app.handover_override_pre5212(p_by, p);$o$,
  $n$  perform app.return_time_check(p);
  return app.handover_override_pre5212(p_by, p - 'return_confirmed');$n$);

-- REQ-1428: money out prepared for an Admin is one To do for each amount. A booking paid in two payments needs two refunds and a hold release, and the
-- sweep closed the second and the third as "Duplicate" (Jan 1 2027, twice). Only the same kind and amount on the same booking is the same To do.
select pg_temp.patch_fn('app.dh_duplicate_tasks()'::regprocedure, $o$partition by t.task_type, t.booking_id, t.vehicle_id, t.owner_id, t.renter_id, t.related_table, t.related_id) n$o$,
  $n$partition by t.task_type, case when t.task_type = 'api_prepared_money' then t.title end, t.booking_id, t.vehicle_id, t.owner_id, t.renter_id, t.related_table, t.related_id) n$n$);
select pg_temp.patch_fn('app.dh_duplicate_tasks()'::regprocedure, $o$partition by task_type, booking_id, vehicle_id$o$,
  $n$partition by task_type, case when task_type = 'api_prepared_money' then title end, booking_id, vehicle_id$n$);

-- REQ-1478: a car that is out past its return blocked every later offer, also when we had agreed a later return time or collect the car ourselves
-- (Jan 1 2027: no offer for the next morning could go out). The agreed time counts here as it does for the late notices.
select pg_temp.patch_fn('app.car_out_blocker(uuid,uuid)'::regprocedure, $o$b.status in ('on_rent', 'confirmed') and b.return_at < now()$o$,
  $n$b.status in ('on_rent', 'confirmed') and greatest(b.return_at, app.agreed_return(b.id)) < now()$n$);

-- REQ-1428: a booking cancelled while its refunds are on their way to the card asked for the same money a second time (Jan 1 2027: $1,000 already
-- sent, and the cancellation would have asked for $1,000 more). A refund that is approved or on its way counts as given back.
do $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'preview_cancellation%'
     and position($o$and rf.refund_of = 'booking_change' and rf.status in$o$ in p.prosrc) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '7982: % layers of preview_cancellation hold the text', coalesce(cardinality(v), 0); end if;
  perform pg_temp.patch_fn(v[1], $o$and rf.refund_of = 'booking_change' and rf.status in$o$,
    $n$and (rf.refund_of = 'booking_change' or rf.status in ('approved', 'processing') and not exists (select 1 from payments x where x.id = rf.payment_id and x.purpose = 'deposit')) and rf.status in$n$);
end $$;

-- REQ-490: two records of one renter were joined (Dec 31 2026), and the next offer, matched by email, landed on the closed one: the renter then counted
-- as blocked and got no offer at all. A match is the record that was kept.
select pg_temp.patch_fn('app.renter_match(text,text)'::regprocedure, $o$   order by r.created_at$o$, $n$   order by r.merged_into nulls first, r.created_at$n$);
select pg_temp.patch_fn('app.renter_match(text,text)'::regprocedure, $o$  select r.* from renters r left join users u on u.id = r.user_id$o$,
  $n$  select k.* from renters r left join users u on u.id = r.user_id join renters k on k.id = coalesce(r.merged_into, r.id)$n$);
-- The same in the forms that find the account by its email (an offer, a quote, a rental typed in, a request on the website): an email of a joined
-- account gives the account that was kept. The sign-up form and the contact form keep their own check.
do $mig$
declare f record; n integer := 0;
  v_old constant text := 'select * into u from users where lower(email) = v_email;';
  v_new constant text := 'select k.* into u from users x join users k on k.id = coalesce(x.merged_into, x.id) where lower(x.email) = v_email;';
begin
  for f in select p.oid, pg_get_functiondef(p.oid) as d from pg_proc p join pg_namespace s on s.oid = p.pronamespace
            where s.nspname = 'app' and p.prokind = 'f' and position(v_old in p.prosrc) > 0 and p.proname <> 'register_account' loop
    execute replace(f.d, v_old, v_new);
    n := n + 1;
  end loop;
  if n <> 6 then raise exception 'REQ-490: % functions find an account by email, expected 6', n; end if;
end $mig$;
