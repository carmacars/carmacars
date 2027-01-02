-- 8000 (REQ-1549, Jan 1 2027): an Admin's connector key could lift a hold (7991). 7991 looked at app.via, and the insurer tools never
-- set it: only the other connector tools do. app.insurer_tool_run is the one way in for every insurer tool, its preview and its confirm,
-- so the refusal stands there. A person still lifts it on the rental's page.
set local check_function_bodies = off;
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8000: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.insurer_tool_run(uuid,text,jsonb)'::regprocedure, '  return case p_tool', $n$  if p_tool = 'insurer_rental_update' and a ? 'hold' and btrim(coalesce(a ->> 'hold', '')) = '' then   -- 8000
    raise exception 'A person lifts a hold, on the rental''s page' using errcode = '42501';
  end if;
  return case p_tool$n$);
