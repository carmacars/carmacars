-- 7446 (REQ-1283, REQ-1114; Abbas Dec 22: "make sure that owners and employees have all of their statements."): My pay closed the
-- moment a person who left was paid, so the button in their last pay email opened No access. It now stays open for a year after
-- the last payment, for their statements only: pay details can be changed only while something is owed.
create function app.staff_payee_statements_open(p_user uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from field_pay_lines l join field_pay_runs r on r.id = l.run_id
                  where l.staff_id = p_user and l.status = 'paid' and l.gross_cents > 0 and r.status <> 'void' and l.paid_on > (app.today() - interval '1 year')::date)
$$;
revoke all on function app.staff_payee_statements_open(uuid) from public, anon, authenticated;
grant execute on function app.staff_payee_statements_open(uuid) to service_role;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '7446: the text to change was not found in %', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.staff_payee_only(uuid)'::regprocedure, 'and app.staff_payee_owed(p_user)',
  'and (app.staff_payee_owed(p_user) or app.staff_payee_statements_open(p_user))');

-- the door layer that holds the two calls (later migrations wrap it under other names)
do $$
declare f regprocedure; d text; n integer := 0;
  o constant text := 'perform app.staff_payout_submit(p_user, coalesce(p, ''{}''::jsonb) - ''_va'');' || E'\n    return app.staff_payee_summary(p_user);';
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'app'::regnamespace and p.proname like 'door%' and position(o in p.prosrc) > 0 loop
    d := pg_get_functiondef(f);
    execute replace(d, o, 'if not app.staff_payee_owed(p_user) then raise exception ''Nothing is owed to you here'' using errcode = ''42501''; end if;' || E'\n    ' || o);
    n := n + 1;
  end loop;
  if n <> 1 then raise exception '7446: expected one door layer with payee_pay_details_save, found %', n; end if;
end $$;
