-- REQ-1201: "Leads not followed up" counted 287 leads on Dec 16, nearly all made by the site itself: unfinished forms,
-- discount game wins, expired and expiring offer notices, live visitor signals. Nobody wrote to us; they are not real
-- asks. The check now counts only leads a person sent (web form, email, text, call) and owner leads.
create function pg_temp.copy_grants(p_new regprocedure, p_old regprocedure) returns void
language plpgsql as $$
declare g text;
begin
  execute format('revoke all on function %s from public, anon, authenticated', p_new);
  foreach g in array array['anon', 'authenticated', 'service_role'] loop
    if has_function_privilege(g, p_old, 'execute') then execute format('grant execute on function %s to %I', p_new, g); end if;
  end loop;
end $$;

alter function app.data_health(timestamptz) rename to data_health_pre7219;
create function app.data_health(p_now timestamptz default now()) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb := app.data_health_pre7219(p_now);
  x jsonb;
  c jsonb;
  v_old integer;
begin
  select coalesce(jsonb_agg(i order by i ->> 'text'), '[]'::jsonb) into x from (
    select app.dh_item(l.id,
             format('%s (%s owner lead): %s', coalesce(l.name, l.email, l.phone), app.fmt_day(app.local_date(l.created_at)),
                    case when l.followup_stopped_at is not null then 'follow-up stopped (' || coalesce(l.followup_stop_reason, 'no reason') || ')'
                         when l.email is null then 'no email: call them' else 'no follow-up planned' end),
             '/admin/leads', case when l.email is not null then 'restart_followup' end, 'Restart follow-up') i
      from leads l
     where l.kind in ('owner_program', 'owner_recruit') and l.status in ('new', 'contacted', 'qualified')
       and coalesce(l.pipeline_stage, 'new') in ('new', 'contacted') and l.replied_at is null and l.do_not_contact_at is null
       and not app.is_test_email(l.email) and l.created_at < p_now - interval '1 hour'
       and ((l.followup_stopped_at is null and l.followup_next_at is null)
            or (l.followup_stopped_at is not null and coalesce(l.followup_stop_reason, '') not in ('All follow-ups sent', 'They replied', 'A referral allows one message')
                and coalesce(l.followup_stop_reason, '') not like 'Not sent:%' and coalesce(l.followup_stop_reason, '') not like 'Stage is%'))
       and not exists (select 1 from owners o where o.id = l.owner_id and o.status = 'active')
    union all
    select app.dh_item(l.id, format('%s (%s, %s): still new, nobody has replied', coalesce(l.name, l.email, l.phone), replace(l.kind, '_', ' '), app.fmt_day(app.local_date(l.created_at))),
                       '/admin/leads')
      from leads l
     where l.kind not in ('owner_program', 'owner_recruit', 'turo_guest', 'launch_notice', 'sample_car') and l.status = 'new'
       and l.created_at < p_now - interval '2 days' and l.created_at > p_now - interval '60 days' and not app.is_test_email(l.email)
       and coalesce(l.source, '') not in ('unfinished_form', 'discount_game', 'expired_offer', 'expiring_booking', 'visitor_signal')) q;
  c := app.dh_check('lead_followup', 'Leads not followed up', 'Real leads with their follow-up stopped or never started', x, '/admin/leads');
  select (e ->> 'count')::integer into v_old from jsonb_array_elements(r -> 'checks') e where e ->> 'key' = 'lead_followup';
  return jsonb_set(jsonb_set(r, '{checks}', coalesce((select jsonb_agg(case when e ->> 'key' = 'lead_followup' then c else e end order by o)
                                                        from jsonb_array_elements(r -> 'checks') with ordinality t(e, o)), '[]'::jsonb)),
                   '{issues}', to_jsonb((r ->> 'issues')::integer - coalesce(v_old, 0) + case when v_old is null then 0 else (c ->> 'count')::integer end));
end $$;
select pg_temp.copy_grants('app.data_health(timestamptz)'::regprocedure, 'app.data_health_pre7219(timestamptz)'::regprocedure);

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'app' and p.proname in ('data_health', 'data_health_pre7219') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;
