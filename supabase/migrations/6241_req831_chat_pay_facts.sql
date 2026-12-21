-- REQ-831: the live chat said "the deposit is a hold on your credit card" with no word of e-Transfer. Its payment facts were
-- written in code; they now come from the live settings, so they cannot drift (cards on or off, the e-Transfer multiple, the
-- release days). The website reads this with the chat facts (web/src/server/chat.ts).
create or replace function public.server_chat_pay_facts() returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object(
    'card_on', coalesce((app.card_payments_state() ->> 'on')::boolean, true),
    'offline_multiplier', case when coalesce((app.settings()).offline_deposit_double, true) then coalesce((app.settings()).offline_deposit_multiplier, 2) end,
    'release_days', coalesce((app.settings()).deposit_release_business_days, 7))
$$;
revoke all on function public.server_chat_pay_facts() from public, anon, authenticated;
grant execute on function public.server_chat_pay_facts() to service_role;
