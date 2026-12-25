-- 7604 (REQ-990): the page of one staff member (/admin/staff/<id>, new in this release) is a page an alert may open, as 7534
-- asks of every Admin and staff page (web/src/features/alerts/types.test.ts). No applied migration is edited. SCHEMA_MARKER 7604.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7604: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.alert_routes()'::regprocedure, $o$'^/admin$',$o$, $n$'^/admin$', '^/admin/staff/[^/]+$',$n$);
