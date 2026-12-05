-- 5508 (REQ-365; Dec 4 gap list): "all bounced VAs go to sales". The screening already refers a VA who fails it (knock-out or under the bar).
-- The AI interview's own decision did not: an applicant of a remote VA role who finished under the bar was referred only when the AI
-- recommended Sales, and declined otherwise. Now every remote VA applicant who fails the AI interview without a knock-out answer (a
-- knock-out still declines, as r41 decided) is referred to the Remote Sales
-- role (the referral email carries the link that opens the Sales form filled in); an applicant of any other role is decided as before,
-- and when the Sales role is closed the decline still goes (the fallback of the same function).
-- No applied migration is edited: app.hiring_ai_auto_decide_pre5503 is patched from its live definition.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then raise exception '5508: the text to change was not found in %: %', p_sig, left(p_old, 160); end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.hiring_ai_auto_decide_pre5503(timestamptz)'::regprocedure,
  $o$v_out := case when coalesce(i.recommendation, '') = 'sales' and jsonb_array_length(v_ko) = 0 and r.va_function is distinct from 'sales' then 'sales' else 'decline' end;$o$,
  $n$v_out := case when r.va_function is distinct from 'sales' and jsonb_array_length(v_ko) = 0
                        and ((coalesce(r.remote, false) and r.staff_kind = 'va') or coalesce(i.recommendation, '') = 'sales') then 'sales' else 'decline' end;$n$);
