-- 7914 (REQ-1509): the mail already misfiled. Nothing is deleted; "Open again" puts a set-aside lead back.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7914: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- 1. A person's email read as a bank's e-Transfer notice: the false receipt and its To dos are closed, the email goes to a person.
create temporary table wrong_notice on commit drop as
  select e.id as email_id, r.id as receipt_id, r.todo_task_ids from inbound_emails e
    join etransfer_receipts r on r.source = 'bank_email' and r.sent_at = e.received_at and r.status = 'unmatched' and not r.verified
   where e.automated and not app.sender_is_automated(lower(e.from_address), null)
     and lower(e.from_address) ~ '@(gmail|hotmail|outlook|yahoo|icloud|live|me)\.(com|ca)$';
update etransfer_receipts r set status = 'ignored',
       ignore_reason = 'REQ-1509: not a bank notice. A customer wrote about their own e-Transfer and the email was misread.'
  from wrong_notice w where r.id = w.receipt_id;
update tasks set status = 'done', completed_at = now()
 where status in ('open', 'in_progress', 'waiting') and id in (select unnest(todo_task_ids) from wrong_notice);
select app.email_unhide(email_id), app.email_to_a_person(email_id, 'This customer email was filed as automatic and nobody saw it.') from wrong_notice;

-- 2. New email leads a stranger made that ask for no rental and offer no car, untouched by anyone: set aside, and the email goes
-- back to Unmatched for a person.
create temporary table not_people on commit drop as
  select l.id from leads l
   where l.source = 'email' and l.kind = 'contact' and l.status = 'new' and l.assigned_to is null and l.handled_by is null
     and not exists (select 1 from lead_claims c where c.lead_id = l.id and c.expires_at > now())
     and not exists (select 1 from lead_holds h where h.lead_id = l.id and h.expires_at > now())
     and not exists (select 1 from renters r where lower(r.email) = lower(l.email))
     and not exists (select 1 from owners o where lower(o.email) = lower(l.email))
     and not exists (select 1 from lead_contacts c where c.lead_id = l.id)
     and not app.email_wants_us(l.payload ->> 'subject', l.message)
     and not exists (select 1 from inbound_emails e where (e.lead_id = l.id or lower(e.from_address) = lower(l.email)) and app.email_wants_us(e.subject, e.body));
update leads l
   set status = 'spam', handled_at = coalesce(l.handled_at, now()),
       payload = coalesce(l.payload, '{}'::jsonb) || jsonb_build_object('set_aside', jsonb_build_object('by', 'REQ-1509', 'was', l.status, 'at', now(),
         'emails', (select coalesce(jsonb_agg(e.id), '[]'::jsonb) from inbound_emails e where e.lead_id = l.id)))
 where l.id in (select id from not_people);
update inbound_emails set lead_id = null, filed_as = null where lead_id in (select id from not_people) and filed_as = 'lead';
select app.email_to_a_person(u.id) from app.inbound_unmatched(now() - interval '14 days') u;
select app.email_unmatched_sync();

-- 3. Set aside is not "do not contact": somebody whose first email asked nothing and who asks to rent later is followed up like anyone (7906 reads spam as never).
select pg_temp.patch_fn('app.chase_rows(timestamptz)'::regprocedure, $o$(l.do_not_contact_at is not null or l.status = 'spam')$o$,
  $n$(l.do_not_contact_at is not null or l.status = 'spam' and not coalesce(l.payload ? 'set_aside', false))$n$);
