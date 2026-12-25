-- REQ-1219 (Dec 23 2026, the owner: "Make sure they're done ASAP"): two reasons nothing was billed on the live site.
--   1. 38 tolls had no copy of the 407 statement, so the job could not charge their renters. The file was in the system all
--      along: uploaded on Nov 22, read by a reader that did not yet find the columns under the account lines (fixed in 5140),
--      so its lines had no time and no amount and it was never tied to the tolls. Read again today it holds all 38, the same
--      plate, time and amount (vps-ops charges-check, run on Dec 23). It is attached here; the hourly job charges the renters.
--   2. The To do that asks for the odometer and the fuel after a return was cancelled by the To do clean-up ("The booking is
--      over (returned)": 108 of them), and the job asked for a missing reading only on a finished return report. So km and
--      fuel were never worked out and nobody was told. The return's To do now stays until its readings are in (14 days), and a
--      return of the last 14 days with no reading and no such To do gets one, once.
-- No applied migration is edited. SCHEMA_MARKER 7431.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7431: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. the stored 407 file, on the tolls it lists
do $$
declare
  r toll_notice_reads;
  v_ids uuid[];
  v_all integer;
begin
  select * into r from toll_notice_reads x
   where x.method = 'csv' and x.status = 'in_review' and x.document_id is not null and x.authority ilike '%407%'
     and x.created_at >= '2026-11-22' and x.created_at < '2026-11-23'
     and not exists (select 1 from toll_notice_read_lines l where l.read_id = x.id and (l.amount_cents is not null or l.occurred_at is not null))
   order by x.created_at limit 1;
  if r.id is null then return; end if;   -- a database without it (tests, a rebuild)
  select count(*), array_agg(t.id) filter (where app.norm_plate(t.plate) in (select app.norm_plate(l.plate) from toll_notice_read_lines l where l.read_id = r.id))
    into v_all, v_ids
    from toll_tickets t where t.document_id is null and t.kind = 'toll_invoice' and t.import_batch_id is not null
                          and t.created_at >= '2026-12-12' and t.created_at < '2026-12-13';
  -- exactly the tolls that were compared with the file, or nothing
  if v_all <> 38 or coalesce(cardinality(v_ids), 0) <> 38 then raise warning '7431: % tolls without a copy, % on the file: nothing attached', v_all, cardinality(v_ids); return; end if;
  update toll_tickets set document_id = r.document_id where id = any (v_ids);
  update toll_import_batches set document_id = r.document_id
   where document_id is null and id in (select import_batch_id from toll_tickets where id = any (v_ids));
  update toll_notice_read_lines set status = 'excluded', problems = '{}', result_reason = 'Already logged: this file is now attached to it' where read_id = r.id;
  update toll_notice_reads set status = 'confirmed', confirmed_at = now(),
         result = coalesce(result, '{}'::jsonb) || jsonb_build_object('already_logged', 38, 'file_attached', 38) where id = r.id;
  update tasks set status = 'done', completed_at = now(), completion_note = 'Every trip was already logged; the file is attached to them (REQ-1219).'
   where dedupe_key in ('toll_read_review:' || r.id, 'toll_read_exceptions:' || r.id) and status in ('open', 'in_progress', 'waiting');
end $$;

-- ================================================================ 2. the return's To do stays until its readings are in
select pg_temp.patch_fn('app.dh_resolved_tasks()'::regprocedure,
  $o$     and b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show')$o$,
  $n$     and b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show')
     -- 7431 (REQ-1219): a return is always over; its odometer and fuel are still owed
     and not (t.task_type = 'handover_details' and b.status::text in ('returned', 'closed')
              and exists (select 1 from condition_reports c where c.id = t.related_id and c.kind = 'return' and c.details_pending))$n$);

-- ================================================================ 3. the job: a missing reading is asked for on every return, once
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$      if v_fail is not null then
        n_toll_fail := n_toll_fail + 1;$o$,
  $n$      if v_fail is null then
        update tasks set status = 'done', completed_at = now(), completion_note = 'Charged by itself.'
         where dedupe_key = 'recover_charge_failed:toll:' || r.booking_id and status in ('open', 'in_progress', 'waiting');
      else
        n_toll_fail := n_toll_fail + 1;$n$);
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$    -- 5. a return without both readings: km and fuel cannot be worked out
$o$,
  $n$    -- 5. a return without both readings: km and fuel cannot be worked out (7431: with or without a finished return report)
    update tasks k set status = 'done', completed_at = now(), completion_note = 'The readings are in.'
      from bookings bk
     where k.task_type = 'return_reading_missing' and k.status in ('open', 'in_progress', 'waiting') and bk.id = k.booking_id
       and bk.odometer_in_km is not null and bk.odometer_out_km is not null and bk.fuel_in_pct is not null and bk.fuel_out_pct is not null;
$n$);
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$                and exists (select 1 from condition_reports c where c.booking_id = bk.id and c.kind = 'return' and c.completed_at is not null)
                and (bk.odometer_in_km is null$o$,
  $n$                -- the To do of the return itself already asks for them
                and not exists (select 1 from tasks k join condition_reports c on c.id = k.related_id and c.kind = 'return'
                                 where k.booking_id = bk.id and k.task_type = 'handover_details' and k.status in ('open', 'in_progress', 'waiting'))
                -- asked once: a person who closes it because nobody knows the reading is not asked again
                and not exists (select 1 from tasks k where k.dedupe_key = 'return_reading_missing:' || bk.id and k.status in ('done', 'cancelled'))
                and (bk.odometer_in_km is null$n$);
select pg_temp.patch_fn('app.job_recover_charges(timestamptz)'::regprocedure,
  $o$Read the odometer and fuel at the pickup and the return from the dashboard photos and correct the readings, so the km overage and fuel are billed.$o$,
  $n$Open the return on the booking and enter the odometer and fuel at the pickup and the return (from the dashboard photos, the car or the renter), so the km overage and fuel are billed. If nobody knows a reading, close this with that note: nothing is billed for it.$n$);
