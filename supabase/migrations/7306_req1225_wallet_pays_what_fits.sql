-- 7306 (REQ-1225, Abbas Dec 19: "Staff still haven't been paid."): the wallet guard of 6731 (REQ-1125) sent nothing at all when
-- the approved payouts together were more than the CAD wallet held, so a $366 staff payout waited behind $13,000 of owner
-- payouts. Now the guard picks the approved CAD payouts that fit in the wallet, staff first, then the oldest approved, and the
-- job sends those. What does not fit stays approved for the next run (every 5 minutes) and the Admins keep the one urgent
-- To do and alert, now naming what went and what waits. A payout in another currency is not judged by the CAD wallet (as
-- before it never fails the CAD check by itself). Money still leaves only for payouts an Admin approved.
-- SCHEMA_MARKER 7306.
create or replace function app.server_payout_wallet_check(p_ids uuid[], p_available_cents bigint) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  p record;
  v_left bigint := greatest(coalesce(p_available_cents, 0), 0);
  v_send uuid[] := '{}';
  v_need bigint := 0;
  v_n int := 0;
  v_wait_n int := 0;
  v_wait bigint := 0;
  v_sent bigint := 0;
  v_title text;
  v_body text;
begin
  for p in select x.id, x.amount_cents, upper(coalesce(x.currency, 'CAD')) as cur from payouts x
            where x.id = any (coalesce(p_ids, '{}'::uuid[])) and x.status = 'approved'
            order by (x.staff_user_id is not null) desc, x.approved_at nulls last, x.scheduled_for, x.created_at, x.id loop
    v_n := v_n + 1;
    if p.cur <> 'CAD' then v_send := v_send || p.id; continue; end if;
    v_need := v_need + p.amount_cents;
    if p.amount_cents <= v_left then
      v_send := v_send || p.id; v_left := v_left - p.amount_cents; v_sent := v_sent + p.amount_cents;
    else
      v_wait_n := v_wait_n + 1; v_wait := v_wait + p.amount_cents;
    end if;
  end loop;
  if v_wait_n = 0 then
    return jsonb_build_object('short', false, 'send', to_jsonb(v_send), 'need_cents', v_need, 'available_cents', p_available_cents, 'count', v_n);
  end if;
  v_title := format('Airwallex wallet is short: %s approved payout(s) of %s wait', v_wait_n, app.fmt_money(v_wait));
  v_body := format('The CAD wallet has %s available. %s went out now (staff first, then the oldest). %s approved payout(s) of %s wait. Add CAD to the Airwallex wallet: they go out by themselves on the next run (every 5 minutes).',
    app.fmt_money(p_available_cents), case when v_sent > 0 then app.fmt_money(v_sent) else 'Nothing' end, v_wait_n, app.fmt_money(v_wait));
  perform app.staff_alert('payout_problem', 'payout', md5('wallet_short')::uuid, md5(current_date::text || v_wait::text), v_title, v_body,
    jsonb_build_object('path_admin', '/admin/owner-money?tab=payouts'));
  perform app.raise_task(p_type => 'payout_problem', p_title => v_title, p_detail => v_body, p_priority => 'urgent',
    p_dedupe => 'wallet_short:' || current_date::text || ':' || v_wait::text, p_queue => 'admin');
  return jsonb_build_object('short', true, 'send', to_jsonb(v_send), 'need_cents', v_need, 'available_cents', p_available_cents, 'count', v_n,
    'waiting', v_wait_n, 'waiting_cents', v_wait);
end $$;
