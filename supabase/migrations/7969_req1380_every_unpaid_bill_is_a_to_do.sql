-- REQ-1380 (Jan 1 2027): "Payment failure: Google Workspace ..., update payment method to avoid suspension" and a renewal invoice
-- "pending payment" were filed as plain system mail, and nobody was told. Cause: the words were not known, a service's invoice was
-- never read past the word "invoice", and one open To do hid every other bill of the same company (two Google products, one To do).
set local check_function_bodies = off;

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception 'REQ-1380: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.email_payment_problem(text,text)'::regprocedure, $o$      or x.t ~* '\m(failed|declined|unsuccessful|missed) (payment|charge)\M'$o$,
  $n$      or x.t ~* '\m(failed|declined|unsuccessful|missed) (payment|charge)\M'
      or regexp_replace(x.t, '\m(prevent|avoid|reduce|handle|retry) (a |an |any |the )?(payment|billing) failures?\M', '', 'gi') ~* '\m(payment|billing) failure\M'
      or (x.t ~* '\m(avoid|prevent|at risk of) (the |a |an |any |account |service )?suspension\M' and x.t ~* '\m(payment|billing|invoice|past due)\M')$n$);

-- a bill that waits for us: nothing failed yet, but somebody has to pay it
create function app.email_bill_waits(p_subject text, p_body text) returns boolean
    language sql immutable set search_path to 'public', 'app', 'pg_temp' as $_$
  select coalesce(p_subject, '') !~* '\mCC-\d{4,6}\M' and (
         x.t ~* '\m(invoice|bill|order|renewal)\M[^.!?]{0,120}(\.\d\d[^.!?]{0,40})?\m(is|are) (still )?(pending|awaiting|waiting for) payment\M'
      or (x.t !~* '\m(will be|has been|was) (automatically )?(withdrawn|charged|debited|paid)\M|\mamount paid\M\W{0,20}\$' and x.t ~* '\mamount due\M\W{0,80}(CA|CAD|US|USD)?\s*\$\s*(?!0+(\.0+)?\M)[0-9]' and x.t ~* '\m(due date|due by|due on|pay by)\M'))
    from (select regexp_replace(regexp_replace(left(concat_ws(E'\n', p_subject, app.email_new_words(p_body)), 6000), '\m(if|unless|in case|when)\M[^.!?\n]*', '', 'gi'), '\s+', ' ', 'g') as t) x
$_$;
revoke all on function app.email_bill_waits(text, text) from public;
grant execute on function app.email_bill_waits(text, text) to service_role;

-- a service's invoice is read to the end (only a supplier's receipt is left to the sorting list)
select pg_temp.patch_fn('app.inbound_email_file(uuid)'::regprocedure,
  $o$(s.id is not null and not app.email_is_bill(e.subject, e.body) and app.email_payment_problem(e.subject, e.body)))$o$,
  $n$(s.id is not null and ((s.kind = 'service' and coalesce(e.subject, '') !~* '\m(receipt|paid|payment (received|confirmation|successful))\M') or not app.email_is_bill(e.subject, e.body)) and app.email_payment_problem(e.subject, e.body)))$n$);
-- one To do a sending address: two products of one company are two bills
-- (the address is in the title too: task_merge_new cancels a second To do with the same title)
select pg_temp.patch_fn('app.inbound_email_file(uuid)'::regprocedure,
  $o$left('A bill was not paid: ' || coalesce(s.name, split_part(e.from_address, '@', 2)), 200)$o$,
  $n$left('A bill was not paid: ' || coalesce(s.name || ' (' || e.from_address || ')', e.from_address), 200)$n$);
select pg_temp.patch_fn('app.inbound_email_file(uuid)'::regprocedure,
  $o$          p_dedupe => 'email_payment_problem:' || coalesce(s.pattern, split_part(e.from_address, '@', 2)));
      end if;$o$,
  $n$          p_dedupe => 'email_payment_problem:' || lower(e.from_address));
      end if;
    elsif s.kind = 'service' and s.pattern <> 'airwallex.com' and app.email_bill_waits(e.subject, e.body) then
      v_as := 'payment_problem';
      if e.received_at > now() - interval '14 days' then
        perform app.raise_task('email_payment_problem', left('A bill waits to be paid: ' || s.name || ' (' || e.from_address || ')', 200),
          left(format('%s wrote on %s: "%s". Open the email in Messages for the amount and the last day. Sign in to their own website to pay it. Do not use a link or a phone number from the email.',
                 e.from_address, to_char(e.received_at at time zone 'America/Toronto', 'Mon FMDD'), coalesce(e.subject, '(no subject)')), 1000),
          p_related_table => 'inbound_emails', p_related_id => e.id, p_dedupe => 'email_bill_waits:' || lower(e.from_address));
      end if;$n$);

update task_rules set description = 'An email says a payment of ours failed, is overdue, or that a bill waits to be paid. Check it by signing in to the company''s own website, never through a link in the email.'
 where task_type = 'email_payment_problem';

-- the open To dos keep their bill under the new key
update tasks t set dedupe_key = x.k
  from (select distinct on (lower(e.from_address)) t2.id, 'email_payment_problem:' || lower(e.from_address) as k
          from tasks t2 join inbound_emails e on e.id = t2.related_id
         where t2.task_type = 'email_payment_problem' and t2.related_table = 'inbound_emails' and t2.status in ('open', 'in_progress', 'waiting')
         order by lower(e.from_address), t2.created_at) x
 where t.id = x.id;

-- what was missed in the last 14 days is filed again, oldest first
do $$
declare r record;
begin
  for r in select id from inbound_emails where filed_as = 'system' and received_at > now() - interval '14 days' order by received_at loop
    perform app.inbound_email_file(r.id);
  end loop;
end $$;
