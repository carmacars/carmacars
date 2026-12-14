-- 7182 (REQ-780): the owner's earnings pass in Apple Wallet refreshes after each statement change. The pass now carries
-- the web service (serial 'owner-<user id>', web/src/app/api/wallet/owner/[token]/route.ts); a phone that adds it
-- registers like the stamp card, and a new or changed statement marks the pass changed, so the hourly wallet job pushes
-- the phone and it fetches the pass again (web/src/app/api/wallet/apple/v1/passes/[type]/[serial]/route.ts).

create or replace function public.server_wallet_register(p_device text, p_type text, p_serial text, p_push text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_serial !~ '^(loyalty|owner)-[0-9a-f-]{36}$' then raise exception 'Unknown pass' using errcode = '22023'; end if;
  insert into wallet_pass_state (serial, user_id) values (p_serial, substring(p_serial from '([0-9a-f-]{36})$')::uuid) on conflict (serial) do nothing;
  insert into wallet_registrations (device_id, pass_type, serial, push_token) values (p_device, p_type, p_serial, p_push)
    on conflict (device_id, pass_type, serial) do update set push_token = excluded.push_token;
end $$;
revoke all on function public.server_wallet_register(text, text, text, text) from public, anon, authenticated;
grant execute on function public.server_wallet_register(text, text, text, text) to service_role;

-- a statement made, changed or paid: the owner's pass changed (only a pass a phone registered has a row)
create or replace function app.wallet_touch_owner_pass() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update wallet_pass_state s set updated_at = now()
    from owners o where o.id = new.owner_id and o.user_id is not null and s.serial = 'owner-' || o.user_id;
  return null;
end $$;
revoke all on function app.wallet_touch_owner_pass() from public, anon, authenticated;
grant execute on function app.wallet_touch_owner_pass() to service_role;
drop trigger if exists owner_statements_wallet_touch on owner_statements;
create trigger owner_statements_wallet_touch after insert or update on owner_statements for each row execute function app.wallet_touch_owner_pass();
