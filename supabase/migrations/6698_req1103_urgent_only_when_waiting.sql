-- 6698 (REQ-1103, Abbas Dec 12, alerts review): the Urgent level is for a real person waiting (a live text, call or chat, an
-- unanswered request), not for "Not opened" repeats and not for leads that only left a form: contact form, expired offer, discount
-- game, phone number box, launch notice, sample car, insurer form, applicant emails. Those leads now raise a normal alert
-- (rule lead_info, same people as the new-lead rule); the two "Not opened" rules are normal too. A live chat, a request typed and
-- not sent and a request keep their urgent alerts.
-- SCHEMA_MARKER 6698 (only if higher than the train's). No applied migration is edited.
set local check_function_bodies = off;

create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

insert into staff_alert_rules (rule, label, grp, who, tier, topic, wired, fixed, hint, sort, pref_type)
select 'lead_info', 'New lead that only left a form', 'Leads', x.who, 'normal', 'leads', true, false,
       '6698: contact form, expired offer, discount game, phone number box and applicant leads: nobody is waiting, so not urgent.', x.sort + 1, x.pref_type
  from staff_alert_rules x where x.rule = 'staff_lead_new'
on conflict (rule) do nothing;

update staff_alert_rules set tier = 'normal' where rule in ('escalation', 'escalation_duty');

alter function app.lead_alert_lead(leads, text, leads) rename to lead_alert_lead_pre6698;
create function app.lead_alert_lead(l leads, p_op text, o leads) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_op = 'INSERT' and not app.email_is_test(l.email) and l.status::text <> 'spam'
     and l.kind::text not in ('owner_program', 'owner_recruit', 'turo_guest', 'phone', 'chat')
     and coalesce(l.source, '') not in ('missed_call', 'visitor_signal', 'expiring_booking', 'text_in', 'chat')
     and (l.source is distinct from 'unfinished_form' or coalesce(l.payload ->> 'form', '') = 'phone_gate')
     and (l.kind::text in ('contact', 'insurer', 'launch_notice', 'sample_car')
          or coalesce(l.source, '') in ('discount_game', 'expired_offer', 'email', 'unfinished_form', 'web', 'website')) then
    perform app.staff_alert('lead_info', 'lead', l.id, 'new', 'New lead: ' || app.lead_alert_source(l),
      left(app.lead_alert_who(l), 210) || case when l.assigned_to is null then ' Sent to ' || app.audience_label('staff_va_sales') || '.' else '' end,
      jsonb_build_object('lead_id', l.id, 'assigned_to', l.assigned_to, 'path_admin', '/admin/leads', 'path_staff', '/staff/sales-leads'));
    return;
  end if;
  perform app.lead_alert_lead_pre6698(l, p_op, o);
end $$;
select pg_temp.copy_grants('app.lead_alert_lead(leads, text, leads)'::regprocedure, 'app.lead_alert_lead_pre6698(leads, text, leads)'::regprocedure);
