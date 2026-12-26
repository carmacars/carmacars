-- 7866 (REQ-1468, Dec 26 2026): an e-Transfer a little above what is owed.
-- Found: a renter asked for one amount sent the next whole dollar. etransfer_candidates knew the exact amounts and the parts of
-- them; anything above fell to its last row (covers null), so a proven e-Transfer with the renter's own name waited for a person.
--   1. Up to $1 over what is owed is what is owed. The extra goes with the deposit (given back with it); with no deposit it stays on
--      the rental as paid ahead. An exact fit always wins over a near one, and a near one never helps weak evidence (a text, the time).
--   2. $1 to $20 over, or an amount the booking's texts name while less is owed (paid before the extra day is added), is a
--      candidate the code never records by itself: 7867 asks the AI, then an agent.
--   3. A report of the asked amount takes the amount the bank shows, so no cents stay unrecorded when a person confirms it.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7866: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- candidates: one more column, over: what was sent above what is owed (0 when it is exact or a part of it)
do $do$
declare
  d text := pg_get_functiondef('app.etransfer_candidates(uuid)'::regprocedure);
  x record;
begin
  for x in select * from (values
    ('refused boolean, why text)', 'refused boolean, why text, over bigint)'),
    ('select e.*, c.covers, c.dep_part, c.fits from e', 'select e.*, c.covers, c.dep_part, c.fits, c.over from e'),
    ($a$        -- part of what is owed: the rental first, the rest to the deposit
        (7, $a$, $b$        -- 7866: up to $1 above one of them. The extra goes with the deposit, else it stays on the rental
        (60, e.rent > 0 and e.dep > 0 and e.amt - e.rent - e.dep between 1 and 100, 'both', e.amt - e.rent, true, e.amt - e.rent - e.dep),
        (61, e.rent > 0 and e.dep > 0 and e.dep1 > 0 and e.amt - e.rent - e.dep1 between 1 and 100, 'both', e.amt - e.rent, true, e.amt - e.rent - e.dep1),
        (62, e.rent > 0 and e.amt - e.rent between 1 and 100, 'rental', 0::bigint, true, e.amt - e.rent),
        (63, e.dep > 0 and e.amt - e.dep between 1 and 100, 'deposit', e.amt, true, e.amt - e.dep),
        (64, e.dep > 0 and e.dep1 > 0 and e.amt - e.dep1 between 1 and 100, 'deposit', e.amt, true, e.amt - e.dep1),
        -- part of what is owed: the rental first, the rest to the deposit
        (70, $b$),
    ('(8, e.rent > 0 and e.amt > e.rent', '(71, e.rent > 0 and e.amt > e.rent'),
    ('(9, e.rent = 0 and e.amt < e.dep, ''deposit'', e.amt, false),', $b$(72, e.rent = 0 and e.amt < e.dep, 'deposit', e.amt, false, 0),
        -- 7866: further above: never recorded by the code alone
        (80, e.rent + e.dep > 0 and e.amt - e.rent - e.dep between 101 and 2000 or (e.quoted and e.status in ('confirmed', 'on_rent') and e.amt > e.rent + e.dep),
         case when e.dep > 0 and (e.rent > 0 or e.amt - e.rent - e.dep > 2000) then 'both' when e.dep > 0 then 'deposit' else 'rental' end,
         -- a small extra goes with the deposit; an extra day paid ahead goes on the rental
         case when e.dep > 0 and e.amt - e.rent - e.dep <= 2000 then e.amt - e.rent else e.dep end, false, e.amt - e.rent - e.dep),$b$),
    ('(10, true, null, 0::bigint, false)) v (n, hit, covers, dep_part, fits)', '(90, true, null, 0::bigint, false, 0)) v (n, hit, covers, dep_part, fits, over)'),
    ($a$least(e.amt, e.dep), true),$a$, $b$least(e.amt, e.dep), true, 0::bigint),$b$),
    ($a$(1, e.rent > 0 and e.amt = e.rent, 'rental', 0::bigint, true),$a$, $b$(1, e.rent > 0 and e.amt = e.rent, 'rental', 0::bigint, true, 0),$b$),
    ($a$'deposit', e.amt, true),
        (3,$a$, $b$'deposit', e.amt, true, 0),
        (3,$b$),
    ($a$e.amt = e.rent + e.dep, 'both', e.dep, true),$a$, $b$e.amt = e.rent + e.dep, 'both', e.dep, true, 0),$b$),
    ($a$'both', e.dep1, true),$a$, $b$'both', e.dep1, true, 0),$b$),
    ($a$e.amt = e.rent + e.tip, 'rental', 0::bigint, true),$a$, $b$e.amt = e.rent + e.tip, 'rental', 0::bigint, true, 0),$b$),
    ($a$e.amt = e.rent + e.dep + e.tip, 'both', e.dep, true),$a$, $b$e.amt = e.rent + e.dep + e.tip, 'both', e.dep, true, 0),$b$),
    ($a$e.amt < e.rent, 'rental', 0::bigint, false),$a$, $b$e.amt < e.rent, 'rental', 0::bigint, false, 0),$b$),
    ($a$'both', e.amt - e.rent, false),$a$, $b$'both', e.amt - e.rent, false, 0),$b$),
    ($a$case when s.fits then 'the amount is what is owed' end$a$, $b$case when s.over > 0 then 'the amount is ' || app.fmt_money(s.over) || ' over what is owed' when s.fits then 'the amount is what is owed' end$b$),
    ($a$the renter texted about it around when it was sent' end)
$a$, $b$the renter texted about it around when it was sent' end), s.over
$b$)) v (o, n) loop
    if (length(d) - length(replace(d, x.o, ''))) / length(x.o) <> 1 then raise exception '7866: "%" is not once in etransfer_candidates', x.o; end if;
    d := replace(d, x.o, x.n);
  end loop;
  drop function app.etransfer_candidates(uuid);
  execute d;
end $do$;
revoke all on function app.etransfer_candidates(uuid) from public, anon, authenticated;
grant execute on function app.etransfer_candidates(uuid) to service_role;

-- the same money, typed by hand a little off: hand e-Transfers of about that day with no bank email of their own, one of them, a day's
-- total or all of them within $20 of it. Paid ahead (p_ahead): any of them. A person looks; it is never recorded a second time
create function app.etransfer_typed(p_receipt uuid, p_booking uuid, p_ahead boolean default false) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  with r as (select e.*, (coalesce(e.sent_at, e.created_at) at time zone 'America/Toronto')::date dy from etransfer_receipts e where e.id = p_receipt),
  h as (
    select m.payment_id, m.amount_cents, m.received_on from manual_payments m, r
     where m.booking_id = p_booking and m.method = 'e_transfer' and m.voided_at is null and m.received_on between r.dy - 2 and r.dy + 3
       and not exists (select 1 from etransfer_receipts x where x.id <> r.id and (m.payment_id = any (x.recorded_payment_ids) or app.etransfer_ref(x.bank_reference) = app.etransfer_ref(m.reference)))),
  s as (select amount_cents c from h union all select sum(amount_cents)::bigint from h group by received_on union all select sum(amount_cents)::bigint from h having count(*) > 0)
  select s.c from s, r where p_ahead or abs(s.c - r.amount_cents) <= 2000 order by abs(s.c - r.amount_cents) limit 1
$$;
-- the sender is someone else we know. With the booking's number in the message: an owner, a partner, or a renter whose own booking waits for money
create function app.etransfer_someone_else(p_receipt uuid, p_booking uuid, p_by_number boolean) returns text
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when p_by_number then coalesce(app.etransfer_sender_known(e.sender_name),
      (select 'the renter''s of ' || k.booking_number from app.etransfer_candidates(e.id) k where k.booking_id <> p_booking and k.live and k.name_full and not k.refused and k.covers is not null and k.fits limit 1))
    else app.etransfer_sender_known(e.sender_name, p_booking) end
    from etransfer_receipts e where e.id = p_receipt
$$;
revoke all on function app.etransfer_typed(uuid, uuid, boolean), app.etransfer_someone_else(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function app.etransfer_typed(uuid, uuid, boolean), app.etransfer_someone_else(uuid, uuid, boolean) to service_role;

-- pair: an exact fit wins over a near one; a near one counts only with the name or the number; further over is never certain
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', $a$where (k ->> 'fits')::boolean and (k ->> 'live')::boolean;$a$,
  $b$where (k ->> 'fits')::boolean and (k ->> 'over')::bigint = 0 and (k ->> 'live')::boolean;$b$);
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', $a$select x.*, case when x.by_number then 1 when x.name_full then 2 else 3 end tier from jsonb_to_recordset(v_c) as x (booking_id uuid, $a$,
  $b$select x.*, case when x.by_number then 1 when x.name_full then 2 else 3 end tier from jsonb_to_recordset(v_c) as x (over bigint, booking_id uuid, $b$);
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', $a$or (x.quoted and (x.timing or x.name_part or (x.fits and v_fit = 1) or r.amount_cents % 100 <> 0))$a$,
  $b$or (x.quoted and x.over = 0 and (x.timing or x.name_part or (x.fits and v_fit = 1) or r.amount_cents % 100 <> 0))$b$);
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', $a$or (x.timing and x.fits and v_fit = 1))),$a$, $b$or (x.timing and x.fits and x.over = 0 and v_fit = 1))),$b$);
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', $a$f as (select * from t where t.fits or not exists (select 1 from t t2 where t2.fits))$a$,
  $b$f as (select * from t where case when exists (select 1 from t t2 where t2.fits and t2.over = 0) then t.fits and t.over = 0
                                   when exists (select 1 from t t2 where t2.fits) then t.fits
                                   when exists (select 1 from t t2 where t2.over <= 100) then t.over <= 100 else true end)$b$);
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', 'if c.n = 1 then', 'if c.n = 1 and c.over <= 100 and app.etransfer_typed(r.id, c.booking_id) is null then');
select pg_temp.patch_fn('app.etransfer_pair(uuid, boolean)', 'if not c.by_number and not c.name_full then v_known := app.etransfer_sender_known(r.sender_name, c.booking_id); end if;',
  'if not c.name_full then v_known := app.etransfer_someone_else(r.id, c.booking_id, c.by_number); end if;');

-- a report joined by the bank's email of up to $1 more takes that amount; its extra goes with the deposit
select pg_temp.patch_fn('app.etransfer_receipt_attach(uuid, uuid, uuid, text, text)', $a$update etransfer_reports set receipt_id = coalesce(receipt_id, r.id),$a$,
  $b$update etransfer_reports set receipt_id = coalesce(receipt_id, r.id),
           amount_cents = case when r.source = 'bank_email' and r.verified and coalesce(receipt_id, r.id) = r.id and r.amount_cents - amount_cents between 1 and 100 then r.amount_cents else amount_cents end,$b$);
select pg_temp.patch_fn('app.etransfer_plan(uuid, bigint)', 'v_dep := coalesce(p_deposit, least(v_owed, v_amount));',
  'v_dep := coalesce(p_deposit, case when v_owed > 0 and v_open > 0 and v_amount - v_owed - v_open between 1 and 100 then v_amount - v_open else least(v_owed, v_amount) end);');
