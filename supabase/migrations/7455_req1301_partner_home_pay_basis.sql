-- 7455 (REQ-1301): three things the owner and partner portals got wrong because the read did not say them.
--  1. The partner portal says how the partner is paid. A partner whose rentals we buy one by one (payout_basis purchase,
--     REQ-997) has no commission, no monthly statement and no payout, but Home and Money showed all three. The home read now
--     carries the partner's own payout basis (nothing about our price or profit).
--  2. The home read says the owner is a shareholder, so Home does not ask one to sign anything by hand (REQ-1262).
--  3. app.owner_payout_blockers: a partner company or a fleet supplier pays no fees, so its Money page has no invoice option
--     to pick, yet its payout waited for that pick for ever. The step is left out for both; every other step stays.
-- The home body is the one of 6791 with those lines added. SCHEMA_MARKER 7455. No applied migration is edited.
create or replace function app.owner_payout_blockers(p_owner uuid) returns text[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when coalesce((select o.is_shareholder from owners o where o.id = p_owner), false)
              then array_remove(array[case when 'bank' = any (b) then 'bank' end], null)
              when exists (select 1 from owners o where o.id = p_owner and o.kind = 'partner') or coalesce(app.fleet_supplier(p_owner), false)
              then array_remove(b, 'invoice_choice')
              else b end
    from app.owner_payout_blockers_pre7356(p_owner) b
$$;
CREATE OR REPLACE FUNCTION app.owner_portal_home(p_by uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
declare
  v jsonb := app.owner_portal_home_pre6791(p_by);
  v_owner uuid;
begin
  if v is null or not (v ? 'payouts') then return v; end if;
  v_owner := app.portal_owner_id(p_by);
  if v ? 'owner' then
    v := jsonb_set(v, '{owner,is_shareholder}', to_jsonb(coalesce((select o.is_shareholder from owners o where o.id = v_owner), false)));
  end if;
  if v #>> '{partner,id}' is not null then
    v := jsonb_set(v, '{partner,payout_basis}', to_jsonb((select r.payout_basis from partners r where r.id = (v #>> '{partner,id}')::uuid)));
  end if;
  return v || jsonb_build_object(
    'payouts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'kind', p.kind, 'amount_cents', p.amount_cents, 'method', p.method,
                  'scheduled_for', p.scheduled_for, 'status', p.status,
                  'merged_into', (select to_char(n.statement_month, 'FMMonth') from owner_statements n where n.id = p.merged_into_statement_id))
                  order by p.scheduled_for desc), '[]'::jsonb)
                  from payouts p where p.owner_id = v_owner and p.payee_type = 'owner'
                   and not (p.status = 'cancelled' and exists (select 1 from payouts m where m.owner_statement_id = p.owner_statement_id and m.status = 'merged'))),
    'statements', (select coalesce(jsonb_agg(x || jsonb_build_object('merged_into',
                     (select to_char(n.statement_month, 'FMMonth') from owner_statements n where n.id = app.payout_carrier((x ->> 'id')::uuid)))
                     order by i), '[]'::jsonb)
                     from jsonb_array_elements(coalesce(v -> 'statements', '[]'::jsonb)) with ordinality as e(x, i)));
end $function$;
