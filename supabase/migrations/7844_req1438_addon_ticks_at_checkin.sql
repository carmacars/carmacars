-- REQ-1438: the check-in refused "Hand over the keys" for an unticked add-on that Fleet and Admins had no place to tick,
-- and asked staff to say they saw a card on a booking that has none.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if position(p_old in v) = 0 then raise exception 'patch text not found in %', p_fn; end if;
  execute replace(v, p_old, p_new);
end $$;

-- whoever runs the fleet, or is assigned to the booking, ticks an add-on (app.fx_addon_tick checks exactly that)
select pg_temp.patch_fn('app.door_pre0931(uuid,text,text,text,jsonb)', $o$('addon_tick', 'clean_check',$o$, $n$('clean_check',$n$);
select pg_temp.patch_fn('app.door_pre0931(uuid,text,text,text,jsonb)', $o$  -- the field handover: every add-on ticked$o$,
$n$  if p_call = 'field_do' and p_name = 'addon_tick' then
    perform app.door_begin(p_user, p_aal);
    return app.fx_addon_tick(p_user, p_);
  end if;
  -- the field handover: every add-on ticked$n$);

-- the check-in's job read carries each add-on with its id and tick, the shape the day card uses
select pg_temp.patch_fn('app.field_read_pre0071(uuid,text,jsonb)', $o$x := jsonb_set(x, '{booking,prepaid_fuel}',$o$,
$n$x := jsonb_set(x, '{booking,addon_ticks}', app.fx_addons(v_b));
    x := jsonb_set(x, '{booking,prepaid_fuel}',$n$);

-- the card is checked where the booking has one: saved on file, or a payment made by card (a pay link or a deposit hold can
-- leave no saved card; a hold released or lapsed still was a card). That is our proof in a card dispute. e-Transfer and cash bookings have none.
create or replace function app.booking_has_card(p_booking uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from bookings b where b.id = p_booking and b.card_on_file_id is not null)
      or exists (select 1 from payments p where p.booking_id = p_booking and ((p.status in ('succeeded', 'authorized') and (p.method = 'card' or p.card_last4 is not null))
        or (p.kind = 'hold' and p.status = 'cancelled' and p.card_last4 is not null)))
$$;
revoke all on function app.booking_has_card(uuid) from public, anon, authenticated;
grant execute on function app.booking_has_card(uuid) to service_role;
-- the check-in's job read shows the card to look at when it was paid by card but not saved
select pg_temp.patch_fn('app.field_read_pre0071(uuid,text,jsonb)', $o$x := jsonb_set(x, '{booking,prepaid_fuel}',$o$,
$n$if jsonb_typeof(x #> '{booking,card}') is distinct from 'object' and app.booking_has_card(v_b) then
      x := jsonb_set(x, '{booking,card}', coalesce((select jsonb_build_object('brand', p.card_brand, 'last4', p.card_last4) from payments p
        where p.booking_id = v_b and ((p.status in ('succeeded', 'authorized') and (p.method = 'card' or p.card_last4 is not null))
        or (p.kind = 'hold' and p.status = 'cancelled' and p.card_last4 is not null))
        order by (p.card_last4 is null), p.created_at desc limit 1), '{"brand": null, "last4": null}'::jsonb));
    end if;
    x := jsonb_set(x, '{booking,prepaid_fuel}',$n$);

select pg_temp.patch_fn('app.complete_handover_pre0154'::regproc::oid::regprocedure, $o$if not v_owner_booking and c.card_seen is not true then$o$,
  $n$if not v_owner_booking and app.booking_has_card(b.id) and c.card_seen is not true then$n$);
select pg_temp.patch_fn('app.sa_condition_report()', $o$if new.kind = 'pickup' and not coalesce(new.card_seen, false) then$o$,
  $n$if new.kind = 'pickup' and not coalesce(new.card_seen, false) and app.booking_has_card(new.booking_id) then$n$);
