-- REQ-732 (Abbas, Dec 4): every AI feature of the site runs on the server's own model only (Ollama carmacars-llm, whisper.cpp
-- carmacars-stt). No Workers AI, Gemini or Claude, no time limits that stop a slow answer: slow is fine, it must work.
--   1. app.ai_allow, the gate every AI feature asks (chat, assistant, phone line, readers, photo marks, call transcripts,
--      interviews, auto-replies, search copy), no longer counts Workers AI neurons: it always allows, and names the server's
--      model as the provider. The site queues the calls itself (people first, one at a time) and waits as long as it takes.
--   2. app.ai_route: every feature's order is the server's model only; saved orders (Settings > Usage) are ignored.
--   3. The usage gate of the staff assistant reads app.ai_allow, so it follows.
-- No applied migration is edited: ai_allow is wrapped, ai_route is replaced.

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.ai_allow(text, numeric, timestamptz) rename to ai_allow_pre5910;
create function app.ai_allow(p_purpose text, p_est numeric default 0, p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
begin
  -- the figures (tiers, room, used) stay in the answer for Settings > Usage; nothing is refused for them
  return app.ai_allow_pre5910(p_purpose, p_est, p_now)
    || jsonb_build_object('ok', true, 'provider', 'local', 'message', null, 'workers_ai_message', null);
end $$;
select pg_temp.copy_grants('app.ai_allow(text, numeric, timestamptz)'::regprocedure, 'app.ai_allow_pre5910(text, numeric, timestamptz)'::regprocedure);
revoke all on function app.ai_allow_pre5910(text, numeric, timestamptz) from public, anon, authenticated;
grant execute on function app.ai_allow_pre5910(text, numeric, timestamptz) to service_role;

create or replace function app.ai_route(p_purpose text) returns text
language sql stable security definer set search_path = public, app as $$ select 'local_only'::text $$;

update app.ai_routes set route = 'local_only', updated_at = now() where route <> 'local_only';

comment on function app.ai_allow(text, numeric, timestamptz) is 'REQ-732 (5910): always allows; the server''s own model is the only AI and the site queues the calls.';
