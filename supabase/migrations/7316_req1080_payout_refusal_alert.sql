-- 7316 (REQ-1080, REQ-1061; REQ-1223 money sweep Dec 20): an approved payout that the send step refuses for a reason only a
-- person can fix (what it pays for changed, or it pays for nothing) was skipped every 5 minutes with no word to anyone. Live
-- on Dec 20: staff pay b2f1d230 ($365.90, approved Dec 12) never went because its pay line no longer adds up to the payout.
-- Now that refusal raises the Admins' urgent payout_problem To do and alert once (app.payout_alert dedupes per payout and
-- reason), naming the fix: cancel the payout on Owner money > Payouts and build the run again. Nothing else changes: the
-- refusal still stops the send, and the claim is unchanged (the 6690 patch stays inside the wrapped function).
-- SCHEMA_MARKER 7316.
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

alter function app.server_payout_claim(uuid) rename to server_payout_claim_pre7316;
create function app.server_payout_claim(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v jsonb := app.server_payout_claim_pre7316(p_id);
  v_reason text := coalesce(v ->> 'reason', '');
  r payouts;
begin
  if coalesce((v ->> 'ok')::boolean, false) then return v; end if;
  if v_reason like 'Not sent: %' or v_reason like 'The amount % is not what it pays for %' or v_reason like 'This payout has nothing it pays for%' then
    select * into r from payouts where id = p_id;
    -- once a day at most: an Admin who closes the To do without cancelling the payout is not paged every 5 minutes
    if r.id is not null and not exists (select 1 from tasks t where t.task_type = 'payout_problem' and t.related_id = r.id
                                          and t.status in ('done', 'cancelled') and t.updated_at > now() - interval '1 day') then
      perform app.payout_alert(r, format('Payout stuck: %s, %s', coalesce(app.payout_payee(r) ->> 'name', 'a payee'), app.fmt_money(r.amount_cents)),
        format('It was approved but cannot be sent: %s. Cancel it on Owner money > Payouts and build the run again, then approve the new one.',
               rtrim(split_part(split_part(v_reason, '. Cancel this payout', 1), ': pay it by hand', 1), '.')));
    end if;
  end if;
  return v;
end $$;
select pg_temp.copy_grants('app.server_payout_claim(uuid)'::regprocedure, 'app.server_payout_claim_pre7316(uuid)'::regprocedure);
revoke all on function app.server_payout_claim_pre7316(uuid) from public, anon, authenticated;
