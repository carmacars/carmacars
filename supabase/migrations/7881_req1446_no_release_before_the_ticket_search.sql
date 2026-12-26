-- REQ-1446 (7881): tickets hold a release made by a person too, and every held deposit gets a review.
-- Before this, app.tickets_clear gated only the automatic release, and a rental whose deposit was waived on the
-- booking or recorded later got no deposit review, so nobody signed its return check.

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) <> length(p_old) then raise exception '% does not hold once: %', p_fn, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

-- the money still held on a booking
create function app.deposit_held_cents(p_booking uuid) returns bigint
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(sum(d.amount_cents - d.applied_cents - d.released_cents), 0)::bigint
    from deposits d where d.booking_id = p_booking and d.status not in ('pending', 'failed', 'carried_forward') $$;

select pg_temp.patch_fn('app.drr_ensure_pre1108(uuid)',
  $o$coalesce(b.deposit_cents, 0) <= 0$o$,
  $n$(coalesce(b.deposit_cents, 0) <= 0 and app.deposit_held_cents(b.id) <= 0)$n$);

-- money recorded after the return: the review is made then
create function app.drr_after_deposit() returns trigger
  language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  begin
    if app.deposit_held_cents(new.booking_id) > 0 then perform app.drr_ensure(new.booking_id); end if;
  exception when others then
    raise warning 'deposit review: %', sqlerrm;   -- a review never stops a payment
  end;
  return null;
end $$;
create trigger deposits_review after insert or update of status, amount_cents on deposits
  for each row execute function app.drr_after_deposit();

alter function app.deposit_blockers(uuid) rename to deposit_blockers_pre7881;
create function app.deposit_blockers(p_booking uuid) returns jsonb
  language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.deposit_blockers_pre7881(p_booking)
    || coalesce((select jsonb_build_array(jsonb_build_object('kind', 'ticket_check', 'label',
         case when (select count(*) from app.booking_driven_cars(b.id)) > 1
              then 'The car was changed on this rental: tickets for both cars need a person to check them'
              when not n.clear then coalesce('Tickets are not checked yet: ' || n.names, 'Tickets are not checked yet')
              else 'A ticket on this rental is still open' end))
       from bookings b
       cross join lateral (select string_agg(p.name, ', ') filter (where not p.clear) names, coalesce(bool_and(p.clear), false) clear from app.booking_ticket_places(b.id) p) n
      where b.id = p_booking and b.status in ('returned', 'closed') and coalesce((app.settings()).deposit_review_required, false)
        and app.deposit_held_cents(b.id) > 0 and not app.tickets_clear(b.id)), '[]'::jsonb) $$;

select pg_temp.patch_fn('app.deposit_refund_waits()', $o$in ('toll', 'toll_data')$o$, $n$in ('toll', 'toll_data', 'ticket_check')$n$);

revoke all on function app.deposit_held_cents(uuid), app.drr_after_deposit(), app.deposit_blockers_pre7881(uuid), app.deposit_blockers(uuid) from public, anon, authenticated;
grant execute on function app.deposit_held_cents(uuid), app.drr_after_deposit(), app.deposit_blockers_pre7881(uuid), app.deposit_blockers(uuid) to service_role;

-- the returned rentals that hold money and have no review: each gets one, with its To do
select app.drr_ensure(b.id) from bookings b
 where b.status in ('returned', 'closed') and not b.is_test and app.deposit_held_cents(b.id) > 0
   and not exists (select 1 from deposit_reviews r where r.booking_id = b.id);
