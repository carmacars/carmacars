-- 7766 (REQ-1405, the owner Dec 25 2026): the faults and false alarms the alerts showed.
--   1. An expired offer reopened with new dates kept the rental charge of the old dates (a one-day offer went out at a four-day
--      price). The dates now go through app.adjust_booking, as any edit of a request does: the charge comes from the rates and a
--      price typed for another number of days is dropped; one typed for the same number of days stays.
--   2. "Coverage proof missing" was raised for a renter with the Protection Plan or a car with insurance included, who have no
--      proof to send. Not raised any more, and the open ones close.
--   3. "browsing context is going away" is a page that was closed while it still loaded: noise, not a crash.
--   4. An incident left open after a rollback closes once a newer build has run for a day.
--   5. The To do about marketing emails that do not send says what is true now, not what was true the day it was made.
-- Functions are patched from their live definitions; no applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7766: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. a reopened offer with new dates is priced for those dates
select pg_temp.patch_fn('app.reopen_offer(uuid, uuid, jsonb)'::regprocedure,
$o$    update bookings set pickup_at = v_pick, return_at = v_ret, billable_days = calc_billable_days(v_pick, v_ret),
                        km_allowance_total = km_allowance_per_day * calc_billable_days(v_pick, v_ret) where id = p_booking;
    perform app.log_booking_event(p_booking, 'adjusted', 'requested', 'requested', b.current_offer_version,
      format('New dates to reopen the offer: %s to %s (Toronto)', to_char(v_pick at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
             to_char(v_ret at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')), p_by, 'staff');
$o$,
$n$    if b.custom_price_at is not null and calc_billable_days(v_pick, v_ret) = b.billable_days then
      -- a price typed for this many days stays when the rental only moves
      update bookings set pickup_at = v_pick, return_at = v_ret, original_return_at = v_ret where id = p_booking;
      perform app.log_booking_event(p_booking, 'adjusted', 'requested', 'requested', b.current_offer_version,
        format('New dates to reopen the offer: %s to %s (Toronto)', to_char(v_pick at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
               to_char(v_ret at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')), p_by, 'staff');
    else
      -- 7766: the same path as an edit of a request, so the rental charge follows the dates
      perform app.adjust_booking(p_booking, p_by, jsonb_build_object('pickup_at', v_pick, 'return_at', v_ret),
        format('New dates to reopen the offer: %s to %s (Toronto)', to_char(v_pick at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI'),
               to_char(v_ret at time zone 'America/Toronto', 'YYYY-MM-DD HH24:MI')));
      -- a trigger cuts a discount down to the rental: a discount given for more days would send a free rental
      if coalesce(b.staff_discount_cents, 0) + coalesce(b.promo_discount_cents, 0) > 0
         and coalesce(b.staff_discount_cents, 0) + coalesce(b.promo_discount_cents, 0) >= (select x.rental_charge_cents from bookings x where x.id = p_booking) then
        raise exception 'The discount on this booking is as much as the rental for the new dates or more: make a new offer' using errcode = '23514';
      end if;
    end if;
$n$);

-- 2. proof is asked only from a renter who has proof to send
select pg_temp.patch_fn('app.manual_rental_went_out(uuid, uuid)'::regprocedure,
$o$  if b.booking_type <> 'owner' and (b.coverage_confirmed_at is null$o$,
$n$  if b.booking_type <> 'owner' and coalesce(b.coverage_option, 0) not in (3, 4) and (b.coverage_confirmed_at is null$n$);
-- added at the end: 7565 and 7654 wrapped this function in another order on the live site
select pg_temp.patch_fn('app.dh_resolved_tasks()'::regprocedure,
E'\n$function$\n', $n$
  union all
  select t.id, 'No proof to send: ' || app.coverage_option_label(b.coverage_option)
    from tasks t join bookings b on b.id = t.booking_id
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'live_rental_coverage' and b.coverage_option in (3, 4)
     and b.status = 'on_rent'
$function$
$n$);

-- 3. a page closed while it loaded
select pg_temp.patch_fn('app.client_error_kind(text, text)'::regprocedure,
  'transition was aborted|', 'browsing context is going away|transition was aborted|');

-- 4. a rollback's incident: once another build than the bad one and the one before it has run for a day, there is nothing left to look at
select pg_temp.patch_fn('app.job_heal(timestamptz)'::regprocedure,
$o$h.status in ('open', 'escalated') and not h.keep_open and$o$,
$n$h.status in ('open', 'escalated')
              and (not h.keep_open or (h.key = 'deploy_errors' and h.last_seen < p_now - interval '1 day'
                    and exists (select 1 from heal_server_state ss where ss.web_tag is not null and ss.deployed_at < p_now - interval '1 day'
                                 and ss.web_tag is distinct from h.evidence ->> 'tag' and ss.web_tag is distinct from h.evidence ->> 'previous')))
              and$n$);

-- 5. the To do follows the report
select pg_temp.patch_fn('app.marketing_email_check(timestamptz)'::regprocedure,
$o$    on conflict do nothing;
$o$,
$n$    on conflict do nothing;
    update tasks t set title = format('%s marketing email type(s) not sending', n),
           detail = left('Admin > Marketing > Email campaigns, Sent in the last 7 days: ' || v_list, 2000)
     where t.dedupe_key = 'marketing_email_flags' and t.status in ('open', 'in_progress', 'waiting')
       and position(left(v_list, 1900) in coalesce(t.detail, '')) = 0;
$n$);

-- the reports already stored get the right kind (their To do then closes by itself)
update client_errors set kind = 'transition' where kind = 'crash' and message ilike '%browsing context is going away%';
