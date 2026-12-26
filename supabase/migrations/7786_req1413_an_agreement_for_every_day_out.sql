-- 7786 (REQ-1413, Dec 26 2026): cars were out with no signed terms for the day. A rental over 30 days has an agreement for
-- each period (0148); starting a period cancelled whatever was still unsigned or not countersigned, and the new agreement
-- covered only the later days (CC-10653, CC-10293, CC-10023, CC-10022). Now:
-- 1. an agreement the renter signed is never cancelled by the next period: it is kept as superseded, for its own days;
-- 2. an unsigned one stays open until the new one is made, and the new one also covers the days nobody signed for;
-- 3. a period already sent follows the booking's dates and price;
-- 4. a To do for every car on rent with nothing signed for today;
-- 5. "Resend an agreement" also sends a first agreement, and the connector says how often it was sent.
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
       and ((select count(*) from booking_periods n where n.booking_id = p_booking and n.status <> 'cancelled') <= 1
            or exists (select 1 from booking_periods bp where bp.booking_id = p_booking and bp.status <> 'cancelled'
                        -- a period the rental no longer reaches: its agreement counts for the last one left
                        and bp.seq = least(coalesce(a.period_seq, 1), (select max(m.seq) from booking_periods m where m.booking_id = p_booking and m.status <> 'cancelled'))
                        and (p_at < bp.ends_at or not exists (select 1 from booking_periods l where l.booking_id = p_booking and l.seq > bp.seq and l.status <> 'cancelled'))
                        and p_at >= coalesce((select f.starts_at from booking_periods f where f.booking_id = p_booking and f.seq = least(coalesce(a.covers_from_seq, a.period_seq, 1), bp.seq)), bp.starts_at) - interval '1 day')))
$$;

-- ---------- 1 and 2: the next period cancels nothing
select pg_temp.patch_fn('public.server_period_begin(uuid,integer)'::regprocedure,
$q$  update rental_agreements set status = 'superseded' where booking_id = p_booking and status = 'completed';
  update rental_agreements set status = 'voided', voided_at = now(), void_reason = format('Replaced by the agreement for period %s', p_seq)
   where booking_id = p_booking and status in ('open', 'signed');$q$,
$q$  -- 7786: signed by the renter, countersigned or not: kept for its own days. An unsigned one stays open until the new
  -- one, which covers its days too, takes its place (app.open_rental_agreement).
  update rental_agreements set status = 'superseded' where booking_id = p_booking and status in ('signed', 'completed');$q$);

-- signed for an earlier period while the next one was being made: kept for its own days, and the new one is still made
select pg_temp.patch_fn('app.open_rental_agreement_pre7366(uuid,uuid,text,text,text,text)'::regprocedure,
$q$  if a.id is not null then
    if a.status in ('completed', 'signed') then return a.id; end if;$q$,
$q$  if a.status in ('completed', 'signed') and coalesce(a.period_seq, 1) < app.agreement_period_now(p_booking) then
    update rental_agreements set status = 'superseded' where id = a.id;
    a := null;
  end if;
  if a.id is not null then
    if a.status in ('completed', 'signed') then return a.id; end if;$q$);

select pg_temp.patch_fn('public.server_agreement_facts_pre2812(uuid,uuid)'::regprocedure,
$q$  v_n integer;
begin$q$,
$q$  v_n integer;
  v_first integer;
  c record;
begin$q$);
select pg_temp.patch_fn('public.server_agreement_facts_pre2812(uuid,uuid)'::regprocedure,
$q$  return v || jsonb_build_object('period', jsonb_build_object('seq', bp.seq, 'of', v_n, 'starts_at', bp.starts_at, 'ends_at', bp.ends_at, 'days', bp.days,
    'amount_cents', bp.amount_cents,$q$,
$q$  -- 7786: from the first period nobody signed for; an agreement already signed keeps what it covered
  v_first := coalesce((select coalesce(a.covers_from_seq, a.period_seq) from rental_agreements a where a.booking_id = p_booking and a.status in ('signed', 'completed') and a.period_seq = bp.seq limit 1),
                      app.agreement_first_unsigned(p_booking, bp.seq));
  select min(x.starts_at) as starts_at, sum(x.days)::integer as days, sum(x.amount_cents)::bigint as cents into c
    from booking_periods x where x.booking_id = p_booking and x.status <> 'cancelled' and x.seq between v_first and bp.seq;
  return v || jsonb_build_object('period', jsonb_build_object('seq', bp.seq, 'from_seq', v_first, 'of', v_n, 'starts_at', c.starts_at, 'ends_at', bp.ends_at, 'days', c.days,
    'amount_cents', c.cents,$q$);

-- ---------- 3: a period already sent follows the booking; one the rental no longer reaches goes when nobody signed it
select pg_temp.patch_fn('app.booking_periods_sync(uuid)'::regprocedure,
$q$  if coalesce(v_n, 0) <= 1 then$q$,
$q$  update booking_periods bp set status = 'cancelled' where bp.booking_id = p_booking and bp.seq > greatest(coalesce(v_n, 0), 1) and bp.status in ('opening', 'issued') and bp.charge_payment_id is null
     and not exists (select 1 from rental_agreements a where a.booking_id = p_booking and a.period_seq = bp.seq and a.renter_signed_at is not null and a.status <> 'voided');
  if coalesce(v_n, 0) <= 1 then$q$);
select pg_temp.patch_fn('app.booking_periods_sync(uuid)'::regprocedure,
$q$      status = case when booking_periods.status = 'cancelled' then 'upcoming' else booking_periods.status end
     where booking_periods.status in ('upcoming', 'cancelled') or booking_periods.seq = 1;$q$,
$q$      status = case when booking_periods.status = 'cancelled' then 'upcoming' else booking_periods.status end;$q$);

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
        || 'The signing link may have gone out once or twice and been missed. Read the booking notes first. Unless they say not to ask again, call the renter and resend it from the booking. Mark this done and it does not come back.',
      p_booking => r.id, p_vehicle => r.vehicle_id, p_renter => r.renter_id, p_dedupe => r.k);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------- 5: resend a first agreement too, and say how often it went out
select pg_temp.patch_fn('app.door_pre0155(uuid,text,text,text,jsonb)'::regprocedure,
$q$      if v_v is null then raise exception 'No version of the agreement waits for a signature' using errcode = '23514'; end if;$q$,
$q$      if v_v is null then   -- 7786: the agreement itself still waits for the renter
        if exists (select 1 from bookings x where x.id = v_b and x.do_not_email) then
          raise exception 'This booking is marked do not email: nothing was sent' using errcode = '23514'; end if;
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

revoke all on function app.agreement_period_now(uuid), app.agreement_first_unsigned(uuid, integer), app.agreement_period_mark(), app.agreement_signed_for(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.agreement_period_now(uuid), app.agreement_first_unsigned(uuid, integer), app.agreement_period_mark(), app.agreement_signed_for(uuid, timestamptz) to service_role;

-- last: these lock the table, for a moment only
alter table public.rental_agreements add column covers_from_seq integer check (covers_from_seq >= 1);
comment on column public.rental_agreements.covers_from_seq is '7786 (REQ-1413): the first period this agreement covers; it covers every period from there to period_seq. Null: one period, or made before 7786 (its own period only).';
create trigger agreement_period_mark before insert on public.rental_agreements for each row execute function app.agreement_period_mark();
