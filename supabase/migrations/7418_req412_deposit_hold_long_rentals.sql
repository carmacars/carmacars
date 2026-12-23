-- 7418 (REQ-412, REQ-1048): the pickup-day deposit hold runs for a rental of any length.
--
-- Since 0541 a card deposit is a hold whatever the length (30-day authorization, renewed before it lapses), but four
-- places kept the old limit of deposit_hold_max_days (7): the automatic hold (0261 app.deposit_auto_needed), its state on
-- the Money tab and the handover screen (0261 app.deposit_auto_state), the deposit link (0213 app.deposit_link_needed)
-- and the hold link staff make (0129, now app.payreq_create_pre0202). A rental over 7 days got no hold, no link and no failure task.
-- On deploy the deposit job tries the hold for confirmed bookings over 7 days whose pickup is today, as for any other.
-- No applied migration is edited.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7418: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.deposit_auto_needed(bookings)'::regprocedure, $o$
     and coalesce(b.billable_days, 0) <= coalesce((app.settings()).deposit_hold_max_days, 0)$o$, '');
select pg_temp.patch_fn('app.deposit_link_needed(bookings)'::regprocedure, $o$
     and coalesce(b.billable_days, 0) <= coalesce((app.settings()).deposit_hold_max_days, 0)$o$, '');
select pg_temp.patch_fn('app.deposit_auto_state(uuid)'::regprocedure, $o$
  if coalesce(b.billable_days, 0) > coalesce((app.settings()).deposit_hold_max_days, 0) then return null; end if;$o$, '');
select pg_temp.patch_fn('app.payreq_create_pre0202(uuid, jsonb)'::regprocedure, $o$
    if b.billable_days > s.deposit_hold_max_days then
      raise exception 'A rental of more than % days takes no hold (a hold lapses after about % days): save the card now, and charge the deposit with Charge the saved card', s.deposit_hold_max_days, s.deposit_hold_max_days using errcode = '23514';
    end if;$o$, '');
