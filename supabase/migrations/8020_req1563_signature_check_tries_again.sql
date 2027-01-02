-- REQ-1563: the check of a drawn signature against the ID asked a person as soon as our own model did not answer, once, and never
-- tried again: on Jan 1 2027 half of the open signature To dos said "The model did not answer". Now a check that got no answer
-- (the model, the day's allowance, a restart while it ran) is asked again by the ID review job, later each time, for about 16 hours.
-- Only when that does not help is a person asked. A real answer (unclear, different) goes to a person at once, as before.

alter table esign_sessions add column id_match_tries int not null default 0;
comment on column esign_sessions.id_match_tries is 'Checks of the drawn signature that got no answer (8020)';
create index esign_sessions_id_recheck on esign_sessions (id_match_at) where id_match = 'not_checked';

-- How long after try n the next one may start: 30 minutes, then 1, 2, 4 and 8 hours. After the fifth a person is asked.
create function app.esign_recheck_due(p_limit int default 4, p_now timestamptz default now())
returns setof uuid language sql stable security definer set search_path = public, app, pg_temp as $$
  select s.id from esign_sessions s
   where s.id_match = 'not_checked' and s.signature_method = 'drawn' and s.signature_path is not null
     and s.id_match_at < p_now - interval '30 minutes' * power(2, least(greatest(s.id_match_tries, 1) - 1, 5))
     and s.signed_at > p_now - interval '60 days'
   order by s.id_match_at limit greatest(1, least(coalesce(p_limit, 4), 10)) $$;
revoke all on function app.esign_recheck_due(int, timestamptz) from public, anon, authenticated;
grant execute on function app.esign_recheck_due(int, timestamptz) to service_role;

create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_fn);
begin
  if position(p_old in d) = 0 then raise exception '% no longer contains: %', p_fn, left(p_old, 80); end if;
  execute replace(d, p_old, p_new);
end $$;

-- "no_answer" is a try that said nothing. The sixth becomes "unsure", which asks a person.
select pg_temp.patch_fn('public.server_esign_id_match_set(uuid,text,text)'::regprocedure, $q$'no_id', 'not_checked') then return false; end if;$q$, $q$'no_id', 'not_checked', 'no_answer') then return false; end if;$q$);
select pg_temp.patch_fn('public.server_esign_id_match_set(uuid,text,text)'::regprocedure, $q$then return false; end if;
  update esign_sessions set$q$, $q$then return false; end if;
  if p_result = 'no_answer' then   -- 8020
    update esign_sessions set id_match_tries = id_match_tries + 1 where id = s.id returning id_match_tries into s.id_match_tries;
    p_result := case when s.id_match_tries >= 6 then 'unsure' else 'not_checked' end;
    p_reason := case when s.id_match_tries >= 6 then 'The check did not answer in five tries' else 'The check did not answer yet: it is asked again by itself' end;
  end if;
  update esign_sessions set$q$);
-- a check that answered "match" (or found no ID to compare with) closes the To do it raised earlier; one that also asks about the name stays
select pg_temp.patch_fn('public.server_esign_id_match_set(uuid,text,text)'::regprocedure, $q$  return true;
end$q$, $q$  if p_result in ('match', 'no_id') then   -- 8020
    update tasks t set status = 'done', completed_at = now(), completion_note = case p_result when 'match' then 'Checked again: the signature looks like the one on the ID' else 'No ID on file to compare with' end
     where t.dedupe_key = 'signature_id_review:' || s.id::text and t.status in ('open', 'in_progress', 'waiting')
       and t.task_type = 'signature_id_review' and t.title = 'Check a signature against the ID'
       and (length(t.detail) - length(replace(t.detail, 'signed with a drawn signature', ''))) = length('signed with a drawn signature');
  elsif p_result in ('mismatch', 'unsure') then   -- the To do raised for "no answer" says the answer now
    update tasks t set detail = regexp_replace(t.detail, '(found )unclear( against the signature on their ID: )(The model did not answer|The comparison failed|The day''s ID check allowance is used)(: a person checks it)?',
                                  '\1' || case p_result when 'mismatch' then 'different' else 'unclear' end || '\2' || replace(left(coalesce(p_reason, ''), 200), '\', '')),
           priority = case when p_result = 'mismatch' then 'high' else t.priority end
     where t.dedupe_key = 'signature_id_review:' || s.id::text and t.status in ('open', 'in_progress', 'waiting');
  end if;
  return true;
end$q$);

-- The due checks, each claimed for its try: a run that dies is a try without an answer.
create function public.server_esign_recheck_claim(p_limit int default 2)
returns jsonb language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v jsonb := '[]'::jsonb; s record;
begin
  perform pg_advisory_xact_lock(hashtext('esign_recheck'));
  for s in select e.id, e.signature_path, e.id_match_tries from esign_sessions e where e.id in (select app.esign_recheck_due(p_limit)) loop
    perform public.server_esign_id_match_set(s.id, 'no_answer', null);
    if s.id_match_tries < 5 then v := v || jsonb_build_object('session', s.id, 'path', s.signature_path); end if;
  end loop;
  return v;
end $$;
revoke all on function public.server_esign_recheck_claim(int) from public, anon, authenticated;
grant execute on function public.server_esign_recheck_claim(int) to service_role;

-- a signature drawn again starts at its first try
select pg_temp.patch_fn('public.server_esign_step(uuid,text,jsonb,text,text)'::regprocedure, '      id_match_at = now(), updated_at = now()', '      id_match_at = now(), id_match_tries = 0, updated_at = now()');

-- the five-minute tick starts the ID review job for them too
select pg_temp.patch_fn('app.server_jobs_due_pre7573()'::regprocedure, 'or jsonb_array_length(app.licence_read_due(1)) > 0 then', 'or jsonb_array_length(app.licence_read_due(1)) > 0 or exists (select app.esign_recheck_due(1)) then');

-- a signature nobody compared is of no use once the rental is settled or never happened (one that looked different stays)
select pg_temp.patch_fn('app.dh_resolved_tasks_8018()'::regprocedure, $q$      when o.task_type in ('card_name_review', 'pickup_gap') then true$q$,
  $q$      when o.task_type in ('card_name_review', 'pickup_gap') then true
      when o.task_type = 'signature_id_review' then o.st <> 'returned' and o.detail not like '% typed "%' and exists (select 1 from esign_sessions e
           where o.dedupe_key = 'signature_id_review:' || e.id and (e.id_match = 'not_checked' or e.id_match_reason like 'The check did not answer%'))   -- 8020$q$);

-- the checks that asked a person only because nothing answered are asked again now; their To do closes when the signature matches
update esign_sessions e set id_match = 'not_checked', id_match_tries = 1, id_match_reason = 'The check did not answer yet: it is asked again by itself', id_match_at = now() - interval '1 hour'
 where e.id_match = 'unsure' and e.signature_path is not null and e.signed_at > now() - interval '60 days' and (e.id_match_reason like 'The model did not answer%' or e.id_match_reason like 'The comparison failed%' or e.id_match_reason like 'The day''s ID check allowance%')
   and exists (select 1 from tasks t where t.dedupe_key = 'signature_id_review:' || e.id::text and t.status in ('open', 'in_progress', 'waiting'));
