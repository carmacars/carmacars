-- 6640 (REQ-1063, follows REQ-121). The owner (Nov 27): "The e-transfers u don't know for sure what they correlate to
-- should go to the rental desk doc". Since 5350 each unmatched e-Transfer has a Finance To do, but nothing looks again
-- and nothing says when one has waited too long (Dec 12: 12 sat unmatched, 11 of them for more than 3 days).
--   1. app.job_etransfer_overdue, every hour: each unmatched e-Transfer older than 3 days (by the date it was sent) is
--      looked at again. If the sender's full name is one renter's, that renter has exactly one booking waiting for
--      payment, confirmed or on rent that is owed money by e-Transfer, the amount is the rental, the deposit or both,
--      and no e-Transfer of that amount is recorded on it yet, the receipt is matched to that booking. Matching only
--      raises the Check e-Transfer To do of 5350: Finance still confirms it, nothing is recorded and no money moves.
--      Anything else stays unmatched and gets one Admin To do "Overdue e-Transfer", once.
--   2. etransfer_receipts.overdue_at keeps the once. A decision by Finance closes the overdue To do with the others.
-- SCHEMA_MARKER 6640.
set local check_function_bodies = off;

alter table etransfer_receipts add column if not exists overdue_at timestamptz;
comment on column etransfer_receipts.overdue_at is 'When the e-Transfer had waited more than 3 days with no booking and the Admins got the Overdue e-Transfer To do (6640, REQ-1063).';

create function app.etransfer_overdue_candidates(p_receipt uuid) returns uuid[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(distinct x.id), '{}')
    from etransfer_receipts r
    join renters rr on rr.merged_into is null
    left join users u on u.id = rr.user_id
    join bookings x on x.renter_id = rr.id and x.status in ('pending_payment', 'confirmed', 'on_rent')
   where r.id = p_receipt
     and app.etransfer_names_match(r.sender_name, concat_ws(' ', rr.legal_name, u.full_name))
     and r.amount_cents in ((app.etransfer_owed(x.id) ->> 'total_cents')::bigint, nullif((app.etransfer_owed(x.id) ->> 'rental_cents')::bigint, 0),
                            nullif((app.etransfer_owed(x.id) ->> 'deposit_cents')::bigint, 0))
$$;

create function app.job_etransfer_overdue(p_now timestamptz default now(), p_days integer default 3) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r etransfer_receipts;
  c uuid[];
  v jsonb;
  v_task uuid;
  v_why text;
  n_matched integer := 0;
  n_overdue integer := 0;
begin
  for r in select * from etransfer_receipts
            where status = 'unmatched' and coalesce(sent_at, created_at) < p_now - make_interval(days => greatest(coalesce(p_days, 3), 1))
            order by coalesce(sent_at, created_at) loop
    c := app.etransfer_overdue_candidates(r.id);
    v_why := null;
    -- already placed by hand (its bank reference is on a recorded payment, or the same amount is recorded on the one booking
    -- it would match): never place it twice, and say so on the To do
    select 'Its bank reference is already on a recorded payment (' || b.booking_number || '): mark it not a booking payment, or check before placing it again'
      into v_why from manual_payments m join bookings b on b.id = m.booking_id
     where r.bank_reference is not null and m.reference = r.bank_reference and m.voided_at is null limit 1;
    if v_why is null and cardinality(c) = 1 then
      if exists (select 1 from manual_payments m where m.booking_id = c[1] and m.method = 'e_transfer' and m.voided_at is null and m.amount_cents = r.amount_cents) then
        v_why := 'An e-Transfer of this amount is already recorded on the booking it would match: check before placing it';
      else
        v := app.etransfer_receipt_attach(r.id, c[1], null, 'automatic after 3 days: the sender''s name and an amount owed by e-Transfer');
        update tasks set status = 'done', completed_at = now(), completion_note = 'Matched by the 3-day check; Finance confirms the Check e-Transfer', wake_at = null
         where id = any (r.todo_task_ids) and status in ('open', 'in_progress', 'waiting');
        n_matched := n_matched + 1;
        continue;
      end if;
    elsif v_why is null and cardinality(c) > 1 then
      v_why := 'More than one booking of this sender could be owed this amount';
    end if;
    if r.overdue_at is null then
      v_task := app.raise_task(p_type => 'etransfer_match',
        p_title => format('Overdue e-Transfer: %s from %s (%s)', app.fmt_money(r.amount_cents), coalesce(r.sender_name, 'an unknown sender'), r.receipt_number),
        p_detail => format('%s (%s) arrived %s and is still not on a booking. %s. Match it to its booking, or mark it not a booking payment with the reason.',
                           app.etransfer_source_words(r.source), r.receipt_number, to_char(coalesce(r.sent_at, r.created_at) at time zone 'America/Toronto', 'Mon DD'),
                           coalesce(v_why, 'No booking number in its message and no booking of this sender is owed this amount')),
        p_related_table => 'etransfer_receipts', p_related_id => r.id, p_dedupe => 'etransfer_overdue:' || r.id, p_queue => 'admin');
      update etransfer_receipts set overdue_at = p_now, todo_task_ids = todo_task_ids || array_remove(array[v_task], null) where id = r.id;
      n_overdue := n_overdue + 1;
    end if;
  end loop;
  return jsonb_build_object('matched', n_matched, 'overdue', n_overdue);
end $$;
revoke all on function app.etransfer_overdue_candidates(uuid) from public, anon, authenticated;
revoke all on function app.job_etransfer_overdue(timestamptz, integer) from public, anon, authenticated;
grant execute on function app.etransfer_overdue_candidates(uuid), app.job_etransfer_overdue(timestamptz, integer) to service_role;

do $$
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then return; end if;
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise warning 'pg_cron could not be created in this database (%): the e-Transfer overdue job is not scheduled', sqlerrm;
    return;
  end;
  perform cron.schedule('carmacars-req1063-etransfer-overdue', '12 * * * *', $q$select app.job_etransfer_overdue()$q$);
end $$;
