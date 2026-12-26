-- 7786 (REQ-1413, Dec 26 2026): cars were out with no signed terms for the day. A rental over 30 days has an agreement for
-- each period (0148); starting a period cancelled whatever was still unsigned or not countersigned, and the new agreement
-- covered only the later days (CC-10653, CC-10293, CC-10023, CC-10022). Now:
-- 1. an agreement the renter signed is never cancelled by the next period: it is kept as superseded, for its own days;
-- 2. an unsigned one stays open until the new one is made, and the new one also covers the days nobody signed for;
-- 3. a period already sent follows the booking's dates; one signed, charged or paid keeps its price;
-- 4. a To do for every car on rent with nothing signed for today;
-- 5. "Resend an agreement" also sends a first agreement, and the connector says how often it was sent;
-- 6. a later period's signature is countersigned and gets its signed PDF, for a rental booked on the website too;
-- 7. a renter the site sends nothing to signs a later period on the staff member's device.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7786: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

-- ---------- which period an agreement is for, and the first period it covers
-- the period the booking's agreement is for now: the last one sent; null for a rental of one period
create function app.agreement_period_now(p_booking uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when count(*) > 1 then max(bp.seq) filter (where bp.status in ('opening', 'issued')) end
    from booking_periods bp where bp.booking_id = p_booking and bp.status <> 'cancelled'
$$;

-- the last period the rental still reaches (one kept past an earlier return does not count)
create function app.agreement_last_period(p_booking uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select max(bp.seq) from booking_periods bp join bookings b on b.id = bp.booking_id where bp.booking_id = p_booking and bp.status <> 'cancelled' and (bp.seq = 1 or bp.starts_at < b.return_at)
$$;

-- the first period with no signature before p_seq: after the last one the renter signed for
create function app.agreement_first_unsigned(p_booking uuid, p_seq integer) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select least(p_seq, 1 + greatest(
    coalesce((select max(coalesce(a.period_seq, 1)) from rental_agreements a where a.booking_id = p_booking and a.renter_signed_at is not null
                and a.status in ('signed', 'completed', 'superseded') and coalesce(a.period_seq, 1) < p_seq), 0),
    case when exists (select 1 from paper_signatures ps where ps.booking_id = p_booking and ps.voided_at is null) then 1 else 0 end))
$$;

create function app.agreement_period_mark() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  new.period_seq := coalesce(new.period_seq, app.agreement_period_now(new.booking_id));
  if new.period_seq is not null then new.covers_from_seq := coalesce(new.covers_from_seq, app.agreement_first_unsigned(new.booking_id, new.period_seq)); end if;
  return new;
end $$;

-- is the renter's signature there for this moment? A signed agreement covers its periods as the booking has them now (a
-- change after signing applies without a new signature, section 15.4); the last period also covers a late return.
create function app.agreement_signed_for(p_booking uuid, p_at timestamptz default now()) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from paper_signatures ps where ps.booking_id = p_booking and ps.voided_at is null
                   and (app.agreement_period_now(p_booking) is null or p_at < (select bp.ends_at from booking_periods bp where bp.booking_id = p_booking and bp.seq = 1)))
      or exists (
    select 1 from rental_agreements a
     where a.booking_id = p_booking and a.renter_signed_at is not null and a.status in ('signed', 'completed', 'superseded')
       and (coalesce(app.agreement_last_period(p_booking), 1) <= 1
            or exists (select 1 from booking_periods bp where bp.booking_id = p_booking and bp.status <> 'cancelled'
                        -- a period the rental no longer reaches: its agreement counts for the last one left
                        and bp.seq = least(coalesce(a.period_seq, 1), app.agreement_last_period(p_booking))
                        and (p_at < bp.ends_at or bp.seq = app.agreement_last_period(p_booking))
                        and p_at >= coalesce((select f.starts_at from booking_periods f where f.booking_id = p_booking and f.seq = least(coalesce(a.covers_from_seq, a.period_seq, 1), bp.seq)), bp.starts_at) - interval '1 day')))
$$;

-- the period a car on rent needs a signature for today and has no agreement for; null: signed, waiting, or one period only
create function app.agreement_period_to_make(p_booking uuid) returns integer
language sql stable security definer set search_path = public, app, pg_temp as $$
  select q.seq from (select max(bp.seq) as seq from booking_periods bp join bookings b on b.id = bp.booking_id
                      where bp.booking_id = p_booking and b.status = 'on_rent' and b.booking_type <> 'owner' and bp.status <> 'cancelled' and bp.starts_at <= now() and bp.starts_at < b.return_at) q
   where q.seq > 1 and not app.agreement_signed_for(p_booking)
     and not exists (select 1 from rental_agreements a where a.booking_id = p_booking and a.status = 'open' and coalesce(a.period_seq, 1) >= q.seq)
$$;

-- ---------- 1 and 2: the next period cancels nothing
select pg_temp.patch_fn('public.server_period_begin(uuid,integer)'::regprocedure,
$q$  update rental_agreements set status = 'superseded' where booking_id = p_booking and status = 'completed';
  update rental_agreements set status = 'voided', voided_at = now(), void_reason = format('Replaced by the agreement for period %s', p_seq)
   where booking_id = p_booking and status in ('open', 'signed');$q$,
$q$  -- 7786: one just signed gets its signed copy first: that is made from the booking's current agreement
  if exists (select 1 from rental_agreements a join signature_requests q on q.id = a.signature_request_id where a.booking_id = p_booking and a.status in ('signed', 'completed')
              and coalesce(a.period_seq, 1) < p_seq and a.renter_signed_at > now() - interval '1 day' and q.signed_document_id is null) then
    raise exception 'The renter signed the agreement before this one a moment ago: this one is made once that signed copy is filed. Try again in a few minutes' using errcode = '55000';
  end if;
  -- signed by the renter, countersigned or not: kept for its own days. An unsigned one stays open until the new
  -- one, which covers its days too, takes its place (app.open_rental_agreement).
  update rental_agreements set status = 'superseded' where booking_id = p_booking and status in ('signed', 'completed') and coalesce(period_seq, 1) < p_seq;
  -- made by staff on the day: an earlier period never sent is covered by this one
  update booking_periods set status = 'issued', issued_at = now() where booking_id = p_booking and seq < p_seq and status in ('upcoming', 'opening');$q$);

-- one just signed gets its signed copy first: that is made from the booking's current agreement
select pg_temp.patch_fn('public.server_periods_due(integer)'::regprocedure,
$q$       and not exists (select 1 from booking_periods e where$q$,
$q$       and not exists (select 1 from rental_agreements a join signature_requests q on q.id = a.signature_request_id where a.booking_id = bp.booking_id and a.status in ('signed', 'completed')
                        and a.renter_signed_at > now() - interval '1 day' and q.signed_document_id is null)
       and not exists (select 1 from booking_periods e where$q$);

-- signed for an earlier period while the next one was being made: it stays that period's, and the next one is made on the next run
select pg_temp.patch_fn('public.server_period_done(uuid,integer,boolean,text)'::regprocedure,
$q$  update rental_agreements set period_seq = p_seq where id = a.id;$q$,
$q$  if a.id is null or (a.status in ('signed', 'completed') and coalesce(a.period_seq, 1) < p_seq) then return jsonb_build_object('ok', false, 'waits', true); end if;
  update rental_agreements set period_seq = p_seq where id = a.id;$q$);
-- a renter with no account gets no email of it: staff made it on their device
select pg_temp.patch_fn('public.server_period_done(uuid,integer,boolean,text)'::regprocedure,
$q$  perform public.server_agreement_auto_done(p_booking, true, null, 'period');$q$,
$q$  if exists (select 1 from renters x where x.id = b.renter_id and x.user_id is not null) then perform public.server_agreement_auto_done(p_booking, true, null, 'period'); end if;$q$);
select pg_temp.patch_fn('app.agreement_kept_quiet(uuid,uuid)'::regprocedure,
$q$  select max(o.opened_at) into v_since from$q$,
$q$  if exists (select 1 from booking_periods x join bookings k on k.id = x.booking_id join renters n on n.id = k.renter_id
              where x.booking_id = p_booking and x.seq > 1 and x.status = 'opening' and n.user_id is null) then return true; end if;
  select max(o.opened_at) into v_since from$q$);

select pg_temp.patch_fn('public.server_agreement_facts_pre2812(uuid,uuid)'::regprocedure,
$q$  v_n integer;
begin$q$,
$q$  v_n integer;
  v_first integer;
  v_seq integer;
  v_return timestamptz;
  c record;
begin$q$);
select pg_temp.patch_fn('public.server_agreement_facts_pre2812(uuid,uuid)'::regprocedure,
$q$  return v || jsonb_build_object('period', jsonb_build_object('seq', bp.seq, 'of', v_n, 'starts_at', bp.starts_at, 'ends_at', bp.ends_at, 'days', bp.days,
    'amount_cents', bp.amount_cents,$q$,
$q$  -- 7786: from the first period nobody signed for; an agreement already signed keeps what it covered
  select coalesce(a.period_seq, 1), coalesce(a.covers_from_seq, a.period_seq, 1) into v_seq, v_first from rental_agreements a where a.booking_id = p_booking and a.status in ('signed', 'completed') limit 1;
  if v_seq is null then v_seq := bp.seq; v_first := app.agreement_first_unsigned(p_booking, bp.seq); end if;
  select min(x.starts_at) as starts_at, least(max(x.ends_at), v_return) as ends_at, sum(x.days)::integer as days, sum(x.amount_cents)::bigint as cents into c
    from booking_periods x where x.booking_id = p_booking and x.status <> 'cancelled' and x.seq between least(v_first, v_n) and least(v_seq, v_n);
  return v || jsonb_build_object('period', jsonb_build_object('seq', least(v_seq, v_n), 'from_seq', least(v_first, v_n), 'of', v_n, 'starts_at', c.starts_at, 'ends_at', c.ends_at, 'days', c.days,
    'amount_cents', c.cents,$q$);

-- a period kept past an earlier return prints what is left of the rental
select pg_temp.patch_fn('public.server_agreement_facts_pre2812(uuid,uuid)'::regprocedure,
$q$  select count(*) into v_n from booking_periods where booking_id = p_booking and status <> 'cancelled';$q$,
$q$  v_n := app.agreement_last_period(p_booking);
  select b.return_at into v_return from bookings b where b.id = p_booking;$q$);

-- did the renter sign for this period?
create function app.agreement_covers(p_booking uuid, p_seq integer) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from rental_agreements x where x.booking_id = p_booking and x.renter_signed_at is not null and x.status in ('signed', 'completed', 'superseded')
                   and p_seq between coalesce(x.covers_from_seq, x.period_seq, 1) and coalesce(x.period_seq, 1))
$$;

-- ---------- 3: a period already sent follows the booking's dates. One the rental no longer reaches goes when the days left
-- are signed for, and its agreement with it; else it stays, so there is still an agreement to sign. The price of a period
-- signed, charged or paid never moves (kept_cents holds it through a shorter or cheaper spell): the difference is on the
-- periods after it.
create or replace function app.booking_periods_sync(p_booking uuid) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  a rental_agreements;
  o booking_periods;
  r record;
  v_n integer;
  v_total bigint;
  v_paid bigint;
  v_sum bigint := 0;
  v_was bigint := 0;
  v_amt bigint;
  v_keep bigint;
  v_days integer := 0;
  v_base bigint;
  v_base_days integer;
begin
  select * into b from bookings where id = p_booking;
  if b.id is null then return 0; end if;
  if b.status::text in ('cancelled', 'declined', 'expired') then
    update booking_periods set status = 'cancelled' where booking_id = p_booking and status in ('upcoming', 'opening');
    return 0;
  end if;
  select greatest(count(*), 1) into v_n from app.rental_periods(b.pickup_at, b.return_at);
  update booking_periods bp set status = 'cancelled' where bp.booking_id = p_booking and bp.seq > v_n and bp.status in ('opening', 'issued') and coalesce(bp.charge_status, '') not in ('pending', 'charged')
     and app.agreement_first_unsigned(p_booking, bp.seq) > v_n
     and not exists (select 1 from rental_agreements x where x.booking_id = p_booking and x.period_seq = bp.seq and x.renter_signed_at is not null and x.status <> 'voided');
  if found then
    if exists (select 1 from rental_agreements x where x.booking_id = p_booking and x.status = 'open' and x.period_seq > v_n) then
      perform app.void_rental_agreements(p_booking, 'The rental ends before the period this agreement was for');
    end if;
    -- the last one signed is the booking's agreement again
    if not exists (select 1 from rental_agreements x where x.booking_id = p_booking and x.status in ('open', 'signed', 'completed')) then
      update rental_agreements set status = case when completed_at is not null then 'completed' else 'signed' end
       where id = (select x.id from rental_agreements x where x.booking_id = p_booking and x.status = 'superseded' and x.renter_signed_at is not null
                    order by coalesce(x.period_seq, 1) desc, x.opened_at desc limit 1) returning * into a;
      if a.id is not null then
        update bookings set agreement_number = a.agreement_number, signature_request_id = a.signature_request_id,
               agreement_document_id = coalesce((select q.signed_document_id from signature_requests q where q.id = a.signature_request_id), a.document_id) where id = p_booking;
      end if;
    end if;
  end if;
  if v_n = 1 and not exists (select 1 from booking_periods bp where bp.booking_id = p_booking and bp.seq > 1 and bp.status in ('opening', 'issued')) then
    delete from booking_periods where booking_id = p_booking and status in ('upcoming', 'cancelled');
    -- the first one stays when it is there, with the dates and the price of the shorter rental
    if not exists (select 1 from booking_periods bp where bp.booking_id = p_booking) then return 0; end if;
  end if;
  -- one kept past the return costs nothing now
  update booking_periods bp set amount_cents = 0,
         kept_cents = coalesce(bp.kept_cents, case when bp.amount_cents > 0 and (bp.charge_status in ('pending', 'charged') or app.agreement_covers(p_booking, bp.seq)) then bp.amount_cents end)
   where bp.booking_id = p_booking and bp.seq > v_n and bp.status in ('opening', 'issued') and bp.amount_cents <> 0;
  v_total := coalesce(b.renter_due_at_booking_cents, b.total_due_at_booking_cents, 0);
  v_paid := greatest(app.booking_rental_paid_cents(p_booking), 0);
  v_base := v_total;
  v_base_days := b.billable_days;
  for r in select * from app.rental_periods(b.pickup_at, b.return_at) loop
    select * into o from booking_periods where booking_id = p_booking and seq = r.seq and status <> 'cancelled';
    v_was := v_was + coalesce(o.kept_cents, o.amount_cents, 0);
    v_days := v_days + r.days;
    v_keep := coalesce(o.kept_cents, case when o.amount_cents > 0 and (o.charge_status in ('pending', 'charged') or v_was <= v_paid or app.agreement_covers(p_booking, r.seq)) then o.amount_cents end);
    if r.seq = v_n then
      v_amt := v_total - v_sum;
    elsif v_keep is not null then
      v_amt := least(v_keep, v_total - v_sum);
      v_base := v_total - v_sum - v_amt;
      v_base_days := b.billable_days - v_days;
    else
      v_amt := least(round(v_base::numeric * r.days / greatest(v_base_days, 1))::bigint, v_total - v_sum);
    end if;
    v_sum := v_sum + v_amt;
    insert into booking_periods (booking_id, seq, starts_at, ends_at, days, amount_cents, kept_cents, status, issued_at)
    values (p_booking, r.seq, r.starts_at, r.ends_at, r.days, v_amt, v_keep, case when r.seq = 1 then 'issued' else 'upcoming' end, case when r.seq = 1 then now() end)
    on conflict (booking_id, seq) do update set starts_at = excluded.starts_at, ends_at = excluded.ends_at, days = excluded.days, amount_cents = excluded.amount_cents, kept_cents = excluded.kept_cents,
      status = case when booking_periods.status = 'cancelled' then 'upcoming' else booking_periods.status end;
  end loop;
  delete from booking_periods where booking_id = p_booking and seq > v_n and status in ('upcoming', 'cancelled');
  return v_n;
end $$;

-- a rental of one period has no rows: when it grows past it, the first one starts from what the rental cost until now
select pg_temp.patch_fn('app.booking_periods_trg()'::regprocedure,
$q$      perform app.booking_periods_sync(new.id);$q$,
$q$      if tg_op = 'UPDATE' and new.return_at > old.return_at and old.renter_due_at_booking_cents > 0
         and not exists (select 1 from booking_periods bp where bp.booking_id = new.id) and (select count(*) from app.rental_periods(old.pickup_at, old.return_at)) = 1
         and (select count(*) from app.rental_periods(new.pickup_at, new.return_at)) > 1 then
        insert into booking_periods (booking_id, seq, starts_at, ends_at, days, amount_cents, status, issued_at)
        values (new.id, 1, old.pickup_at, old.return_at, greatest(old.billable_days, 1), old.renter_due_at_booking_cents, 'issued', now());
      end if;
      perform app.booking_periods_sync(new.id);$q$);

-- ---------- 4: a car out with nothing signed for today
create or replace function app.job_unsigned_out(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare r record; v_n integer := 0;
begin
  update tasks t set status = 'done', completed_at = p_now,
         completion_note = case when b.status = 'on_rent' then 'The renter signed the agreement' else 'The rental is ' || replace(b.status::text, '_', ' ') end
    from bookings b
   where t.task_type = 'rental_out_unsigned' and t.status in ('open', 'in_progress', 'waiting') and b.id = t.booking_id
     and (b.status <> 'on_rent' or app.agreement_signed_for(b.id, p_now));
  for r in
    select q.*, 'rental_out_unsigned:' || q.id || case when q.signed_before then ':p' || coalesce(q.seq, 1) else '' end as k from (
      select b.id, b.booking_number, b.vehicle_id, b.renter_id, coalesce(b.handed_over_at, b.pickup_at) as out_at,
             b.bill_to <> 'renter' or b.insurer_id is not null or b.insurer_adjuster_id is not null or b.insurer_rate_id is not null as insurance,
             coalesce(b.do_not_email, false) or coalesce(b.agreement_on_paper, false) or not exists (select 1 from renters x where x.id = b.renter_id and x.user_id is not null) as quiet,
             exists (select 1 from rental_agreements a where a.booking_id = b.id and a.status <> 'voided' and a.renter_signed_at is not null) as signed_before,
             (select max(bp.seq) from booking_periods bp where bp.booking_id = b.id and bp.status <> 'cancelled' and bp.starts_at <= p_now) as seq
        from bookings b
       where b.status = 'on_rent' and b.booking_type <> 'owner' and not coalesce(b.is_placeholder, false)
         and coalesce(b.handed_over_at, b.pickup_at) < p_now - interval '2 hours' and not app.agreement_signed_for(b.id, p_now)) q
     where not exists (select 1 from tasks t where t.dedupe_key = 'rental_out_unsigned:' || q.id || case when q.signed_before then ':p' || coalesce(q.seq, 1) else '' end)
       -- the first To do still open, or closed by a person in this period: not asked twice
       and not exists (select 1 from tasks t where t.dedupe_key = 'rental_out_unsigned:' || q.id
                        and (t.status in ('open', 'in_progress', 'waiting')
                             or t.completed_at >= coalesce((select bp.starts_at from booking_periods bp where bp.booking_id = q.id and bp.seq = q.seq), '-infinity')))
     order by q.out_at limit 100
  loop
    perform app.raise_task(p_type => 'rental_out_unsigned',
      p_title => left(case when r.signed_before then format('%s: nothing signed for today, only for the earlier days', r.booking_number)
                           else format('%s: out since %s and the renter has not signed', r.booking_number, app.fmt_at(r.out_at)) end, 200),
      p_detail => case when r.insurance then 'An insurance rental: staff ask for this signature. ' else '' end
        || case when r.quiet then 'The site sends this renter nothing by itself. Read the booking notes first. Unless they say not to ask, open the booking when the renter is with you, press Sign now on this device, then Prepare the agreement to sign now.'
                else 'The signing link may have gone out once or twice and been missed. Read the booking notes first. Unless they say not to ask again, call the renter and resend it from the booking.' end
        || ' Mark this done and it does not come back for these days.',
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => r.k);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

update task_rules set description = 'REQ-1413: a car has been out for 2 hours or more and the renter has signed nothing for today. Read the booking notes, then call the renter and resend the signing link, or have them sign on your device.'
 where task_type = 'rental_out_unsigned';

-- ---------- 5: resend a first agreement too, and say how often it went out
select pg_temp.patch_fn('app.door_pre0155(uuid,text,text,text,jsonb)'::regprocedure,
$q$      if v_v is null then raise exception 'No version of the agreement waits for a signature' using errcode = '23514'; end if;$q$,
$q$      if v_v is null then   -- 7786: the agreement itself still waits for the renter
        if exists (select 1 from bookings x where x.id = v_b and x.do_not_email) then
          raise exception 'This booking is marked do not email: nothing was sent. The renter can sign on your device: Sign now on this device, on the booking' using errcode = '23514'; end if;
        return jsonb_build_object('sent', case when (app.signing_link_send(p_user, jsonb_build_object('booking', v_b, 'channel', 'email')) ->> 'sent')::boolean then 1 else 0 end);
      end if;$q$);
select pg_temp.patch_fn('app.api_read(uuid,text,jsonb)'::regprocedure,
$q$'link_sent_at', s.link_sent_at, 'sent_count', s.link_sent_count)$q$,
$q$'link_sent_at', greatest(s.link_sent_at, m.at), 'sent_count', s.link_sent_count + m.n)$q$);
select pg_temp.patch_fn('app.api_read(uuid,text,jsonb)'::regprocedure,
$q$from rental_agreement_signers s where s.agreement_id = g.id)) order by$q$,
$q$from rental_agreement_signers s cross join lateral (select count(*)::integer as n, max(e.created_at) as at from app_events e
                          where e.code = 'renter_agreement_ready' and e.entity_id = g.id and s.signer_role = 'renter' and e.payload ->> 'signer_id' = s.id::text) m where s.agreement_id = g.id)) order by$q$);
select pg_temp.patch_fn('app.api_read(uuid,text,jsonb)'::regprocedure,
$q$'admin_path', '/admin/bookings/' || (select b.booking_number from bookings b where b.id = v_b));
  when 'get_claim' then$q$,
$q$'signed_for_today', app.agreement_signed_for(v_b),
      'admin_path', '/admin/bookings/' || (select b.booking_number from bookings b where b.id = v_b));
  when 'get_claim' then$q$);

-- ---------- 6: a website booking's later period was signed and never countersigned, so it got no signed PDF
select pg_temp.patch_fn('app.manual_agreement_complete_pre0074(uuid)'::regprocedure,
$q$if a.id is null or not (b.added_by_staff or$q$, $q$if a.id is null or not (b.added_by_staff or app.booking_added_live(b) or$q$);
select pg_temp.patch_fn('app.manual_agreement_complete(uuid)'::regprocedure,
$q$    if v_paid then$q$,
$q$    if app.agreement_period_now(p_booking) > 1 then   -- 7786: the job of the period before is done: this one has its own copy
      update pdf_jobs set status = 'queued', next_attempt_at = now(), last_error = null, done_at = null, attempts = 0, sweep_count = 0
       where kind = 'renter_signed_copy' and ref = b.id and status in ('done', 'failed');
    end if;
    if v_paid or app.agreement_period_now(p_booking) > 1 then$q$);

-- ---------- 7: "Sign now on this device" makes the agreement of the period that needs one (no email needed for it)
select pg_temp.patch_fn('public.server_sign_now_prepare(uuid,uuid)'::regprocedure,
$q$  if exists (select 1 from rental_agreements a where a.booking_id = b.id and a.status in ('open', 'signed', 'completed')) then$q$,
$q$  if app.agreement_period_to_make(b.id) is null and exists (select 1 from rental_agreements a where a.booking_id = b.id and a.status in ('open', 'signed', 'completed')) then$q$);
select pg_temp.patch_fn('public.server_sign_now_prepare(uuid,uuid)'::regprocedure,
$q$jsonb_build_object('ready', false, $q$, $q$jsonb_build_object('ready', false, 'period', app.agreement_period_to_make(b.id), $q$);
select pg_temp.patch_fn('app.in_person_signing_pre5280(uuid,uuid)'::regprocedure,
$q$order by opened_at desc limit 1;$q$, $q$order by opened_at desc limit 1;
  if app.agreement_period_to_make(b.id) is not null then a := null; end if;   -- 7786: the one there is for earlier days: prepare the next$q$);

-- ---------- the period of agreements made before this (their number says it)
update rental_agreements set period_seq = substring(agreement_number from '-P([0-9]+)$')::integer
 where period_seq is null and agreement_number ~ '-P[0-9]+$';

-- ---------- what the old rule cancelled although the renter had signed it: kept again, for its own days
do $$
declare r record;
begin
  for r in update rental_agreements a set status = 'superseded', voided_at = null
            where a.status = 'voided' and a.renter_signed_at is not null and a.void_reason like 'Replaced by the agreement for period %' returning a.*
  loop
    perform app.log_booking_event(r.booking_id, 'adjusted', null, null, null,
      format('Agreement %s, signed by the renter, counts again for its own days: the next period''s agreement had cancelled it by mistake', r.agreement_number), null, 'system',
      jsonb_build_object('agreement_id', r.id, 'migration', 7786));
  end loop;
end $$;

revoke all on function app.agreement_period_now(uuid), app.agreement_first_unsigned(uuid, integer), app.agreement_period_mark(), app.agreement_signed_for(uuid, timestamptz), app.agreement_last_period(uuid), app.agreement_period_to_make(uuid), app.agreement_covers(uuid, integer) from public, anon, authenticated;
grant execute on function app.agreement_period_now(uuid), app.agreement_first_unsigned(uuid, integer), app.agreement_period_mark(), app.agreement_signed_for(uuid, timestamptz), app.agreement_last_period(uuid), app.agreement_period_to_make(uuid), app.agreement_covers(uuid, integer) to service_role;

-- last: these lock the table, for a moment only
set local lock_timeout = '5s';
alter table public.rental_agreements add column covers_from_seq integer check (covers_from_seq >= 1);
comment on column public.rental_agreements.covers_from_seq is '7786 (REQ-1413): the first period this agreement covers; it covers every period from there to period_seq. Null: one period, or made before 7786 (its own period only).';
create trigger agreement_period_mark before insert on public.rental_agreements for each row execute function app.agreement_period_mark();
alter table public.booking_periods add column kept_cents bigint check (kept_cents >= 0);
comment on column public.booking_periods.kept_cents is '7786 (REQ-1413): the price of a period the renter signed, was charged or paid for. Null: it still follows the booking''s price.';
