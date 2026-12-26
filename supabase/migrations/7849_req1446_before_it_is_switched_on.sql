-- REQ-1446: three points from the release review, fixed before the checklist is switched on (7846 is live).

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception 'patch of % does not match once', p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

-- 1. A deposit refund the deposits job has not managed in three days (card processing off) is cancelled before a person
-- is sent after it, and the deposit is held again. The job marks the step before it calls the processor: a step being
-- asked, or asked with no answer, is never cancelled. A hold release is never cancelled: no money was taken, so nobody
-- is asked to send any.
alter table public.payments add column server_asked_at timestamptz;
select pg_temp.patch_fn('public.server_money_action(uuid)', ' STABLE SECURITY DEFINER', ' SECURITY DEFINER');
select pg_temp.patch_fn('public.server_money_action(uuid)', 'select * into p from payments where id = p_payment;',
  $n$update payments set server_asked_at = now() where id = p_payment and status = 'pending' and server_action in ('release_hold', 'refund_deposit');
  select * into p from payments where id = p_payment;$n$);

alter function public.server_money_auto_plan() rename to server_money_auto_plan_pre7849;
create function public.server_money_auto_plan() returns jsonb
language plpgsql volatile security definer set search_path = public, app, pg_temp as $$
declare c record; v_back bigint; v_dep uuid;
begin
  for c in select s.id, s.booking_id from money_auto_sends s
            where s.kind = 'deposit' and s.rail = 'card_refund' and s.status = 'claimed' and s.created_at < now() - interval '3 days' loop
    with gone as (
      update payments set status = 'cancelled' where booking_id = c.booking_id and server_action = 'refund_deposit' and status = 'pending'
         and server_attempts < 5 and (server_asked_at is null or server_attempted_at >= server_asked_at)
         and coalesce(server_asked_at, server_attempted_at, created_at) < now() - interval '10 minutes'
      returning amount_cents)
    select sum(amount_cents) into v_back from gone;
    if v_back is not null then
      update deposits set released_cents = greatest(released_cents - v_back, 0), status = 'captured',
             released_at = case when released_cents > v_back then released_at end
       where booking_id = c.booking_id returning id into v_dep;
      -- the statement said it was returned at the settlement: it was not
      update booking_statements set deposit_returned_cents = greatest(deposit_returned_cents - v_back, 0)
       where id = (select id from booking_statements where booking_id = c.booking_id and deposit_returned_cents > 0 limit 1);
      insert into deposit_events (deposit_id, kind, amount_cents, note) values (v_dep, 'failed', v_back, 'The refund was not sent in three days: cancelled, still held');
      perform public.server_money_auto_result(c.id, jsonb_build_object('status', 'failed',
        'error', 'the deposit refund was not done in three days and is cancelled on the site, so the deposit shows as held again. A refund may still be at Airwallex: give it back by hand only if Airwallex shows none on that card payment'));
    end if;
  end loop;
  return public.server_money_auto_plan_pre7849();
end $$;
revoke all on function public.server_money_auto_plan(), public.server_money_auto_plan_pre7849() from public, anon, authenticated;
grant execute on function public.server_money_auto_plan(), public.server_money_auto_plan_pre7849() to service_role;

select pg_temp.patch_fn('public.server_money_auto_plan_pre7849()', $o$      'Failed: sent three days ago with no answer. Check Airwallex before sending it another way.');$o$,
  $n$      case when c.rail = 'card_hold' then 'Failed: the hold release has not gone through in three days. Nothing was taken from the card, so send no money: the hold is released once card processing works, or lapses at the bank.'
           when c.rail = 'card_refund' and exists (select 1 from payments p where p.booking_id = c.booking_id and p.server_action = 'refund_deposit' and p.status = 'pending')
             then 'Failed: the deposit refund was asked and has no final answer in three days. Do not send it by hand: the step is still open on the site and can run again.'
           else 'Failed: sent three days ago with no answer. Check Airwallex before sending it another way.' end);$n$);
-- a hold release that was refused to the end: no money was taken, so nobody is told to give any back
select pg_temp.patch_fn('public.server_money_auto_result(uuid, jsonb)', $o$'. Check Airwallex before sending it another way.');$o$,
  $n$case when s.rail = 'card_hold' then '. Nothing was taken from the card: send no money. Release the hold in Airwallex, or it lapses at the bank.' else '. Check Airwallex before sending it another way.' end);$n$);
select pg_temp.patch_fn('public.server_money_action_finish(uuid, jsonb)', $o$'Do it in Stripe or give it back another way, then record it on the booking (Money).',$o$,
  $n$case when x.server_action = 'release_hold' then 'Nothing was taken from the card: send no money. Release the hold in Airwallex, or it lapses at the bank.'
                                                         else 'Do it in Stripe or give it back another way, then record it on the booking (Money).' end,$n$);

-- 2. The over-limit To do: written once per payout, closed when the payout goes, and one log row (a payout not approved
-- in a call is still a candidate and is judged there).
select pg_temp.patch_fn('public.server_money_auto_plan_pre7849()', $o$p.status = 'approved' and p.awx_request_id is null and p.amount_cents$o$,
  $n$p.status = 'approved' and p.call_approved_at is not null and p.awx_request_id is null and p.amount_cents$n$);
select pg_temp.patch_fn('app.money_auto_todo(jsonb, text)', $o$  if found then return; end if;$o$, $n$  if found then return; end if;
  -- a person closed a payout's To do: it is not raised a second time
  if p_eval ->> 'kind' = 'payout' and exists (select 1 from tasks where dedupe_key = v_key and coalesce(completion_note, '') <> 'No longer held by the checklist') then
    return;
  end if;$n$);
create function app.money_auto_payout_gone() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update tasks set status = 'done', completed_at = now(), completion_note = 'The payout went or was cancelled'
   where dedupe_key = 'money_auto_held:payout:' || new.id and status in ('open', 'in_progress', 'waiting');
  return new;
end $$;
create trigger money_auto_payout_gone after update of status on public.payouts
  for each row when (new.status in ('sent', 'paid', 'cancelled', 'merged') and old.status is distinct from new.status) execute function app.money_auto_payout_gone();
revoke all on function app.money_auto_payout_gone() from public, anon, authenticated;
grant execute on function app.money_auto_payout_gone() to service_role;

-- 3. An owner's own entry marks an account verified with nobody named (REQ-1061). The Admin's owner page asks for a
-- person's confirmation until there is one; no payout goes by itself before that (7846, bank_verified).
create function public.server_money_auto_unconfirmed(p_by uuid, p_owner uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.assert_admin(p_by);
  return (select jsonb_build_object('id', a.id, 'last4', a.account_last4, 'holder', a.account_holder) from owner_payout_accounts a
           where a.owner_id = p_owner and a.is_current and a.method = 'bank_transfer' and a.verified_at is not null and a.verified_by is null limit 1);
end $$;
revoke all on function public.server_money_auto_unconfirmed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.server_money_auto_unconfirmed(uuid, uuid) to service_role;

-- 4. An Admin confirms the account that is on the page, and only while it is still the owner's latest one.
select pg_temp.patch_fn('app.verify_payout_account(uuid, uuid, text)', $o$  update owner_payout_accounts set is_current = false$o$,
  $n$  if not a.is_current and (a.verified_at is not null or exists (select 1 from owner_payout_accounts x where x.owner_id = a.owner_id and x.created_at > a.created_at)) then
    raise exception 'The owner has saved another account since. Reload the page.' using errcode = '22023';
  end if;
  update owner_payout_accounts set is_current = false$n$);
