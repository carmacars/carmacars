-- 7731 (REQ-1354; Abbas Dec 24 2026: "make sure that in the future, every single time it gets done automatically"): a report that
-- the renter sent the deposit could be marked confirmed while only rental money had been recorded: when the rental came in parts
-- that add up to the reported amount, or in one larger e-Transfer once the deposit was held on a card.
--   1. A report is closed by the money of the part it names: a deposit report by deposit money, a rental report by the rest.
--      More than was reported, with money still owed, may be another e-Transfer: the report stays open.
--   2. An e-Transfer of exactly the amount of an open deposit report is that deposit, not rental money. It may take the place
--      of a card hold that was released (7728).
-- app.etransfer_auto_record and app.etransfer_candidates are patched as they are on the database. SCHEMA_MARKER 7731.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7731: the text to change was not found once in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

-- ================================================================ 1. what closes a report
select pg_temp.patch_fn('app.etransfer_auto_record(uuid,uuid,text,bigint,bigint,text)'::regprocedure, $o$  v_known bigint;$o$, $n$  v_known bigint;
  v_more boolean;$n$);
select pg_temp.patch_fn('app.etransfer_auto_record(uuid,uuid,text,bigint,bigint,text)'::regprocedure,
$o$  if r.amount_cents > o.amount_cents and exists (select 1 from app.etransfer_candidates(r.id) k where k.booking_id = b.id and k.rent + k.dep > 0) then o := null; end if;$o$,
$n$  -- (7731) and so is one that names a part this e-Transfer did not pay
  v_more := exists (select 1 from app.etransfer_candidates(r.id) k where k.booking_id = b.id and k.rent + k.dep > 0);
  if (o.covers = 'deposit' and p_dep = 0) or (o.covers = 'rental' and v_rent = 0) or (r.amount_cents > o.amount_cents and v_more) then o := null; end if;$n$);
select pg_temp.patch_fn('app.etransfer_auto_record(uuid,uuid,text,bigint,bigint,text)'::regprocedure,
$o$    select coalesce(sum(e.amount_cents), 0) into v_known from etransfer_receipts e where e.report_id = o.id and e.status = 'recorded';
    if v_known >= o.amount_cents then$o$,
$n$    select coalesce(sum(m.amount_cents), 0) into v_known from etransfer_receipts e, unnest(e.recorded_payment_ids) p join manual_payments m on m.payment_id = p and m.voided_at is null
     where e.report_id = o.id and e.status = 'recorded' and (o.covers = 'both' or m.covers = 'tip' or (m.covers = 'deposit') = (o.covers = 'deposit'));
    if r.amount_cents = o.amount_cents or v_known = o.amount_cents or (v_known > o.amount_cents and not v_more) then$n$);

-- ================================================================ 2. the reported deposit
select pg_temp.patch_fn('app.etransfer_candidates(uuid)'::regprocedure,
$o$        (1, e.rent > 0 and e.amt = e.rent, 'rental', 0::bigint, true),$o$,
$n$        -- 7731: this very amount was reported as the deposit
        (0, e.amt <= e.dep and exists (select 1 from etransfer_reports q where q.booking_id = e.id and q.status = 'open' and q.covers = 'deposit' and q.amount_cents = e.amt), 'deposit', e.amt, true),
        (1, e.rent > 0 and e.amt = e.rent, 'rental', 0::bigint, true),$n$);
select pg_temp.patch_fn('app.etransfer_candidates(uuid)'::regprocedure,
$o$when d.id is null or d.status in ('pending', 'failed') then app.deposit_for_method$o$, $n$when d.id is null or d.status in ('pending', 'failed') or app.deposit_hold_replaced(d) then app.deposit_for_method$n$);
select pg_temp.patch_fn('app.etransfer_candidates(uuid)'::regprocedure,
$o$(d.id is null or d.status in ('pending', 'failed')) then coalesce$o$, $n$(d.id is null or d.status in ('pending', 'failed') or app.deposit_hold_replaced(d)) then coalesce$n$);
