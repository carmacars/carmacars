-- 7442 (REQ-019, REQ-1271, Dec 24): an owner's booking of their own car owes nothing. It is confirmed by the signature.
--   app.confirm_unpaid_booking (0019) does this and nothing called it: after signing, the owner saw an empty card form ("pay refused:
--   nothing_due") and the booking stayed waiting for payment. The signature now confirms it, wherever it was given (the site, the app,
--   the staff device, the last driver's link). Runs at the end of the transaction, so the signature is complete. One that cannot be
--   confirmed never stops the signature: staff get a To do with the reason.
-- no payment step for it either, so no card form (an insurer's booking with 0 due keeps its step: its deposit is still to come)
CREATE OR REPLACE FUNCTION app.sign_pay_state(p_booking uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare
  b bookings;
  a rental_agreements;
  v_live boolean;
  v_version integer;
  v_renter_signed boolean := false;
  v_for_current boolean := false;
  v_waiting text[] := '{}';
  v_signed boolean;
  v_pay_due boolean;
  v_sign_due boolean;
  v_step text;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return null; end if;
  -- the booking's live agreement: the one my_booking shows (the latest opened of open, signed, completed)
  select * into a from rental_agreements x where x.booking_id = b.id and x.status in ('open', 'signed', 'completed') order by x.opened_at desc limit 1;
  -- a rental added by hand (and a long rental's period) is signed with no offer version; an owner booking has none
  v_live := app.booking_added_live(b);
  v_version := case when b.booking_type = 'owner' or v_live then null else b.offer_approved_version end;
  if a.id is not null then
    v_renter_signed := a.status in ('signed', 'completed') and a.renter_signed_at is not null;
    v_for_current := v_live or a.offer_version is not distinct from v_version;
    select coalesce(array_agg(g.signer_name order by g.signer_name), '{}') into v_waiting from rental_agreement_signers g
     where g.agreement_id = a.id and g.signer_role = 'additional_driver' and g.required_before_payment and g.signed_at is null;
  end if;
  v_signed := v_renter_signed and v_for_current and cardinality(v_waiting) = 0;
  v_pay_due := b.status = 'pending_payment' or app.booking_link_due(b);
  v_sign_due := not v_signed and (v_pay_due or v_live or app.booking_paid_unsigned(b));
  v_step := case when b.status = 'offered' then 'offer'
                 when v_sign_due and v_renter_signed and v_for_current then 'drivers'
                 when v_sign_due then 'sign'
                 when v_pay_due then 'pay'
                 else 'none' end;
  return jsonb_build_object('step', v_step, 'signed', v_signed, 'renter_signed', v_renter_signed, 'for_current', v_for_current,
    'stale', v_renter_signed and not v_for_current, 'pay_after', v_pay_due and not (b.booking_type = 'owner' and coalesce(b.renter_due_at_booking_cents, 0) <= 0),
    'due_cents', case when v_pay_due then coalesce(b.renter_due_at_booking_cents, 0) else 0 end,
    'waiting', to_jsonb(v_waiting), 'agreement_id', a.id, 'agreement_status', a.status, 'agreement_version', a.offer_version,
    'approved_version', v_version, 'signed_at', a.renter_signed_at);
end $function$;

create function app.confirm_free_booking(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  s jsonb;
  v jsonb;
  v_user uuid;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null or b.status <> 'pending_payment' or b.booking_type <> 'owner' or coalesce(b.renter_due_at_booking_cents, 0) > 0 then return; end if;
  s := app.sign_pay_state(b.id);
  if s ->> 'step' is distinct from 'pay' then return; end if;
  select r.user_id into v_user from renters r where r.id = b.renter_id;
  begin
    v := app.confirm_unpaid_booking(b.id, v_user);
  exception when others then
    v := jsonb_build_object('ok', false, 'message', sqlerrm);
  end;
  if not coalesce((v ->> 'ok')::boolean, false) then
    perform app.raise_task(p_type => 'confirm_offline_booking', p_title => format('Confirm %s: signed, nothing to pay', b.booking_number),
      p_detail => format('The owner signed for their own car and owes nothing, but the booking was not confirmed: %s', coalesce(v ->> 'message', 'no reason given')),
      p_booking => b.id, p_due_at => now(), p_priority => 'high', p_dedupe => 'confirm_free_booking:' || b.id, p_queue => 'cs');
  end if;
end $$;
comment on function app.confirm_free_booking(uuid) is 'An owner''s booking with nothing to pay, signed by everyone who signs first: confirmed (7442, REQ-019).';

create function app.confirm_free_booking_trg() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if tg_table_name = 'rental_agreements' then perform app.confirm_free_booking(new.booking_id);
  else perform app.confirm_free_booking((select a.booking_id from rental_agreements a where a.id = new.agreement_id)); end if;
  return null;
end $$;
revoke all on function app.confirm_free_booking(uuid), app.confirm_free_booking_trg() from public, anon, authenticated;
grant execute on function app.confirm_free_booking(uuid), app.confirm_free_booking_trg() to service_role;

create constraint trigger agreement_confirms_free_booking after update on rental_agreements deferrable initially deferred
  for each row when (new.status = 'signed' and old.status is distinct from new.status) execute function app.confirm_free_booking_trg();
create constraint trigger signer_confirms_free_booking after update on rental_agreement_signers deferrable initially deferred
  for each row when (new.signed_at is not null and old.signed_at is null) execute function app.confirm_free_booking_trg();

-- the ones signed before today and still ahead
select app.confirm_free_booking(b.id) from bookings b where b.status = 'pending_payment' and b.booking_type = 'owner' and b.return_at > now();
