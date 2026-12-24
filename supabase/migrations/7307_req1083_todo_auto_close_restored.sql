-- REQ-1083 (Abbas Dec 12 13:57Z): "A task relating to a callback or a message back of some sort should automatically be marked as handled if the customer is called back or messaged."
-- REQ-1082: booking To do's that only matter while the booking is live close when the booking is over.
-- Restored (Dec 19, REQ-1223): 6662 was reverted from the live train on Dec 14 (b29a8f7e8). It wraps the newest app.dh_resolved_tasks (6535).
-- Guarded: where 6662 had already been applied (app.dh_resolved_tasks_pre6662 exists) nothing changes.
do $guard$
begin
  if to_regprocedure('app.dh_resolved_tasks_pre6662()') is not null then return; end if;
  execute $f$
alter function app.dh_resolved_tasks() rename to dh_resolved_tasks_pre6662;
create function app.dh_resolved_tasks() returns table (task_id uuid, why text)
language sql stable security definer set search_path = public, app, pg_temp as $body$
  select * from app.dh_resolved_tasks_pre6662()
  union all
  select t.id, 'The booking is over (' || replace(b.status::text, '_', ' ') || ')'
    from tasks t join bookings b on b.id = t.booking_id
   where t.status in ('open', 'in_progress', 'waiting')
     and t.task_type in ('booking_request', 'request_open_to_sales', 'expiring_booking_lead', 'offer_approved_paid', 'booked_unpaid',
                         'confirm_offline_booking', 'schedule_handover', 'handover_details', 'paper_agreement_scan', 'rideshare_docs',
                         'offer_pickup_passed', 'verify_renter', 'signature_name_review', 'signature_id_review', 'agreement_signature_waiting')
     and b.status::text in ('returned', 'closed', 'cancelled', 'expired', 'declined', 'no_show')
  union all
  select t.id, 'Staff already called or texted back (' || to_char(a.at at time zone 'America/Toronto', 'Mon DD HH24:MI') || ')'
    from tasks t
    join lateral (
      select x.created_at as at
        from phone_activity x
        join phone_threads th on th.id = x.thread_id
        left join phone_outbox o on o.id = x.outbox_id
       where x.created_at > t.created_at
         and ((t.task_type = 'phone_missed_call' and th.id = t.related_id)
              or (t.task_type = 'renter_message' and ((t.booking_id is not null and th.booking_id = t.booking_id)
                                                       or (t.renter_id is not null and th.renter_id = t.renter_id))))
         and ((x.direction = 'out' and x.sms_kind is null and (x.outbox_id is null or o.kind = 'staff'))
              or (x.direction = 'in' and x.kind = 'call' and x.answered_at is not null))
       order by x.created_at limit 1) a on true
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type in ('phone_missed_call', 'renter_message')
  union all
  select t.id, 'Staff already replied in the chat'
    from tasks t
    join chat_conversations c on c.task_id = t.id or c.followup_task_id = t.id
   where t.status in ('open', 'in_progress', 'waiting') and t.task_type = 'chat_contact'
     and exists (select 1 from chat_messages m where m.conversation_id = c.id and m.sender = 'staff' and m.at > t.created_at)
$body$;
revoke all on function app.dh_resolved_tasks_pre6662() from public, anon, authenticated;
grant execute on function app.dh_resolved_tasks_pre6662() to service_role;
revoke all on function app.dh_resolved_tasks() from public, anon, authenticated;
grant execute on function app.dh_resolved_tasks() to service_role;

  $f$;
end $guard$;

select app.job_todo_sweep(now());
