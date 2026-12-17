-- 5674 (REQ-552, REQ-627). No applied migration is edited.
--   The sourcer model exists since 2361: referral_partners.sourced_by and sourced_by_bps, paid as staff_commissions of kind
--   partner_sourced on the partner's pre-tax base, no HST (commission_hst off by default). Three gaps kept a sourcer from
--   seeing anything on an insurer partner's rentals:
--   1. insurer rentals never carried the partner: app.insurer_rental_create set no bookings.referral_partner_id. A partner of
--      kind insurer_rentals now names the insurer whose rentals it refers (referral_partners.insurer_id, one partner per
--      insurer, set by an Admin on the partner's Edit). A new insurance replacement billed to that insurer is tied to the
--      active partner (p.referral_partner overrides: a partner id, or empty for none).
--   2. past rentals: Admin > Referral partners > a partner > "Attribute past rentals" ties every rental of that insurer with
--      no partner and no referrer to the partner (preview count first, then confirm; admin_do referral_partner_attribute_past).
--      The usual sync then makes the partner's earning and the sourcer's commission (earned when completed and paid in full).
--   3. the sourcer's own view: va_read my_sourced_partners lists, for the signed-in staff member only, each partner they
--      sourced and every rental it referred with their commission (My sales shows it).
--   Also: a sourcer commission already paid gets a clawback (negative, approved) when a refund lowers or ends the partner's
--   earning, as staff commissions do (2361 left a paid one unchanged).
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

-- ================================================================ 1. the insurer a partner refers
alter table referral_partners add column if not exists insurer_id uuid references insurers (id);
create unique index if not exists referral_partners_insurer_idx on referral_partners (insurer_id) where insurer_id is not null;
comment on column referral_partners.insurer_id is 'REQ-552 (5674): the insurer whose replacement rentals this partner refers. A new insurer rental billed to it is tied to the partner while the partner is active. One partner per insurer.';

alter function app.referral_partner_save(uuid, jsonb) rename to referral_partner_save_pre5674;
create function app.referral_partner_save(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb;
  v_ins uuid := nullif(p ->> 'insurer_id', '')::uuid;
  v_id uuid;
begin
  perform app.assert_admin(p_by);
  if v_ins is not null and not exists (select 1 from insurers i where i.id = v_ins) then raise exception 'Choose an insurer from the list' using errcode = '22023'; end if;
  if v_ins is not null and exists (select 1 from referral_partners x where x.insurer_id = v_ins and x.id is distinct from nullif(p ->> 'id', '')::uuid) then
    raise exception 'Another partner already refers this insurer''s rentals' using errcode = '23505';
  end if;
  v := app.referral_partner_save_pre5674(p_by, p - 'insurer_id');
  v_id := (v ->> 'id')::uuid;
  if p ? 'insurer_id' then
    update referral_partners set insurer_id = v_ins where id = v_id and insurer_id is distinct from v_ins;
    if found then
      insert into audit_log (actor_user_id, action, entity_table, entity_id, after) values (p_by, 'referral_partner_insurer', 'referral_partners', v_id::text, jsonb_build_object('insurer_id', v_ins));
    end if;
  end if;
  return app.referral_partner_row((select x from referral_partners x where x.id = v_id));
end $$;
select pg_temp.copy_grants('app.referral_partner_save(uuid, jsonb)'::regprocedure, 'app.referral_partner_save_pre5674(uuid, jsonb)'::regprocedure);

alter function app.referral_partner_row(referral_partners) rename to referral_partner_row_pre5674;
create function app.referral_partner_row(p referral_partners) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.referral_partner_row_pre5674(p) || jsonb_build_object('insurer_name', (select i.name from insurers i where i.id = p.insurer_id))
$$;
select pg_temp.copy_grants('app.referral_partner_row(referral_partners)'::regprocedure, 'app.referral_partner_row_pre5674(referral_partners)'::regprocedure);

-- the insurers an Admin may pick on the partner's Edit
alter function app.referral_partners_read(uuid, jsonb) rename to referral_partners_read_pre5674;
create function app.referral_partners_read(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.referral_partners_read_pre5674(p_by, p);
begin
  return jsonb_set(v, '{settings,insurers}', coalesce((select jsonb_agg(jsonb_build_array(i.id, i.name) order by i.name) from insurers i where i.is_active), '[]'::jsonb));
end $$;
select pg_temp.copy_grants('app.referral_partners_read(uuid, jsonb)'::regprocedure, 'app.referral_partners_read_pre5674(uuid, jsonb)'::regprocedure);

-- ================================================================ 2. new insurer rentals carry the partner
alter function app.insurer_rental_create(uuid, jsonb) rename to insurer_rental_create_pre5674;
create function app.insurer_rental_create(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb;
  b bookings;
  v_partner uuid;
begin
  if p ? 'referral_partner' and nullif(p ->> 'referral_partner', '') is not null
     and not exists (select 1 from referral_partners x where x.id = (p ->> 'referral_partner')::uuid and x.status = 'active') then
    raise exception 'Choose an active referral partner' using errcode = '22023';
  end if;
  v := app.insurer_rental_create_pre5674(p_by, p - 'referral_partner');
  select * into b from bookings where id = (v ->> 'booking_id')::uuid;
  v_partner := case when p ? 'referral_partner' then nullif(p ->> 'referral_partner', '')::uuid
                    else (select x.id from referral_partners x where x.insurer_id = b.insurer_id and x.status = 'active') end;
  if v_partner is not null and b.referrer_type is null and b.referral_partner_id is null then
    -- the bookings trigger (0164) makes the partner's earning and the sourcer's commission
    update bookings set referral_partner_id = v_partner where id = b.id;
  end if;
  return v || jsonb_build_object('referral_partner_id', (select referral_partner_id from bookings where id = b.id));
end $$;
select pg_temp.copy_grants('app.insurer_rental_create(uuid, jsonb)'::regprocedure, 'app.insurer_rental_create_pre5674(uuid, jsonb)'::regprocedure);

-- ================================================================ 3. past rentals
-- The rentals billed to the partner's insurer that carry no partner and no referrer and went ahead.
create function app.referral_partner_past_ids(p_partner uuid) returns uuid[]
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(array_agg(b.id order by b.pickup_at), '{}')
    from referral_partners pr join bookings b on b.insurer_id = pr.insurer_id
   where pr.id = p_partner and b.bill_to in ('insurer', 'split') and b.referral_partner_id is null and b.referrer_type is null
     and b.status not in ('requested', 'offered', 'cancelled', 'no_show', 'expired', 'declined')
$$;

-- p: {id, confirm}. Without confirm: what would be tied (count and booking numbers), nothing changes.
create function app.referral_partner_attribute_past(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  pr referral_partners;
  v_ids uuid[];
  v_id uuid;
  v_nums jsonb;
begin
  perform app.assert_admin(p_by);
  select * into pr from referral_partners where id = nullif(p ->> 'id', '')::uuid;
  if pr.id is null then raise exception 'Referral partner not found' using errcode = 'P0002'; end if;
  if pr.insurer_id is null then raise exception 'Set the insurer this partner refers first (Edit)' using errcode = '22023'; end if;
  if pr.status not in ('active', 'paused') then raise exception 'Choose an active referral partner' using errcode = '22023'; end if;
  v_ids := app.referral_partner_past_ids(pr.id);
  v_nums := coalesce((select jsonb_agg(b.booking_number order by b.pickup_at) from bookings b where b.id = any (v_ids)), '[]'::jsonb);
  if not coalesce((p ->> 'confirm')::boolean, false) then
    return jsonb_build_object('preview', true, 'count', coalesce(array_length(v_ids, 1), 0), 'bookings', v_nums);
  end if;
  foreach v_id in array v_ids loop
    update bookings set referral_partner_id = pr.id where id = v_id;   -- the bookings trigger (0164) syncs the earning
    perform app.log_booking_event(v_id, 'adjusted', null, (select status::text from bookings where id = v_id), null,
      format('Referral partner set to %s: a past rental of the insurer they refer', pr.business_name), p_by, 'staff');
  end loop;
  insert into audit_log (actor_user_id, action, entity_table, entity_id, after)
  values (p_by, 'referral_partner_attribute_past', 'referral_partners', pr.id::text, jsonb_build_object('bookings', v_nums));
  return jsonb_build_object('preview', false, 'count', coalesce(array_length(v_ids, 1), 0), 'bookings', v_nums);
end $$;

alter function app.referral_partner_detail(uuid, jsonb) rename to referral_partner_detail_pre5674;
create function app.referral_partner_detail(p_by uuid, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare v jsonb := app.referral_partner_detail_pre5674(p_by, p);
begin
  return v || jsonb_build_object('past_count', coalesce(array_length(app.referral_partner_past_ids((p ->> 'id')::uuid), 1), 0));
end $$;
select pg_temp.copy_grants('app.referral_partner_detail(uuid, jsonb)'::regprocedure, 'app.referral_partner_detail_pre5674(uuid, jsonb)'::regprocedure);

-- ================================================================ 4. a paid sourcer commission follows a later refund
alter function app.referral_sourced_sync(uuid) rename to referral_sourced_sync_pre5674;
create function app.referral_sourced_sync(p_booking uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  c staff_commissions;
  e referral_partner_earnings;
  v_due bigint;
  v_net bigint;
begin
  perform app.referral_sourced_sync_pre5674(p_booking);
  for c in select * from staff_commissions x where x.booking_id = p_booking and x.kind = 'partner_sourced' and x.status = 'paid' loop
    select * into e from referral_partner_earnings x where x.booking_id = p_booking and x.partner_id = c.referral_partner_id and x.kind = 'earning' order by x.created_at desc limit 1;
    v_due := case when e.id is null or e.status in ('void', 'reversed') or e.reversed_at is not null then 0
                  else round(greatest(e.base_cents, 0) * c.rate_bps / 10000.0)::bigint end;
    select c.amount_cents + coalesce(sum(x.amount_cents), 0) into v_net from staff_commissions x where x.clawback_of = c.id and x.status not in ('void', 'reversed');
    if v_due < v_net then
      insert into staff_commissions (booking_id, staff_id, kind, clawback_of, referral_partner_id, scheme, month, base_cents, rate_bps, amount_cents, status, reason, earned_at)
      values (c.booking_id, c.staff_id, 'clawback', c.id, c.referral_partner_id, c.scheme, date_trunc('month', app.today())::date, greatest(coalesce(e.base_cents, 0), 0), c.rate_bps, v_due - v_net, 'approved',
              'Refunded after it was paid: taken off the next payment', now());
    end if;
  end loop;
end $$;
revoke all on function app.referral_sourced_sync(uuid) from public, anon, authenticated;
grant execute on function app.referral_sourced_sync(uuid) to service_role;

-- ================================================================ 5. the sourcer's own view
-- Only the partners the signed-in staff member sourced, and every rental each referred, with their own commission on it.
create function app.my_sourced_partners(p_by uuid, p jsonb default '{}'::jsonb) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('partners', coalesce(jsonb_agg(jsonb_build_object('id', pr.id, 'business_name', pr.business_name, 'kind', pr.kind, 'status', pr.status,
      'rate_bps', pr.sourced_by_bps, 'insurer_name', (select i.name from insurers i where i.id = pr.insurer_id),
      'earned_cents', (select coalesce(sum(c.amount_cents), 0) from staff_commissions c where c.staff_id = p_by and c.referral_partner_id = pr.id
                         and ((c.kind = 'partner_sourced' and c.status in ('pending_approval', 'approved', 'paid')) or c.kind = 'clawback')),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('booking_number', b.booking_number, 'first_name', split_part(coalesce(r.legal_name, ''), ' ', 1),
                 'month', to_char(app.local_date(coalesce(b.checked_in_at, b.pickup_at)), 'FMMon YYYY'), 'booking_status', b.status,
                 'base_cents', coalesce(c.base_cents, e.base_cents, 0), 'rate_bps', coalesce(c.rate_bps, pr.sourced_by_bps),
                 'amount_cents', coalesce(c.amount_cents, 0) + coalesce((select sum(x.amount_cents) from staff_commissions x where x.clawback_of = c.id and x.status not in ('void', 'reversed')), 0),
                 'status', coalesce(c.status, 'none'), 'reason', c.reason) order by coalesce(b.checked_in_at, b.pickup_at) desc), '[]'::jsonb)
                 from bookings b
                 left join renters r on r.id = b.renter_id
                 left join lateral (select y.* from referral_partner_earnings y where y.booking_id = b.id and y.partner_id = pr.id and y.kind = 'earning' order by y.created_at desc limit 1) e on true
                 left join lateral (select x.* from staff_commissions x where x.booking_id = b.id and x.staff_id = p_by and x.kind = 'partner_sourced'
                                     order by (x.status <> 'void') desc, x.created_at desc limit 1) c on true
                where b.referral_partner_id = pr.id)) order by pr.business_name), '[]'::jsonb))
    from referral_partners pr where pr.sourced_by = p_by
$$;
revoke all on function app.my_sourced_partners(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.my_sourced_partners(uuid, jsonb) to service_role;

-- ================================================================ 6. the door
alter function app.door(uuid, text, text, text, jsonb) rename to door_pre5674;
create function app.door(p_user uuid, p_aal text, p_call text, p_name text, p jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_call in ('va_read', 'field_read', 'ops_read', 'admin_read') and p_name = 'my_sourced_partners' then
    perform app.door_begin(p_user, p_aal);
    if not app.is_staff(p_user) then raise exception 'Staff only' using errcode = '42501'; end if;
    return app.my_sourced_partners(p_user, '{}'::jsonb);
  elsif p_call = 'admin_do' and p_name = 'referral_partner_attribute_past' then
    perform app.door_begin(p_user, p_aal);
    return app.referral_partner_attribute_past(p_user, coalesce(p, '{}'::jsonb));
  end if;
  return app.door_pre5674(p_user, p_aal, p_call, p_name, p);
end $$;
select pg_temp.copy_grants('app.door(uuid, text, text, text, jsonb)'::regprocedure, 'app.door_pre5674(uuid, text, text, text, jsonb)'::regprocedure);

-- ================================================================ privileges
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'app' and p.proname = any (array['referral_partner_save_pre5674', 'referral_partner_row_pre5674', 'referral_partners_read_pre5674',
       'insurer_rental_create_pre5674', 'referral_partner_past_ids', 'referral_partner_attribute_past', 'referral_partner_detail_pre5674', 'referral_sourced_sync_pre5674', 'door_pre5674'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
