-- 6493 (REQ-983, Dec 12): a team chat with no posts yet is in its members' Messages list, so the first post can be written.
-- Live check at 375 px after train 4s found a new customer service member's list empty: app.msg_list_rows joined each
-- conversation to its last item with a cross join, which dropped a group with no posts. Now a left join; such a row has no
-- last message or time and sorts last. Patched in place from the live definition.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text[], p_new text[]) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  for n in 1 .. array_length(p_old, 1) loop
    if position(p_old[n] in d) = 0 then raise exception '6493: the text to change was not found in %: %', p_sig, left(p_old[n], 120); end if;
    d := replace(d, p_old[n], p_new[n]);
  end loop;
  execute d;
end $$;

select pg_temp.patch_fn('app.msg_list_rows(uuid, text)'::regprocedure,
  array['      cross join lateral (
        select z.body, z.at, z.dir, z.by,', '          from app.msg_items(y.k, 1) z
      ) i
'],
  array['      left join lateral (
        select z.body, z.at, z.dir, z.by,', '          from app.msg_items(y.k, 1) z
      ) i on true
']);
