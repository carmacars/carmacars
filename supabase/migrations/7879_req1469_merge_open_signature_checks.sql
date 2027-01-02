-- 7879 (REQ-1469): the bookings that already held two open signature checks before 7870 get one. The one that stays keeps every text;
-- the others close as merged. Nothing is raised or set urgent, so nobody is notified.
-- SCHEMA_MARKER 7879.
create function app.merge_signature_checks() returns integer
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
declare b record; k tasks; v_n integer := 0;
begin
  for b in
    select booking_id from tasks
     where task_type in ('signature_id_review', 'signature_name_review') and status in ('open', 'in_progress', 'waiting') and booking_id is not null
     group by booking_id having count(*) > 1
  loop
    select * into k from tasks
     where booking_id = b.booking_id and task_type in ('signature_id_review', 'signature_name_review') and status in ('open', 'in_progress', 'waiting')
     order by (task_type = 'signature_id_review') desc, created_at, id limit 1;
    update tasks t set
        title = case when exists (select 1 from tasks o where o.booking_id = b.booking_id and o.status in ('open', 'in_progress', 'waiting')
                                   and o.task_type in ('signature_id_review', 'signature_name_review') and o.task_type <> k.task_type)
                     then 'Check a signature: the name and the drawing' else t.title end,
        detail = (select string_agg(x.detail, E'\n' order by (x.id = k.id) desc, x.created_at)
                    from tasks x where x.booking_id = b.booking_id and x.status in ('open', 'in_progress', 'waiting')
                     and x.task_type in ('signature_id_review', 'signature_name_review'))
     where t.id = k.id;
    update tasks set status = 'done', completed_at = now(), completion_note = 'Merged into the other signature check of this booking'
     where booking_id = b.booking_id and id <> k.id and task_type in ('signature_id_review', 'signature_name_review')
       and status in ('open', 'in_progress', 'waiting');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function app.merge_signature_checks() from public, anon, authenticated;
grant execute on function app.merge_signature_checks() to service_role;
select app.merge_signature_checks();
