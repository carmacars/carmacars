-- 5256 (R50 hotfix 2, REQ-163, REQ-153; docs/changes/2026-11-28-tips-without-card.md): the review of 5250 and 5255.
-- A. Finance confirms an e-Transfer that carries a tip part whose pledge staff already cancelled (Record a tip): the tip
--    part is still recorded as a tip, so no money goes unrecorded. When staff already recorded that same e-Transfer tip
--    (same amount, by e-Transfer, after the report), it is not recorded again; the history says so.
-- B. The renter's report: when what it covers cannot be read, no tip part is set (it was counted as 0 before).
-- C. Staff Record a tip: refused when the booking already has the same tip, by the same method, recorded from the
--    renter's e-Transfer, unless staff tick "A second tip" (p.second).
-- D. pg_temp last on the search_path of app.owner_reward_sync, app.owner_reward_state and app.owner_rewards_admin.
-- No applied migration is edited: the 5255 wrappers app.etransfer_report_renter and app.etransfer_decide are replaced
-- (same signature, same inner call); app.record_tip is wrapped (_pre5256).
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

-- ================================================================ B. no tip part when what the report covers is unknown
create or replace function app.etransfer_report_renter(p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_b uuid;
  v_state jsonb;
  v_due bigint;
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  v_covers text := nullif(btrim(coalesce(p ->> 'covers', '')), '');
  t tips;
  v jsonb;
begin
  select x.id into v_b from bookings x join renters rr on rr.id = x.renter_id
   where (x.id::text = coalesce(p ->> 'booking', '') or x.booking_number = upper(btrim(coalesce(p ->> 'booking', '')))) and rr.user_id = p_user;
  if v_b is not null then v_state := app.renter_etransfer_state_pre5255(v_b, p_user); end if;
  v := app.etransfer_report_renter_pre5255(p_user, p);
  t := app.tip_pledged(v_b);
  if t.id is null or t.method <> 'e_transfer' or v_state is null or v_amount is null then return v; end if;
  v_due := case v_covers when 'rental' then (v_state ->> 'rental_cents')::bigint when 'deposit' then (v_state ->> 'deposit_cents')::bigint
                         when 'both' then (v_state ->> 'rental_cents')::bigint + (v_state ->> 'deposit_cents')::bigint end;
  if v_due is null then return v; end if;
  if v_amount - v_due > 0 then
    update etransfer_reports set tip_cents = least(t.amount_cents, v_amount - v_due) where id = (v ->> 'id')::uuid;
    v := v || jsonb_build_object('tip_cents', least(t.amount_cents, v_amount - v_due));
  end if;
  return v;
end $$;

-- ================================================================ A. the tip part is always recorded
create or replace function app.etransfer_decide(p_by uuid, p jsonb, p_aal text) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.etransfer_decide_pre5255(p_by, p, p_aal);
  r etransfer_reports;
  b bookings;
  t tips;
  v_same uuid;
  v_pay uuid;
begin
  select * into r from etransfer_reports where id = nullif(v ->> 'id', '')::uuid;
  if r.id is null or r.status <> 'confirmed' or coalesce(r.tip_cents, 0) <= 0 then return v; end if;
  t := app.tip_pledged(r.booking_id);
  if t.id is null then
    -- the pledge is gone (staff recorded a tip, or the renter's choice was replaced): staff already recorded this same
    -- e-Transfer tip, or the tip part is recorded now as a tip of its own
    select x.id into v_same from tips x
     where x.booking_id = r.booking_id and x.status = 'paid' and x.method = 'e_transfer' and x.amount_cents = r.tip_cents and x.source = 'staff'
       and x.created_at >= r.reported_at and not exists (select 1 from etransfer_reports e where x.payment_id = any (e.payment_ids))
     order by x.created_at limit 1;
    select * into b from bookings where id = r.booking_id;
    if v_same is not null then
      perform app.log_booking_event(b.id, 'adjusted', b.status::text, b.status::text, b.current_offer_version,
        format('The tip part of e-Transfer %s (%s) was already recorded by staff: not recorded again', r.report_number, app.fmt_money(r.tip_cents)), p_by, 'staff',
        jsonb_build_object('etransfer_report_id', r.id, 'tip_id', v_same));
      return v || jsonb_build_object('tip_cents', r.tip_cents, 'tip_id', v_same, 'tip_already_recorded', true);
    end if;
    insert into tips (booking_id, amount_cents, method, source, note)
    values (r.booking_id, r.tip_cents, 'e_transfer', 'staff', left(format('The tip part of e-Transfer %s', r.report_number), 500)) returning * into t;
  end if;
  v_pay := app.tip_pledge_settle(t.id, p_by, 'e_transfer', r.tip_cents, left(coalesce(r.reference, r.report_number), 90) || ' (tip)', nullif(p ->> 'received_on', '')::date);
  if v_pay is not null then
    update etransfer_reports set payment_ids = payment_ids || v_pay where id = r.id;
    v := v || jsonb_build_object('tip_cents', r.tip_cents, 'tip_payment_id', v_pay);
  end if;
  return v;
end $$;

-- ================================================================ C. the same tip is not recorded twice by staff
alter function app.record_tip(uuid, jsonb) rename to record_tip_pre5256;
create function app.record_tip(p_by uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_b uuid;
  v_method text := coalesce(nullif(p ->> 'method', ''), 'cash');
  v_amount bigint := nullif(p ->> 'amount_cents', '')::bigint;
  x tips;
begin
  if not coalesce((p ->> 'second')::boolean, false) then
    select b.id into v_b from bookings b where b.id::text = coalesce(p ->> 'booking', '') or b.booking_number = upper(btrim(coalesce(p ->> 'booking', '')));
    select t.* into x from tips t
     where t.booking_id = v_b and t.status = 'paid' and t.method = v_method and t.amount_cents = v_amount
       and exists (select 1 from etransfer_reports e where t.payment_id = any (e.payment_ids))
     order by t.paid_at desc limit 1;
    if x.id is not null then
      raise exception 'This booking already has a tip of % recorded from the renter''s e-Transfer (%). Record it again only if the renter tipped a second time: tick A second tip',
        app.fmt_money(x.amount_cents), app.fmt_day(app.local_date(x.paid_at)) using errcode = '23505';
    end if;
  end if;
  return app.record_tip_pre5256(p_by, p - 'second');
end $$;
select pg_temp.copy_grants('app.record_tip(uuid, jsonb)'::regprocedure, 'app.record_tip_pre5256(uuid, jsonb)'::regprocedure);
revoke all on function app.record_tip_pre5256(uuid, jsonb) from public, anon, authenticated;
grant execute on function app.record_tip_pre5256(uuid, jsonb) to service_role;

-- ================================================================ D. pg_temp last on the search_path
alter function app.owner_reward_sync(uuid, timestamptz) set search_path = public, app, pg_temp;
alter function app.owner_reward_state(uuid) set search_path = public, app, pg_temp;
alter function app.owner_rewards_admin(uuid, jsonb) set search_path = public, app, pg_temp;
