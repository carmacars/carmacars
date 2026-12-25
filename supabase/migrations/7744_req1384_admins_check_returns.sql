-- 7744: REQ-1384, the return check of a deposit stays with Admins (Abbas, Dec 25: "Keep it with Admins"). Nobody active has the
-- Fleet function, so the daily notice of returned cars to check reached no one who signs the Fleet side. While that is so, each
-- Admin gets the one in-app notice a day instead; with a Fleet person it goes to Fleet, as before. No email. SCHEMA_MARKER 7744.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7744: % is not the version this patch was written for', p_sig; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.deposit_review_chase(timestamptz)'::regprocedure, 'for u in select us.id from users us join user_roles ur', 'for u in select us.id, ''/staff'' as portal from users us join user_roles ur');
select pg_temp.patch_fn('app.deposit_review_chase(timestamptz)'::regprocedure, $o$(v_very > 0 and sp.functions && array['finance'])) group by us.id$o$,
  $n$(v_very > 0 and sp.functions && array['finance'])) group by us.id
              union all
              select us.id, '/admin' from users us where us.status = 'active' and exists (select 1 from user_roles ur where ur.user_id = us.id and ur.role = 'admin')
                 and not exists (select 1 from staff_profiles sp join users f on f.id = sp.user_id and f.status = 'active' join user_roles fr on fr.user_id = f.id and fr.role = 'va'
                                  where sp.is_active and sp.functions && array['fleet'])$n$);
select pg_temp.patch_fn('app.deposit_review_chase(timestamptz)'::regprocedure, $o$v_set.notify_base_url || '/staff/deposit-reviews'$o$, $n$v_set.notify_base_url || u.portal || '/deposit-reviews'$n$);
