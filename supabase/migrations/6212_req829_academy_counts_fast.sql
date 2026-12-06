-- REQ-829 (Dec 6): the Admin onboarding status (connector staff_onboarding_status, and Admin > Hiring) timed out. A read-only timing
-- on production (vps-ops db-explain-onboarding, 38 active staff, 532 attempts) put the whole call at about 14 s: staff_onboarding_list 10 s,
-- of which the academy counts are the part every layer repeats (the staff list, the waiting-on text, the Sales counts), then
-- the approvals 1.6 s and the Sales counts 2 s. app.academy_counts is the primitive: for each person it re-read the person's paths for every
-- row of academy_path_sections, called app.academy_hours_role for every section and app.academy_passed twice for every section.
-- Now the paths and the hours role are read once for the person and each section's pass is read once. The result is the same.
-- No applied migration is edited: the function is patched from its own definition.

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception 'REQ-829: the text to change was not found in %: %', p_sig, left(p_old, 120);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.academy_counts(uuid)'::regprocedure,
  $o$select ps.section_id, bool_or(app.academy_is_core(ps.path_code, ps.section_id)) or app.academy_hours_role(p_user) as core$o$,
  $n$select ps.section_id, bool_or(app.academy_passed(p_user, ps.section_id)) as ok, bool_or(app.academy_is_core(ps.path_code, ps.section_id)) or (select app.academy_hours_role(p_user)) as core$n$);
-- the person's paths are read once (a scalar subselect), not once for each row of academy_path_sections
select pg_temp.patch_fn('app.academy_counts(uuid)'::regprocedure,
  $o$where ps.path_code = any (app.academy_paths_of(p_user) ||$o$,
  $n$where ps.path_code = any ((select app.academy_paths_of(p_user)) ||$n$);
select pg_temp.patch_fn('app.academy_counts(uuid)'::regprocedure,
  $o$count(*) filter (where s.core and app.academy_passed(p_user, s.section_id))$o$,
  $n$count(*) filter (where s.core and s.ok)$n$);
select pg_temp.patch_fn('app.academy_counts(uuid)'::regprocedure,
  $o$'passed', count(*) filter (where app.academy_passed(p_user, s.section_id))$o$,
  $n$'passed', count(*) filter (where s.ok)$n$);
