-- REQ-542: a page that another script changed before it woke (a browser extension, an app's own browser) is drawn again by React and
-- reported as error #418. The site's watch now tells such a report from our own (web/src/lib/client-error/noise.ts, putByOthers) and
-- starts it with these words. It is kept as foreign: no crash, no To do. A page where anything else differs stays a crash.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8049: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.client_error_kind(text, text)'::regprocedure, $o$    when m ~* '(^script error\.?$|$o$,
  $n$    when m ~ '^Another script changed the page before it woke: .*#4(18|23|25)\M' then 'foreign'
    when m ~* '(^script error\.?$|$n$);
