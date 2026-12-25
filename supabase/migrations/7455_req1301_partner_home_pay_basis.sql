-- 7455 (REQ-1301): four things the owner and partner portals got wrong because the read did not say them.
--  1. The partner portal says how the partner is paid. A partner whose rentals we buy one by one (payout_basis purchase,
--     REQ-997) has no commission, no monthly statement and no payout, but Home and Money showed all three. The home read now
--     carries the partner's own payout basis (nothing about our price or profit).
--  2. The home read says the owner is a shareholder, so Home does not ask one to sign anything by hand (REQ-1262).
--  3. app.owner_payout_blockers: a partner company or a fleet supplier pays no fees, so its Money page has no invoice option
--     to pick, yet its payout waited for that pick for ever. The step is left out for both; every other step stays.
--  4. app.owner_portal_bookings: an owner who asked to book its own car saw "Requested" once, then nothing until we confirmed
--     it. The owner's own request is now in its list; a renter's request stays hidden, as before.
-- The home body is the one of 6791 with those lines added; the bookings body is the live one with one condition. SCHEMA_MARKER 7455. No applied migration is edited.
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
CREATE OR REPLACE FUNCTION app.owner_portal_bookings(p_by uuid, p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(booking_id uuid, booking_number text, booking_type booking_type, status booking_status, vehicle_id uuid, vehicle_name text, pickup_at timestamp with time zone, return_at timestamp with time zone, rental_charge_cents bigint, renter_name text, renter_mobile text, owner_view text, owner_expenses jsonb, booking_share_bps integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'app', 'pg_temp'
AS $function$
  select b.id, case when x.v = 'unavailable' then null else b.booking_number end, b.booking_type, b.status, b.vehicle_id, app.vehicle_name(b.vehicle_id),
         b.pickup_at, b.return_at,
         case when x.v = 'full' then b.rental_charge_cents - b.discount_cents - b.staff_discount_cents - b.promo_discount_cents end,
         case when x.v <> 'unavailable' and (b.management_mode = 'self_managed' or b.booking_type = 'owner') then r.legal_name end,
         case when x.v <> 'unavailable' and (b.management_mode = 'self_managed' or b.booking_type = 'owner') then r.mobile end,
         x.v,
         case when x.v = 'full' then (select coalesce(jsonb_agg(jsonb_build_object('category', e.category, 'amount_cents', e.amount_cents, 'reason', e.reason,
                                        'receipt', e.receipt_ref is not null) order by e.created_at, e.id), '[]'::jsonb)
                                        from booking_owner_expenses e where e.booking_id = b.id and e.voided_at is null
                                         and (e.charge_to_owner or not app.booking_flat(b.id))) else '[]'::jsonb end,
         case when x.v = 'full' and not app.booking_flat(b.id) then (select o.company_share_bps from booking_owner_shares o where o.booking_id = b.id) end
    from bookings b join vehicles v on v.id = b.vehicle_id join renters r on r.id = b.renter_id
    cross join lateral (select app.booking_owner_view(b) as v) x
   where v.owner_id = app.portal_owner_id(p_by)
     and (b.status::text not in ('requested', 'offered', 'tentative', 'expired', 'declined') or (b.booking_type = 'owner' and b.status = 'requested'))
     and (p_from is null or b.return_at > p_from) and (p_to is null or b.pickup_at < p_to)
   order by b.pickup_at
$function$;

--  5. (REQ-1307) A manager could ask a commission for a member who can earn none (Customer service, Fleet, Finance): a percent
--     was accepted and then failed at the approval, a one-off was even approved. The ask is now refused at once, and the list to
--     choose from shows only the members who can earn.
--  6. (REQ-1307) app.meta_publishing_read failed on one draft whose "posted" is no object, and the page with it.
create or replace function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7455: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.commission_request_make(uuid,jsonb)'::regprocedure,
  $o$  if v_kind not in ('percent', 'one_off') then$o$,
  $n$  if app.credit_blocked(v_member) or not app.user_is_sales_staff(v_member) then
    raise exception 'That person earns no commission: only Sales staff do' using errcode = '23514';
  end if;
  if v_kind not in ('percent', 'one_off') then$n$);
select pg_temp.patch_fn('app.commission_requests_read(uuid,jsonb)'::regprocedure,
  $o$from staff_profiles sp where sp.manager_id = p_by)$o$,
  $n$from staff_profiles sp where sp.manager_id = p_by and app.user_is_sales_staff(sp.user_id) and not app.credit_blocked(sp.user_id))$n$);
select pg_temp.patch_fn('app.meta_publishing_read(uuid,jsonb)'::regprocedure,
  $o$jsonb_each(x.posted) e where$o$,
  $n$jsonb_each(case when jsonb_typeof(x.posted) = 'object' then x.posted else '{}'::jsonb end) e where$n$);
