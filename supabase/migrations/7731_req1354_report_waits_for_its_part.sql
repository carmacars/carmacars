-- 7731 (REQ-1354; Abbas Dec 24 2026: "make sure that in the future, every single time it gets done automatically"): a report that
-- the renter sent the deposit could be marked confirmed while only rental money had been recorded: when the rental came in parts
-- that add up to the reported amount, or in one larger e-Transfer once the deposit was held on a card.
--   1. A report is closed by the money of the part it names: once that covers what was reported, or the part is paid in full.
--      More than was reported may be another e-Transfer while the part still owes what was reported: the report stays open.
--   2. An e-Transfer of exactly the amount of an open deposit report pays the deposit first, then the rental. It may take the
--      place of a card hold that was released (7728).
--   3. By hand, a deposit report is not confirmed with another e-Transfer that was recorded as the rental.
-- app.etransfer_auto_record, app.etransfer_candidates and app.etransfer_decide are patched as they are on the database. SCHEMA_MARKER 7731.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7731: the text to change was not found once in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. what closes a report
select pg_temp.patch_fn('app.etransfer_auto_record(uuid,uuid,text,bigint,bigint,text)'::regprocedure, $o$  v_known bigint;$o$, $n$  v_known bigint;
  v_rent_left bigint;
  v_dep_left bigint;
  v_part_left bigint;$n$);
select pg_temp.patch_fn('app.etransfer_auto_record(uuid,uuid,text,bigint,bigint,text)'::regprocedure,
$o$  if r.amount_cents > o.amount_cents and exists (select 1 from app.etransfer_candidates(r.id) k where k.booking_id = b.id and k.rent + k.dep > 0) then o := null; end if;$o$,
$n$  -- (7731) and so is one that names a part this e-Transfer did not pay
  select k.dep into v_dep_left from app.etransfer_candidates(r.id) k where k.booking_id = b.id;
  v_rent_left := greatest(app.booking_part_open(b.id, 'rental') + app.booking_part_open(b.id, 'fees'), 0);
  v_part_left := case o.covers when 'deposit' then v_dep_left when 'rental' then v_rent_left else v_rent_left + v_dep_left end;
  if (o.covers = 'deposit' and p_dep = 0) or (o.covers = 'rental' and v_rent = 0) or (r.amount_cents > o.amount_cents and v_part_left >= o.amount_cents) then o := null; end if;$n$);
select pg_temp.patch_fn('app.etransfer_auto_record(uuid,uuid,text,bigint,bigint,text)'::regprocedure,
$o$    select coalesce(sum(e.amount_cents), 0) into v_known from etransfer_receipts e where e.report_id = o.id and e.status = 'recorded';
    if v_known >= o.amount_cents then$o$,
$n$    select coalesce(sum(m.amount_cents), 0) into v_known from etransfer_receipts e, unnest(e.recorded_payment_ids) p join manual_payments m on m.payment_id = p and m.voided_at is null
     where e.report_id = o.id and e.status = 'recorded' and m.covers <> 'tip' and (o.covers = 'both' or (m.covers = 'deposit') = (o.covers = 'deposit'));
    if v_known >= o.amount_cents or v_part_left = 0 then$n$);

-- ================================================================ 2. the reported deposit
select pg_temp.patch_fn('app.etransfer_candidates(uuid)'::regprocedure,
$o$        (1, e.rent > 0 and e.amt = e.rent, 'rental', 0::bigint, true),$o$,
$n$        -- 7731: this very amount was reported as the deposit
        (0, e.dep > 0 and e.amt <= e.rent + e.dep and exists (select 1 from etransfer_reports q where q.booking_id = e.id and q.status = 'open' and q.covers = 'deposit' and q.amount_cents = e.amt),
         case when e.amt <= e.dep then 'deposit' else 'both' end, least(e.amt, e.dep), true),
        (1, e.rent > 0 and e.amt = e.rent, 'rental', 0::bigint, true),$n$);
select pg_temp.patch_fn('app.etransfer_candidates(uuid)'::regprocedure,
$o$when d.id is null or d.status in ('pending', 'failed') then app.deposit_for_method$o$, $n$when d.id is null or d.status in ('pending', 'failed') or app.deposit_hold_replaced(d) then app.deposit_for_method$n$);
select pg_temp.patch_fn('app.etransfer_candidates(uuid)'::regprocedure,
$o$(d.id is null or d.status in ('pending', 'failed')) then coalesce$o$, $n$(d.id is null or d.status in ('pending', 'failed') or app.deposit_hold_replaced(d)) then coalesce$n$);

-- ================================================================ 3. confirmed by hand
select pg_temp.patch_fn('app.etransfer_decide(uuid,jsonb,text)'::regprocedure,
$o$      -- all of it is there: nothing more to record.$o$,
$n$      -- 7731: the same amount is the reported e-Transfer itself, whatever part it was put on; a larger one needs enough deposit
      -- money, a smaller one some of it (the usual path records the rest)
      if o.covers = 'deposit' and (select case when sum(x.amount_cents) = o.amount_cents then false
             when sum(x.amount_cents) > o.amount_cents then coalesce(sum(x.amount_cents) filter (where x.covers = 'deposit'), 0) < o.amount_cents
             else coalesce(sum(x.amount_cents) filter (where x.covers = 'deposit'), 0) = 0 end from manual_payments x where x.payment_id = any (v_ids)) then
        raise exception 'Only % of this e-Transfer is recorded as the deposit, not the % that was reported',
          app.fmt_money((select coalesce(sum(x.amount_cents), 0) from manual_payments x where x.payment_id = any (v_ids) and x.covers = 'deposit')), app.fmt_money(o.amount_cents) using errcode = '23505';
      end if;
      -- all of it is there: nothing more to record.$n$);
