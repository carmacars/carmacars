-- 7618 (REQ-990): an alert may open the staff member's page, /admin/staff/<id>. SCHEMA_MARKER 7618.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7618: the text to change was not found in %: %', p_sig, left(p_old, 120); end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.alert_routes()'::regprocedure, $o$'^/admin$',$o$, $n$'^/admin$', '^/admin/staff/[^/]+$',$n$);
