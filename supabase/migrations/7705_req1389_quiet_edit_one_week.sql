-- 7705: REQ-1389, three faults seen live on Dec 25 2026.
--   1. A booking edited with "tell the renter" off still emailed the renter: the edit makes a new version of the agreement, and the
--      new version asked for the signature. Now it is made and waits; the booking's history says it was not emailed, and staff send it
--      from the booking. The email also named the day an old offer ran out as the day to sign by: a day in the past is never named.
--   2. A long-term rental was sent next week's pay link while the week in progress was unpaid. Now the To do asks to collect what is
--      owed first, and the next week is offered once that is paid. An open pay link of a week that no longer follows the booking's
--      return is closed, so two weeks are never open at once.
--   3. cancel_pay_link could not choose between two open links of one amount: its answer now gives each link's id (the payment
--      intent, or the link's own id when nobody opened it), and takes either.
-- Nothing here sends anything to a renter. SCHEMA_MARKER 7705.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7705: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. an edit the renter is not told of
-- this version of the agreement was made only because of edits saved without telling the renter; the booking's history says so once
create function app.agreement_kept_quiet(p_booking uuid, p_agreement uuid) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  v_since timestamptz;
begin
  select max(o.opened_at) into v_since from rental_agreements o where o.booking_id = p_booking and o.id <> p_agreement;
  if not coalesce((select bool_and(not x.told_renter) from booking_staff_edits x where x.booking_id = p_booking and x.edited_at >= v_since), false)
     -- something else the renter knows of needs a signature too: a paid extension, a long rental's next period, a new offer
     or exists (select 1 from booking_extensions x where x.booking_id = p_booking and x.status = 'confirmed' and coalesce(x.confirmed_in_writing_at, x.paid_at) >= v_since)
     or exists (select 1 from booking_periods x where x.booking_id = p_booking and x.seq > 1 and (x.agreement_id = p_agreement or (x.status = 'opening' and x.updated_at >= v_since)))
     or exists (select 1 from booking_offers x where x.booking_id = p_booking and x.sent_at >= v_since) then
    return false;
  end if;
  if not exists (select 1 from booking_events e where e.booking_id = p_booking and e.details ->> 'agreement_id' = p_agreement::text and e.details ->> 'kept_quiet' = 'true') then
    select * into b from bookings where id = p_booking;
    perform app.log_booking_event(p_booking, 'adjusted', b.status::text, b.status::text, null,
      'A new version of the agreement waits for the renter''s signature. Not emailed: the change was saved without telling the renter. Send it from the booking when they should sign', null, 'system',
      jsonb_build_object('agreement_id', p_agreement, 'kept_quiet', true));
  end if;
  -- a driver who had their link for an earlier version is not sent another by itself (staff can)
  update rental_agreement_signers g set link_sent_count = o.link_sent_count, link_sent_at = o.link_sent_at
    from (select distinct on (lower(s.signer_email)) lower(s.signer_email) as email, s.link_sent_count, s.link_sent_at
            from rental_agreement_signers s join rental_agreements a on a.id = s.agreement_id
           where a.booking_id = p_booking and a.id <> p_agreement and s.signer_role = 'additional_driver' and s.link_sent_count > 0 order by lower(s.signer_email), s.link_sent_at desc) o
   where g.agreement_id = p_agreement and g.signer_role = 'additional_driver' and g.signed_at is null and g.link_sent_count = 0 and lower(g.signer_email) = o.email;
  return true;
end $$;
revoke all on function app.agreement_kept_quiet(uuid, uuid) from public, anon, authenticated;
grant execute on function app.agreement_kept_quiet(uuid, uuid) to service_role;

-- a booking staff added, or a long rental's next period
select pg_temp.patch_fn('app.open_rental_agreement(uuid, uuid, text, text, text, text)'::regprocedure, E'  v_id uuid;\n', E'  v_id uuid;\n  v_quiet boolean;\n');
select pg_temp.patch_fn('app.open_rental_agreement(uuid, uuid, text, text, text, text)'::regprocedure,
  E'  if b.id is not null and (app.booking_added_live(b)',
  $n$  -- asked first: it also keeps the drivers' links quiet, whatever was mailed in the last day
  -- (one already signed asks for nothing either)
  v_quiet := v_id is distinct from v_prev and (exists (select 1 from rental_agreements x where x.id = v_id and x.status <> 'open') or app.agreement_kept_quiet(p_booking, v_id));
  if not v_quiet and b.id is not null and (app.booking_added_live(b)$n$);
-- every other booking: a driver who was not on the version before still gets their first link
select pg_temp.patch_fn('app.open_rental_agreement_0019(uuid, uuid, text, text, text, text)'::regprocedure,
  $o$(v_reissue or not app.is_booking_renter(p_booking, p_by))))$o$,
  $n$(v_reissue or not app.is_booking_renter(p_booking, p_by))))
              and not (v_reissue and app.agreement_kept_quiet(p_booking, v_id)
                       and exists (select 1 from rental_agreement_signers o join rental_agreements oa on oa.id = o.agreement_id
                                    where oa.booking_id = p_booking and oa.id <> v_id and o.signer_role = g.signer_role and lower(o.signer_email) = lower(g.signer_email)))$n$);
-- the site making the new version by itself, when the edit closed the old one
select pg_temp.patch_fn('public.server_agreement_auto_done(uuid, boolean, text, text)'::regprocedure,
  E'  for g in select * from rental_agreement_signers where agreement_id = a.id and signer_role = \'renter\' and signed_at is null loop\n',
  $n$  if app.agreement_kept_quiet(p_booking, a.id) then return jsonb_build_object('ok', true, 'agreement_id', a.id, 'kept_quiet', true); end if;
  for g in select * from rental_agreement_signers where agreement_id = a.id and signer_role = 'renter' and signed_at is null loop
$n$);
-- nor by the reminder to a renter who left the agreement unsigned while paying
select pg_temp.patch_fn('app.notify_reminders_pre0970(timestamptz)'::regprocedure, $o$where a.status = 'open' and b.status = 'pending_payment'$o$,
  $n$where a.status = 'open' and b.status = 'pending_payment'
              and not exists (select 1 from booking_events e where e.booking_id = b.id and e.details ->> 'agreement_id' = a.id::text and e.details ->> 'kept_quiet' = 'true')$n$);
select pg_temp.patch_fn('app.ntf_payload_base(text,app_events,jsonb)'::regprocedure,
  $o$else coalesce(nullif(btrim(v ->> 'offer_expires_at'), ''), case when b.pickup_at < now()$o$,
  $n$else coalesce(case when b.offer_expires_at > now() then nullif(btrim(v ->> 'offer_expires_at'), '') end, case when b.pickup_at < now()$n$);

-- ================================================================ 2. one week at a time
-- an open link of an extension that can no longer be paid: it lapsed, was declined, or the booking's return moved without it
create function app.extension_links_close(p_booking uuid default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n integer;
begin
  update payment_requests q set status = 'cancelled', last_error = coalesce(q.last_error, 'The return changed: this link was for other dates')
    from booking_extensions e join bookings b on b.id = e.booking_id
   where e.id = q.extension_id and q.covers = 'extension' and q.status = 'open' and q.payment_id is null and (p_booking is null or q.booking_id = p_booking)
     and (e.status in ('lapsed', 'declined') or (e.status = 'approved' and e.previous_return_at <> b.return_at));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function app.extension_links_close(uuid) from public, anon, authenticated;
grant execute on function app.extension_links_close(uuid) to service_role;

-- asked just before a card is charged: a link closed while the renter had its page open takes nothing
select pg_temp.patch_fn('public.server_payreq_still_owed(uuid)'::regprocedure, $o$  if q.kind <> 'charge' or q.covers not in ('rental', 'fees', 'balance')$o$,
  $n$  if q.covers = 'extension' and q.status <> 'paid' and (q.status <> 'open' or not exists (select 1 from booking_extensions e join bookings b on b.id = e.booking_id
       where e.id = q.extension_id and e.status = 'approved' and e.previous_return_at = b.return_at)) then
    return jsonb_build_object('ok', false, 'message', 'This pay link was closed: nothing was charged. Your booking page shows what is owed.');
  end if;
  if q.kind <> 'charge' or q.covers not in ('rental', 'fees', 'balance')$n$);

select pg_temp.patch_fn('app.rolling_sweep()'::regprocedure, E'  n integer := 0;\nbegin\n',
  E'  n integer := 0;\n  v_owed bigint;\nbegin\n  perform app.extension_links_close();\n');
select pg_temp.patch_fn('app.rolling_sweep()'::regprocedure, E'    begin\n      select * into o from app.rolling_offer(b.id);\n',
  $n$    begin
      -- the week in progress first: the next one is offered once what is owed is less than a day of the rental
      v_owed := coalesce(app.booking_part_open(b.id, 'balance'), 0);
      if v_owed > 0 and v_owed >= coalesce((app.booking_all_in(b.id) ->> 'per_day_cents')::bigint, 0) then
        -- once closed by a person it does not come back for the same week
        if not exists (select 1 from tasks t where t.dedupe_key = 'rolling_week_due:' || b.id || ':' || extract(epoch from b.return_at)::bigint || ':owed'
                          and t.completion_note is distinct from 'What was owed is paid') then
          perform app.raise_task(p_type => 'rolling_week_due', p_title => format('Collect %s first: %s', app.fmt_money(v_owed), b.booking_number),
            p_detail => format('Long-term rental paid weekly. It returns %s and %s of the time so far is not paid. Collect that first: the pay link for the next week goes out by itself once it is paid. Or set the end date with End rental on.',
                               app.fmt_at(b.return_at), app.fmt_money(v_owed)),
            p_booking => b.id, p_vehicle => b.vehicle_id, p_renter => b.renter_id, p_related_table => 'bookings', p_related_id => b.id,
            p_priority => 'high', p_dedupe => 'rolling_week_due:' || b.id || ':' || extract(epoch from b.return_at)::bigint || ':owed', p_queue => 'admin');
        end if;
        update rolling_rentals set link_due = false where booking_id = b.id;
        continue;
      end if;
      update tasks set status = 'done', completed_at = now(), completion_note = 'What was owed is paid'
       where dedupe_key like 'rolling_week_due:' || b.id || ':%:owed' and status in ('open', 'in_progress', 'waiting');
      select * into o from app.rolling_offer(b.id);
$n$);

-- ================================================================ 3. the open links, each with its id
select pg_temp.patch_fn('app.pay_link_to_cancel(text, text, bigint)'::regprocedure,
  $o$string_agg(app.fmt_money(amount_cents) || ' (' || covers || ')', ', ' order by created_at)$o$,
  $n$string_agg(app.fmt_money(amount_cents) || ' (' || covers || ', ' || coalesce(processor_intent_id, id::text) || ', made ' || app.fmt_at(created_at) || ')', ', ' order by created_at)$n$);
select pg_temp.patch_fn('app.pay_link_to_cancel(text, text, bigint)'::regprocedure, 'Give amount_cents to choose one', 'Give amount_cents, or payment_intent, to choose one');
select pg_temp.patch_fn('app.pay_link_to_cancel(text, text, bigint)'::regprocedure, $o$    if p_intent !~ '^(int|pi)_$o$,
  $n$    -- a link nobody opened has no payment intent yet: its own id, as the list of a booking's links gives it
    if p_intent ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      select * into q from payment_requests where id = p_intent::uuid;
      if q.id is null then raise exception 'No pay link has the id %', p_intent using errcode = 'P0002'; end if;
      return q;
    end if;
    if p_intent !~ '^(int|pi)_$n$);
