-- REQ-1059 (Dec 12, "It should be at 0"): a function that adds fields to the answer of an older one reads that answer once.
-- Many reads are built in layers: select x || ... from (select app.older(...) as x) q. Postgres folds that subquery into the
-- select, so app.older ran once for every place x is written, and the layers multiply: one view of a renter's booking page
-- (public.my_booking) ran the inner read 60 times. With the database busy on Dec 25 it took 2 to 6 seconds, and one renter got an
-- error. "offset 0" keeps the subquery apart, so each layer runs once. The answers do not change (every inner read is stable).
-- supabase/tests/99_req288_no_blip_rollback.sql fails when a new layer is written without it.

create or replace function app.folded_layers() returns table (fn regprocedure, inner_fn text, uses integer, piece text)
language sql stable set search_path = public, app, pg_temp as $$
  -- every "(select app.older(...) as x) q" in a function written in SQL: m[1] the inner function, m[2] x, m[3] q
  select f.fn, f.m[2], f.uses, f.m[1]
    from (select p.oid::regprocedure as fn, m.m,
                 (select count(*)::integer from regexp_matches(replace(p.prosrc, m.m[1], ''), '(?:\y' || m.m[4] || '\.|(?<![.\w]))' || m.m[3] || '\y', 'g')) as uses
            from pg_proc p join pg_language l on l.oid = p.prolang
           cross join lateral regexp_matches(p.prosrc,
             '(\(\s*select\s+((?:app|public)\.[a-z_0-9]+)\((?:[^();]|\([^();]*\))*\)\s+(?:as\s+)?([a-z_]+)\s*\)\s+(?:as\s+)?([a-z_]+)\y)', 'gi') as m(m)
           where l.lanname = 'sql' and p.pronamespace in ('app'::regnamespace, 'public'::regnamespace)) f
   where f.uses >= 2
     and exists (select 1 from pg_proc i where i.proname = split_part(f.m[2], '.', 2) and i.pronamespace::regnamespace::text = split_part(f.m[2], '.', 1)
                   and i.provolatile = 's' and not i.proretset)
$$;
revoke all on function app.folded_layers() from public;
grant execute on function app.folded_layers() to service_role;

do $$
declare r record; v_def text; v_new text;
begin
  for r in select fn, piece from app.folded_layers() loop
    v_def := pg_get_functiondef(r.fn);
    v_new := replace(v_def, r.piece, regexp_replace(r.piece, '\s*\)(\s+(?:as\s+)?[a-z_]+)$', ' offset 0)\1', 'i'));
    if v_new = v_def then raise exception '7746: nothing to change in %', r.fn; end if;
    execute v_new;
  end loop;
  if exists (select 1 from app.folded_layers()) then raise exception '7746: a layer is still folded'; end if;
end $$;
