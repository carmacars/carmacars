-- REQ-1231 (the owner Jan 1 2027): "the finance agent still obviously isn't able to check tickets and totals. Like that has to be fixed."
-- A deposit review keeps the plate its car had at the return. A placeholder typed on an owner's application stayed there after the real
-- plate was set, so the city was searched under a plate no car has, "nothing found" counted, and the real plate was refused.
-- Now a corrected plate moves to the reviews and the sweep of the car, and what was searched under the old one is searched again.

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

create function app.plate_reaches_checks(p_vehicle uuid, p_old text) returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare
  v_old text := app.norm_plate(p_old);
  v_new text := (select app.norm_plate(v.plate) from vehicles v where v.id = p_vehicle);
  v_ids uuid[];
  v_held text;
begin
  if app.plate_missing(v_new) or v_new is not distinct from v_old then return 0; end if;
  -- the old plate was really on the car (its history, its ownership, a toll or ticket, the 407 account): new plates, so a past rental keeps the old one
  if exists (select 1 from vehicle_plate_history h where h.vehicle_id = p_vehicle and app.norm_plate(h.plate) = v_old)
     or exists (select 1 from vehicle_registrations g where g.vehicle_id = p_vehicle and g.permit_document_id is not null and app.norm_plate(g.plate) = v_old)
     or exists (select 1 from toll_tickets t where t.vehicle_id = p_vehicle and app.norm_plate(t.plate) = v_old)
     or exists (select 1 from toll_account_checks k where k.voided_at is null and v_old = any (k.plates)) then return 0; end if;
  -- the rentals the coverage list and the sweep look at
  select coalesce(array_agg(b.id), '{}') into v_ids from bookings b
   where b.vehicle_id = p_vehicle and b.status in ('returned', 'closed')
     and (coalesce(b.checked_in_at, b.return_at) > now() - interval '120 days'
          or exists (select 1 from deposits d where d.booking_id = b.id and d.status not in ('pending', 'failed', 'carried_forward') and d.amount_cents - d.applied_cents - d.released_cents > 0));
  update deposit_reviews r set plate = v_new where r.booking_id = any (v_ids) and app.norm_plate(r.plate) is not distinct from v_old;
  delete from deposit_review_ticket_checks c where c.booking_id = any (v_ids) and c.result = 'none_found';
  -- the newest sweep takes the right plate now, not only the next one; another car listed under the same placeholder stays there
  update deposit_review_sweeps w set plates = (
      select jsonb_agg(z.v order by y.o, z.mine)
        from jsonb_array_elements(w.plates) with ordinality y(v, o)
        cross join lateral (
          select g.mine, y.v || jsonb_build_object('bookings', jsonb_agg(g.k order by g.n))
                         || case when g.mine then jsonb_build_object('plate', v_new, 'vehicle', app.vehicle_name(p_vehicle)) else '{}'::jsonb end as v
            from (select k.v as k, k.n, b.id is not null as mine
                    from jsonb_array_elements(y.v -> 'bookings') with ordinality k(v, n)
                    left join bookings b on b.booking_number = k.v ->> 'booking_number' and b.vehicle_id = p_vehicle
                                        and app.norm_plate(y.v ->> 'plate') is not distinct from coalesce(v_old, app.norm_plate('(no plate)'))) g
           group by g.mine) z)
   where w.id = (select x.id from deposit_review_sweeps x order by x.run_on desc, x.created_at desc limit 1) and jsonb_array_length(w.plates) > 0;
  -- a real looking old plate may have been on the car after all: nobody but a person knows, and a deposit still held depends on it
  select string_agg(b.booking_number, ', ' order by b.booking_number) into v_held from bookings b
   where b.id = any (v_ids) and exists (select 1 from deposits d where d.booking_id = b.id and d.status not in ('pending', 'failed', 'carried_forward') and d.amount_cents - d.applied_cents - d.released_cents > 0);
  if v_held is not null and not app.plate_missing(v_old) then
    perform app.raise_task(p_type => 'plate_changed_checks', p_queue => 'finance', p_vehicle => p_vehicle, p_priority => 'high', p_dedupe => 'plate_changed_checks:' || p_vehicle || ':' || v_old,
      p_title => left(format('%s: was plate %s ever on this car?', app.vehicle_name(p_vehicle), v_old), 200),
      p_detail => format('The plate was changed from %s to %s. Deposits still held: %s. Their tickets and tolls are now searched under %s. If %s was a typing mistake, close this. If the car really drove with %s, search that plate for those dates too, then close this. Until it is closed these deposits stay held.', v_old, v_new, v_held, v_new, v_old, v_old));
  end if;
  return cardinality(v_ids);
end $$;
comment on function app.plate_reaches_checks(uuid, text) is 'REQ-1231 (7982): after a plate is put right, the returned rentals of the car are searched under the right one. A car that got new plates keeps the old one on its past rentals: its old plate is in the plate history, on its ownership, on a toll or ticket, or on the 407 account.';

-- while that question is open, the rentals returned before it are not clear
create function app.plate_question_open(p_booking uuid) returns boolean
language sql stable security definer set search_path to 'public', 'app', 'pg_temp' as $$
  select exists (select 1 from bookings b join tasks t on t.vehicle_id = b.vehicle_id
    where b.id = p_booking and t.task_type = 'plate_changed_checks' and t.status in ('open', 'in_progress', 'waiting') and coalesce(b.checked_in_at, b.return_at) <= t.created_at)
$$;
select pg_temp.patch_fn('app.tickets_clear(uuid)', $o$       and (select count(*) from app.booking_driven_cars(b.id)) = 1$o$, $n$       and (select count(*) from app.booking_driven_cars(b.id)) = 1
       and not app.plate_question_open(b.id)$n$);
select pg_temp.patch_fn('app.deposit_blockers(uuid)', $o$              else 'A ticket on this rental is still open' end))$o$,
  $n$              when app.plate_question_open(b.id) then 'The plate was changed after this rental: Finance answers its To do on the old plate first'
              else 'A ticket on this rental is still open' end))$n$);

create function app.tg_plate_reaches_checks() returns trigger
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  perform app.plate_reaches_checks(new.id, old.plate);
  return null;
end $$;
create trigger vehicles_plate_reaches_checks after update of plate on public.vehicles for each row
  when (old.plate is distinct from new.plate) execute function app.tg_plate_reaches_checks();

revoke all on function app.plate_reaches_checks(uuid, text), app.plate_question_open(uuid), app.tg_plate_reaches_checks() from public, anon, authenticated;
grant execute on function app.plate_reaches_checks(uuid, text), app.plate_question_open(uuid), app.tg_plate_reaches_checks() to service_role;

-- the reviews that hold an old plate today
select app.plate_reaches_checks(x.vehicle_id, x.plate) from (
  select distinct b.vehicle_id, r.plate from deposit_reviews r join bookings b on b.id = r.booking_id join vehicles v on v.id = b.vehicle_id
   where r.plate is not null and app.norm_plate(r.plate) is distinct from app.norm_plate(v.plate)) x;
