-- 7363 (REQ-1241, REQ-1235): two asks of the owner's Dec 16 02:06 UTC message, held until the usage reset.
--   REQ-1241: "add in a button on the insurance replacement portal to match the invoice numbers, like to reflect the invoice
--   numbers that you type into the booking itself." The booking keeps the invoice number as typed (bookings.insurer_invoice_number);
--   app.insurer_invoice_number_sync sets the insurer invoice's number to it (or saves a number typed on the button first), refuses a
--   number another invoice has, and logs the change on the rental.
--   REQ-1235: "inbound emails and calls from insurance need to open up insurance replacement rentals that are with that company so we
--   can sort those out." The calls open them in the pop-up (7362); the Unmatched list shows each email and each unmatched call from an
--   insurer or adjuster with that company's active rentals, a link to each and a one-tap Tie to it.
-- No applied migration is edited: functions are wrapped, and the door gains a branch in place (no new wrapper: stack frames).
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

-- ================================================================ REQ-1241
alter table bookings add column if not exists insurer_invoice_number text check (insurer_invoice_number is null or char_length(insurer_invoice_number) between 1 and 40);
comment on column bookings.insurer_invoice_number is 'REQ-1241 (7363): the invoice number as typed on the booking. The Match invoice numbers button sets the insurer invoice''s number to it.';

create function app.insurer_invoice_number_sync(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  b bookings;
  ii insurer_invoices;
  v_typed text;
  v_other text;
begin
  perform app.insurer_invoices_assert(p_by);
  b := app.insurer_booking(coalesce(p ->> 'booking', p ->> 'booking_number'));
  if p ? 'invoice_number' then
    v_typed := nullif(btrim(coalesce(p ->> 'invoice_number', '')), '');
    if v_typed is not null and char_length(v_typed) > 40 then raise exception 'The invoice number: at most 40 characters' using errcode = '22023'; end if;
    update bookings set insurer_invoice_number = v_typed where id = b.id and insurer_invoice_number is distinct from v_typed;
  else
    v_typed := b.insurer_invoice_number;
  end if;
  if v_typed is null then raise exception 'Type the invoice number as it is on the booking' using errcode = '22023'; end if;
  ii := app.insurer_live_invoice(b.id);
  if ii.id is null then raise exception 'This rental has no invoice yet: open the invoice first' using errcode = '22023'; end if;
  if ii.invoice_number = v_typed then return jsonb_build_object('ok', true, 'changed', false, 'invoice_number', ii.invoice_number); end if;
  select bk.booking_number into v_other from insurer_invoices x join bookings bk on bk.id = x.booking_id where x.invoice_number = v_typed and x.id <> ii.id limit 1;
  if v_other is not null then raise exception 'Invoice number % is already on the invoice of %', v_typed, v_other using errcode = '23505'; end if;
  update insurer_invoices set invoice_number = v_typed, updated_at = now() where id = ii.id;
  perform app.insurer_log(p_by, b.id, 'Invoice number changed from ' || ii.invoice_number || ' to ' || v_typed || ' to match the booking');
  return jsonb_build_object('ok', true, 'changed', true, 'from', ii.invoice_number, 'invoice_number', v_typed);
end $$;

-- the rental's read carries the number as typed on the booking
alter function app.insurer_rental_json(uuid, jsonb) rename to insurer_rental_json_pre7363;
create function app.insurer_rental_json(p_user uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.insurer_rental_json_pre7363(p_user, p);
begin
  return x || jsonb_build_object('booking_invoice_number', (select b.insurer_invoice_number from bookings b where b.id = (x #>> '{booking,id}')::uuid));
end $$;
select pg_temp.copy_grants('app.insurer_rental_json(uuid, jsonb)'::regprocedure, 'app.insurer_rental_json_pre7363(uuid, jsonb)'::regprocedure);
revoke all on function app.insurer_rental_json_pre7363(uuid, jsonb) from public, anon, authenticated;

-- the door gains a branch in place
create function pg_temp.door_add(p_branch text) returns void
language plpgsql as $f$
declare d text := pg_get_functiondef('app.door(uuid, text, text, text, jsonb)'::regprocedure);
begin
  if position(E'AS $function$\nbegin\n' in d) = 0 then raise exception 'app.door does not start with begin: add the branch by hand'; end if;
  execute replace(d, E'AS $function$\nbegin\n', E'AS $function$\nbegin\n' || p_branch);
end $f$;
select pg_temp.door_add($b$  if p_call in ('admin_do', 'va_do', 'ops_do') and p_name = 'insurer_invoice_number_sync' then
    if coalesce(p, '{}'::jsonb) ? '_va' then perform set_config('app.va_active', coalesce(p ->> '_va', ''), true); end if;
    perform app.door_begin(p_user, p_aal);
    return app.insurer_invoice_number_sync(p_user, coalesce(p, '{}'::jsonb) - '_va');
  end if;
$b$);

-- ================================================================ REQ-1235
-- the Unmatched list: an email or a conversation from an insurer's address or phone comes with that company's active rentals
alter function app.comms_unmatched(uuid, jsonb) rename to comms_unmatched_pre7363;
create function app.comms_unmatched(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  x jsonb := app.comms_unmatched_pre7363(p_by, p);
begin
  if not (x ? 'threads') or not app.insurer_rentals_may(p_by) then return x; end if;
  return x || jsonb_build_object(
    'threads', coalesce((select jsonb_agg(case when t.insurer_id is not null then e || jsonb_build_object('insurer', app.insurer_unmatched_card(p_by, t.insurer_id, t.adjuster_id)) else e end order by o)
                           from jsonb_array_elements(x -> 'threads') with ordinality a(e, o) left join phone_threads t on t.id = (e ->> 'id')::uuid), '[]'::jsonb),
    'emails', coalesce((select jsonb_agg(case when m.insurer_id is not null then e || jsonb_build_object('insurer', app.insurer_unmatched_card(p_by, m.insurer_id, m.adjuster_id)) else e end order by o)
                           from jsonb_array_elements(x -> 'emails') with ordinality a(e, o) left join inbound_emails m on m.id = (e ->> 'id')::uuid), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.comms_unmatched(uuid, jsonb)'::regprocedure, 'app.comms_unmatched_pre7363(uuid, jsonb)'::regprocedure);
revoke all on function app.comms_unmatched_pre7363(uuid, jsonb) from public, anon, authenticated;

create function app.insurer_unmatched_card(p_by uuid, p_insurer uuid, p_adjuster uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('id', i.id, 'name', i.name, 'adjuster', (select coalesce(a.name, a.email) from insurer_adjusters a where a.id = p_adjuster),
    'rentals', coalesce((select jsonb_agg(jsonb_build_object('booking_number', c ->> 'booking_number', 'claim_number', c ->> 'claim_number', 'renter', c ->> 'renter', 'car', c ->> 'car',
                 'stage', c ->> 'stage', 'mine', (c ->> 'mine')::boolean))
               from jsonb_array_elements(app.insurer_active_claims(p_by, i.id, p_adjuster, 12)) c), '[]'::jsonb))
    from insurers i where i.id = p_insurer
$$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('insurer_invoice_number_sync', 'insurer_unmatched_card')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
