-- 7290 (REQ-1216, BR-493): a section a person already passed is no longer required of them.
-- BR-493 (Dec 15): "The academy just pops up on the screen even tho I finished it already." A stuck-page assignment (5171) was
-- closed only by a new passing attempt made after it. A person who had passed the section shortly before the assignment was
-- made kept the hold, and a pass that did not close the row (for example a row made a moment after the pass) left it open.
--   1. app.academy_required skips an assignment when the person has a passing, not voided attempt on that section from 14 days
--      before the assignment on.
--   2. the open rows that already match are closed now.
--   3. academy_assign_stuck makes no assignment when the person passed that section in the last 14 days.
set local check_function_bodies = off;

create or replace function app.academy_required(p_user uuid) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'area', a.area, 'path', a.path_code, 'section', s.slug, 'title', s.title,
           'href', '/staff/academy/' || a.path_code || '/' || s.slug, 'reason', a.reason, 'at', a.created_at) order by a.created_at), '[]'::jsonb)
    from academy_assignments a join academy_sections s on s.id = a.section_id
   where a.user_id = p_user and a.done_at is null
     and not exists (select 1 from academy_attempts t where t.user_id = a.user_id and t.section_id = a.section_id and t.passed and not t.voided
                        and t.created_at >= a.created_at - interval '14 days')
     and not app.academy_waived(p_user)
     and not app.agreement_locked(p_user)
     and not exists (select 1 from staff_profiles sp where sp.user_id = p_user and sp.onboarding_exempt)
$$;

update academy_assignments a set done_at = now()
 where a.done_at is null
   and exists (select 1 from academy_attempts t where t.user_id = a.user_id and t.section_id = a.section_id and t.passed and not t.voided
                  and t.created_at >= a.created_at - interval '14 days');

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '7290: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('public.academy_assign_stuck(uuid,jsonb)'::regprocedure,
  'if app.academy_assigned(p_by, v_sec.id) then return jsonb_build_object(''assigned'', false, ''why'', ''open''); end if;',
  'if exists (select 1 from academy_attempts t where t.user_id = p_by and t.section_id = v_sec.id and t.passed and not t.voided and t.created_at > now() - interval ''14 days'') then
    return jsonb_build_object(''assigned'', false, ''why'', ''passed'');
  end if;
  if app.academy_assigned(p_by, v_sec.id) then return jsonb_build_object(''assigned'', false, ''why'', ''open''); end if;');
