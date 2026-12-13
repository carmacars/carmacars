-- REQ-560 (Dec 2 19:52): "dispute was done and it still says dispute evidence needs to be submitted".
-- 5670 closed the Stripe To do (stripe_dispute) when evidence was recorded or the dispute decided. Cards moved to Airwallex
-- (5730), whose disputes raise the To do airwallex_dispute ("answer in Airwallex by ..."): app.dispute_close_todo never
-- closed it, so a dispute answered in Airwallex still showed as needing evidence.
-- Now: the same trigger closes airwallex_dispute too, and the To do of every dispute already submitted or decided closes.
-- The Finance To do airwallex_dispute_finance (hold the owner's share) stays until a person closes it: it is about money.
-- No applied migration is edited.
create or replace function app.dispute_close_todo() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if (new.evidence_submitted_at is not null and old.evidence_submitted_at is null) or (new.status is distinct from old.status and new.status in ('evidence_submitted', 'won', 'lost')) then
    update tasks set status = 'done', completed_at = now()
     where related_table = 'disputes' and related_id = new.id and task_type in ('stripe_dispute', 'airwallex_dispute') and status in ('open', 'in_progress', 'waiting');
  end if;
  return new;
end $$;
revoke all on function app.dispute_close_todo() from public, anon, authenticated;
grant execute on function app.dispute_close_todo() to service_role;

update tasks t set status = 'done', completed_at = now()
  from disputes d
 where t.related_table = 'disputes' and t.related_id = d.id and t.task_type = 'airwallex_dispute' and t.status in ('open', 'in_progress', 'waiting')
   and (d.evidence_submitted_at is not null or d.status in ('evidence_submitted', 'won', 'lost'));
