-- REQ-235: a booking covered by the renter's credit card takes its deposit on that card only (app.card_pays_only, and
-- app.record_offline_deposit refuses the rest). The check-in still offered field staff "Paid in cash" and "Paid by
-- e-Transfer" there, and every press was refused. The check-in facts now offer neither and say why.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.field_resolve_facts(uuid,uuid)'::regprocedure,
  $o$'deposit_methods', to_jsonb(coalesce((app.settings()).field_offline_deposit_methods, '{}'::text[])),$o$,
  $n$'deposit_card_only', app.card_pays_only(b.id),
    'deposit_methods', to_jsonb(case when app.card_pays_only(b.id) then '{}'::text[] else coalesce((app.settings()).field_offline_deposit_methods, '{}'::text[]) end),$n$);
