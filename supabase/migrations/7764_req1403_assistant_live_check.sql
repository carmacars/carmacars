-- 7764: what the live check of the staff assistant found (REQ-1403, Dec 25 2026: 17 of 20 questions right)
--   1. "is CC-... signed?" had no answer once the car was back: the agreement and the ID check are read for those bookings too.
--   2. An example car of the site, which nobody can book, and a test owner's car were offered as free: the assistant learns which
--      cars those are and leaves them out.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7764: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

do $do$
declare f regprocedure := (select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = 'assistant_look');
begin
  perform pg_temp.patch_fn(f, $a$'signed', case when b.status in ('pending_payment', 'confirmed', 'on_rent')$a$, $b$'signed', case when b.status in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'closed')$b$);
  perform pg_temp.patch_fn(f, $a$'id_verified', case when b.status in ('pending_payment', 'confirmed', 'on_rent')$a$, $b$'id_verified', case when b.status in ('pending_payment', 'confirmed', 'on_rent', 'returned', 'closed')$b$);
  perform pg_temp.patch_fn(f, $a$return jsonb_build_object('rows', coalesce((select jsonb_object_agg(vh.id, lower(vh.colour))$a$,
    $b$return jsonb_build_object('not_ours', coalesce((select jsonb_agg(vh.id) from vehicles vh left join owners ow on ow.id = vh.owner_id
        where (vh.is_sample and not vh.sample_bookable) or coalesce(ow.is_test, false)), '[]'::jsonb),
      'rows', coalesce((select jsonb_object_agg(vh.id, lower(vh.colour))$b$);
  perform pg_temp.patch_fn(f, $a$where vh.status not in ('exited', 'declined') and vh.retired_at is null and q <> ''$a$,
    $b$where vh.status not in ('exited', 'declined') and vh.retired_at is null and q <> '' and not (vh.is_sample and not vh.sample_bookable)
               and not exists (select 1 from owners ow where ow.id = vh.owner_id and ow.is_test)$b$);
end $do$;
