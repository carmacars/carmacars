-- REQ-1517 (Dec 31 2026). The check-out email promised back the deposit the booking asks for. None was ever taken. The email now names what is
-- held on the booking and nothing else; the final statement shows the deposit only when one was taken.
create function app.deposit_to_give_back(p_booking uuid) returns bigint
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when exists (select 1 from deposits d where d.booking_id = p_booking and app.deposit_hold_expired(d)) then 0 else greatest(app.deposit_held_cents(p_booking), 0) end
$$;
revoke all on function app.deposit_to_give_back(uuid) from public, anon, authenticated;
grant execute on function app.deposit_to_give_back(uuid) to service_role;

do $$
declare
  f regprocedure; d text; v_n integer;
begin
  select array_length(array_agg(p.oid), 1), min(p.oid::regprocedure::text)::regprocedure into v_n, f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and position($t$return x || jsonb_build_object('return_saved', r ->> 'words',$t$ in p.prosrc) > 0;
  if v_n is distinct from 1 then raise exception '7923: % functions build the check-out email', v_n; end if;
  d := pg_get_functiondef(f);
  execute replace(d, $t$return x || jsonb_build_object('return_saved', r ->> 'words',$t$,
    $t$return x || jsonb_build_object('has_deposit_held', app.deposit_to_give_back(b.id) > 0, 'deposit_amount', app.fmt_money(app.deposit_to_give_back(b.id)), 'return_saved', r ->> 'words',$t$);

  select array_length(array_agg(p.oid), 1), min(p.oid::regprocedure::text)::regprocedure into v_n, f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and position($t$'deposit_applied', app.fmt_money(bs.deposit_applied_cents)$t$ in p.prosrc) > 0;
  if v_n is distinct from 1 then raise exception '7923: % functions build the final statement email', v_n; end if;
  d := pg_get_functiondef(f);
  execute replace(d, $t$'deposit_applied', app.fmt_money(bs.deposit_applied_cents)$t$,
    $t$'has_deposit_taken', dep.id is not null and dep.status not in ('pending', 'failed', 'carried_forward'), 'deposit_amount', app.fmt_money(coalesce(dep.amount_cents, 0)),
      'deposit_applied', app.fmt_money(bs.deposit_applied_cents)$t$);
end $$;
