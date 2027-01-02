-- 8037 (REQ-1491, the owner, Dec 30 2026: "I told you that all field staff tasks should be getting assigned to [name]. I've said it now many times."):
-- an agent gives a field job to nobody but the default field person of Program settings (field_default_person). Until now only its
-- instructions said so. A person (Fleet, an Admin) still chooses anybody, and while no default person is set nothing changes.
-- Changes no job.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '8037: % is not where it was: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.assign_field_job(uuid,uuid,uuid)'::regprocedure, $o$AS $function$
begin
$o$, $n$AS $function$
declare v_default uuid := (app.settings()).field_default_person;
begin
  if p_assignee is not null and v_default is not null and p_assignee <> v_default and app.is_agent_user(p_by) then   -- 8037
    raise exception 'An agent gives field jobs only to %, the default field person: assign it to them (to: %), or leave it with them and hand back, asking for a call, when they have not acknowledged it. Only an Admin chooses somebody else',
      (select u.full_name from users u where u.id = v_default), v_default using errcode = '42501';
  end if;
$n$);
