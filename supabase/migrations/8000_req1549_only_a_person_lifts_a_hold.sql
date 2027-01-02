-- 8000 (REQ-1549, Jan 1 2027): an Admin's connector key could lift a hold (7991). 7991 looks at app.via, which says that a key or the
-- site's assistant acts for somebody. Only the oldest layer of app.api_call set it, and only on a confirm: every tool answered by a layer
-- above it (the insurer tools are) ran without it. The outermost app.api_call sets it now, for every tool, preview and confirm. The audit
-- log takes its request_id from it, so those changes say there too which key made them.
set local check_function_bodies = off;
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8000: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_call(text,text,jsonb,text)'::regprocedure,
  $o$  if p_tool <> 'find_promo_code' then return app.api_call_pre7712(p_hash, p_tool, p_args, p_client); end if;$o$,
  $n$  if p_tool <> 'find_promo_code' then
    perform set_config('app.via', coalesce((select app.api_via(x) from api_keys x where x.key_hash = p_hash), 'via a key'), true);   -- 8000
    v_result := app.api_call_pre7712(p_hash, p_tool, p_args, p_client);
    perform set_config('app.via', '', true);
    return v_result;
  end if;$n$);
