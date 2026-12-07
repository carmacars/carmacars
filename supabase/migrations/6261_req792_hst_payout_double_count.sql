-- REQ-792 finding (Dec 7 2026): payouts.hst_cents is "part of amount_cents that is HST" (0007), and an owner statement's payout
-- (payout_cents) already includes the HST on payout (v_total adds v_hst). Four places printed amount_cents + hst_cents, so an
-- owner with an HST number saw the payout and its HST twice: the "payout sent" email and text, the Admin call slide "Owners"
-- (5150), and the company statement (held for owners, paid out by kind). The transfer itself was always amount_cents (6060).
-- Staff and partner payouts have hst_cents 0, so amount_cents is right for every kind.

-- A function is often wrapped later (renamed to ..._preNNNN and called by a new one), so the text is looked for in every
-- function of the app schema that holds it, and changed there; none holding it is an error.
create function pg_temp.patch_all(p_old text, p_new text) returns integer
language plpgsql as $$
declare r record; v_n integer := 0;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.prokind = 'f' and p.prosrc like '%' || p_old || '%' loop
    execute replace(pg_get_functiondef(r.sig), p_old, p_new);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception '6261: the text to change was not found in any function: %', left(p_old, 160); end if;
  return v_n;
end $$;

select pg_temp.patch_all($o$app.fmt_money(po.amount_cents + po.hst_cents)$o$, $n$app.fmt_money(po.amount_cents)$n$);
select pg_temp.patch_all($o$(select sum(p.amount_cents + p.hst_cents) from payouts p where p.payee_type = 'owner'$o$, $n$(select sum(p.amount_cents) from payouts p where p.payee_type = 'owner'$n$);
select pg_temp.patch_all($o$app.fmt_money(p.amount_cents + p.hst_cents) || coalesce(', due '$o$, $n$app.fmt_money(p.amount_cents) || coalesce(', due '$n$);
select pg_temp.patch_all($o$coalesce(sum(p.amount_cents + p.hst_cents), 0) from payouts p$o$, $n$coalesce(sum(p.amount_cents), 0) from payouts p$n$);
select pg_temp.patch_all($o$sum(p.amount_cents + p.hst_cents) amt from payouts p where p.status = 'paid'$o$, $n$sum(p.amount_cents) amt from payouts p where p.status = 'paid'$n$);
