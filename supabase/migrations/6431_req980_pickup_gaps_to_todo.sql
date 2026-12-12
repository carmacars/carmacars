-- REQ-986 (Mahad edit 22, Abbas chose "Pickup, deposit and paper sign only"): a pickup recorded now no longer stops for a missing
-- deposit, the renter's signature on the check-in report, or the agreement's claim details. It records, and each gap becomes a Fleet To do.
-- The car release rule (booking_signature_guard) stays a hard stop.
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description) values
  ('pickup_gap', 'fleet', 'Finish what the pickup left open', 'high', 'business_days', 1,
   'The pickup was recorded with a step still open (deposit, the renter''s signature on the report, or the agreement details). Do the missing step from the booking, then close this To do.')
  ,('out_of_order', 'cs', 'A step was recorded before the one it follows', 'normal', 'business_days', 1,
   'Something was recorded out of order (for example a deposit before the offer was approved). Check the booking, do the missing step, then close this To do.')
on conflict (task_type) do nothing;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '6431: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.booking_app_before()'::regprocedure,
  $q$(app.override_skips(new.id, 'deposit') or app.deposit_pending_ok(new.id))$q$,
  $q$(app.override_skips(new.id, 'deposit') or app.deposit_pending_ok(new.id) or coalesce(current_setting('app.pickup_gap', true), '') = new.id::text)$q$);
-- the deposit can be taken after the pickup while the pickup's To do is open
select pg_temp.patch_fn('app.record_deposit_taken(uuid, uuid, uuid, timestamptz, timestamptz)'::regprocedure,
  $q$(b.status = 'on_rent' and app.deposit_pending_ok(b.id))$q$,
  $q$(b.status = 'on_rent' and (app.deposit_pending_ok(b.id) or exists (select 1 from tasks t where t.booking_id = b.id and t.task_type = 'pickup_gap' and t.status = 'open')))$q$);
select pg_temp.patch_fn('app.handover_record_now(uuid, jsonb)'::regprocedure, E'  v_from text;\nbegin', E'  v_from text;\n  v_gaps text[] := ''{}'';\nbegin');
select pg_temp.patch_fn('app.handover_record_now(uuid, jsonb)'::regprocedure,
  $q$raise exception 'The deposit is not taken: take it first, or an Admin waives it with the reason' using errcode = '23514';$q$,
  $q$v_gaps := v_gaps || 'The deposit is not taken: take it, or an Admin waives it with the reason'::text; perform set_config('app.pickup_gap', b.id::text, true);$q$);
-- the status trigger asks for the deposit too: it lets this one booking through, in this transaction only
select pg_temp.patch_fn('app.booking_before_write()'::regprocedure,
  $q$(app.override_skips(new.id, 'deposit') or app.deposit_pending_ok(new.id))$q$,
  $q$(app.override_skips(new.id, 'deposit') or app.deposit_pending_ok(new.id) or coalesce(current_setting('app.pickup_gap', true), '') = new.id::text)$q$);
select pg_temp.patch_fn('app.handover_record_now(uuid, jsonb)'::regprocedure,
  $q$raise exception 'The renter has not signed the check-in report: an Admin records the pickup without it, with the reason' using errcode = '23514';$q$,
  $q$v_gaps := v_gaps || 'The renter has not signed the check-in report: get the signature, or an Admin records it without, with the reason'::text;$q$);
select pg_temp.patch_fn('app.handover_record_now(uuid, jsonb)'::regprocedure,
  $q$raise exception 'The rental agreement is missing what a claim needs: %. Fill them on the booking (Agreement card), or an Admin overrides with a reason',
          (select string_agg(x ->> 'label', '; ') from jsonb_array_elements(v_missing) x) using errcode = '23514';$q$,
  $q$v_gaps := v_gaps || format('The rental agreement is missing what a claim needs: %s. Fill them on the booking (Agreement card), or an Admin overrides with a reason',
          (select string_agg(x ->> 'label', '; ') from jsonb_array_elements(v_missing) x));$q$);
select pg_temp.patch_fn('app.handover_record_now(uuid, jsonb)'::regprocedure,
  E'  perform app.log_booking_event(b.id, ''recorded_now''',
  E'  if v_kind = ''pickup'' and cardinality(v_gaps) > 0 then\n    perform app.raise_task(p_type => ''pickup_gap'', p_title => format(''Finish the pickup of %s'', b.booking_number),\n      p_detail => array_to_string(v_gaps, E''. ''), p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id,\n      p_related_table => ''condition_reports'', p_related_id => c.id, p_dedupe => ''pickup_gap:'' || c.id, p_created_by => p_by);\n  end if;\n  perform app.log_booking_event(b.id, ''recorded_now''');

-- a deposit may be taken before the offer is approved: it records, and CS gets a To do to approve the offer
select pg_temp.patch_fn('app.record_offline_deposit(uuid, uuid, text, bigint, text, date, text)'::regprocedure,
  $q$if b.status not in ('pending_payment', 'confirmed', 'on_rent') then$q$,
  $q$if b.status not in ('requested', 'offered', 'tentative', 'pending_payment', 'confirmed', 'on_rent') then$q$);
select pg_temp.patch_fn('app.record_offline_deposit(uuid, uuid, text, bigint, text, date, text)'::regprocedure,
  $q$  if b.booking_type = 'owner' or b.deposit_cents = 0 then raise exception 'Booking % has no deposit to take'$q$,
  $q$  if b.status in ('requested', 'offered', 'tentative') and b.booking_type <> 'owner' and b.deposit_cents > 0 then
    perform app.raise_task(p_type => 'out_of_order', p_title => format('Deposit taken before the offer was approved on %s', b.booking_number),
      p_detail => 'A deposit was recorded while the offer was not yet approved. Get the offer approved, or give the deposit back.',
      p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_dedupe => 'out_of_order:deposit:' || b.id, p_created_by => p_by);
  end if;
  if b.booking_type = 'owner' or b.deposit_cents = 0 then raise exception 'Booking % has no deposit to take'$q$);
