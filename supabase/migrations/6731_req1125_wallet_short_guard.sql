-- 6731 (REQ-1125, Abbas Dec 13: "that's going to be annoying in the future"): the payouts job reads the Airwallex wallet
-- (GET /api/v1/balances/current) before it sends. When the CAD wallet is short of the payouts about to go, nothing is sent:
-- the Admins get one urgent To do and alert (once a day for the same shortfall) and the payouts stay approved, so the next
-- 5-minute run sends them as soon as the wallet is topped up. This function only decides and raises; the web job reads the wallet.
-- SCHEMA_MARKER 6731.
create function app.server_payout_wallet_check(p_ids uuid[], p_available_cents bigint) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_need bigint;
  v_n int;
  v_title text;
  v_body text;
begin
  select coalesce(sum(amount_cents), 0), count(*) into v_need, v_n from payouts where id = any (coalesce(p_ids, '{}'::uuid[])) and status = 'approved';
  if v_n = 0 or v_need <= coalesce(p_available_cents, 0) then
    return jsonb_build_object('short', false, 'need_cents', v_need, 'available_cents', p_available_cents, 'count', v_n);
  end if;
  v_title := format('Airwallex wallet is short by %s for %s approved payout(s)', app.fmt_money(v_need - p_available_cents), v_n);
  v_body := format('The approved payouts total %s and the CAD wallet has %s available. Nothing was sent. Add CAD to the Airwallex wallet: the payouts go out by themselves on the next run (every 5 minutes).',
    app.fmt_money(v_need), app.fmt_money(p_available_cents));
  perform app.staff_alert('payout_problem', 'payout', md5('wallet_short')::uuid, md5(current_date::text || v_need::text), v_title, v_body,
    jsonb_build_object('path_admin', '/admin/owner-money?tab=payouts'));
  perform app.raise_task(p_type => 'payout_problem', p_title => v_title, p_detail => v_body, p_priority => 'urgent',
    p_dedupe => 'wallet_short:' || current_date::text || ':' || v_need::text, p_queue => 'admin');
  return jsonb_build_object('short', true, 'need_cents', v_need, 'available_cents', p_available_cents, 'count', v_n);
end $$;

create function public.server_payout_wallet_check(p_ids uuid[], p_available_cents bigint) returns jsonb
language sql volatile security invoker set search_path = public, app, pg_temp as $$ select app.server_payout_wallet_check(p_ids, p_available_cents) $$;
revoke all on function app.server_payout_wallet_check(uuid[], bigint) from public, anon, authenticated;
revoke all on function public.server_payout_wallet_check(uuid[], bigint) from public, anon, authenticated;
grant execute on function app.server_payout_wallet_check(uuid[], bigint) to service_role;
grant execute on function public.server_payout_wallet_check(uuid[], bigint) to service_role;
