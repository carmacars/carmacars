-- REQ-1446: a statement whose unpaid balance was brought forward read as "not paid", so the same money was counted
-- on it and again on the later statement. The statement now says which later statement carries it.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  d text := pg_get_functiondef(p_fn);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7847: "%" is not once in %', p_old, p_fn; end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_row_pre6560(text,uuid)',
  $a$'admin_path', '/admin/statements/' || s.id) from owner_statements s where s.id = p_id)$a$,
  $b$'brought_forward_to', (select t.statement_number from payouts p join owner_statements t on t.id = p.merged_into_statement_id
                                where p.owner_statement_id = s.id and p.status = 'merged' and t.status <> 'void' limit 1),
      'admin_path', '/admin/statements/' || s.id) from owner_statements s where s.id = p_id)$b$);

-- the new Admin page may be opened by an alert
select pg_temp.patch_fn('app.alert_routes()', $a$'^/admin/townhall$', $a$, $b$'^/admin/money-auto$', '^/admin/townhall$', $b$);

-- a deposit held on purpose is not called overdue work: the To do says it is held
select pg_temp.patch_fn('app.job_deposits_due(timestamptz)', $a$case when r.due_on < v_day then 'OVERDUE. $a$,
  $b$case when r.due_on < v_day and jsonb_array_length(app.deposit_blockers(r.booking_id)) > 0 then 'Past its date and held by an open item on the booking''s Money tab. '
                           when r.due_on < v_day then 'OVERDUE. $b$);
