-- REQ-1218 (Dec 18 2026, first live hour): the sweep queued 80 waiting messages and most ended "needs a person", which would
-- have sent the owners a WhatsApp for each (grouped 6 at a time, up to 30 an hour). Owners asked for short lists, not a stream.
-- Now only an urgent item (priority 1: an owner's own WhatsApp job, an urgent To do) goes out right away; every other hand-back
-- and failure is listed in the 8 pm summary (the newest 10, the rest on the Agent desk). SCHEMA_MARKER 7304.
-- Both functions are only in 7294; this replaces them whole.
create or replace function app.agent_wa_after(p_id uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare e agent_escalations; v_label text; c agent_wa_contacts;
begin
  select * into e from agent_escalations where id = p_id;
  if e.id is null or e.status not in ('done', 'handed_back', 'failed') then return; end if;
  select label into v_label from agent_roles where role = e.role;
  if e.reply_phone is not null then
    perform app.agent_wa_put(e.reply_phone,
      format(E'%s, %s agent: %s\n%s', e.number, v_label,
             case e.status when 'done' then 'done' when 'handed_back' then 'needs a person' else 'could not finish' end, left(coalesce(e.outcome, ''), 1200)),
      're:' || e.id, e.id);
  end if;
  -- only an urgent item now; the rest wait for the 8 pm summary
  if e.status in ('handed_back', 'failed') and e.priority <= 1 then
    for c in select * from agent_wa_contacts where active and phone is distinct from e.reply_phone loop
      perform app.agent_wa_put(c.phone,
        format(E'%s needs a person (%s agent): %s\n%s\nAnswer here starting with %s and the agent does it.', e.number, v_label, e.title, left(coalesce(e.outcome, ''), 900), e.number),
        'hb:' || e.id || ':' || c.id, e.id);
    end loop;
  end if;
end $$;

create or replace function app.agent_wa_digest(p_now timestamptz default now()) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  v_day date := (p_now at time zone 'America/Toronto')::date;
  v_from timestamptz := v_day::timestamp at time zone 'America/Toronto';
  v_body text; v_list text; v_more integer; c agent_wa_contacts;
begin
  if extract(hour from p_now at time zone 'America/Toronto') < 20 then return; end if;
  if not exists (select 1 from agent_wa_contacts where active) then return; end if;
  select format(E'CarmaCars agents today: %s customer and owner messages answered, %s To do''s done, %s daily rounds, %s handed to a person, %s failed. Waiting now: %s.',
           count(*) filter (where source in ('inbox', 'chat', 'auto_reply') and status = 'done' and finished_at >= v_from),
           count(*) filter (where source = 'todo' and status = 'done' and finished_at >= v_from),
           count(*) filter (where source = 'routine' and status = 'done' and finished_at >= v_from),
           count(*) filter (where status = 'handed_back' and finished_at >= v_from),
           count(*) filter (where status = 'failed' and finished_at >= v_from),
           count(*) filter (where status in ('queued', 'running')))
    into v_body from agent_escalations where created_at >= v_from - interval '14 days';
  select string_agg(format('%s %s', x.number, left(x.title, 90)), E'\n' order by x.finished_at desc) into v_list
    from (select number, title, finished_at from agent_escalations
           where status in ('handed_back', 'failed') and finished_at >= v_from order by finished_at desc limit 10) x;
  select greatest(count(*) - 10, 0) into v_more from agent_escalations where status in ('handed_back', 'failed') and finished_at >= v_from;
  if v_list is not null then
    v_body := v_body || E'\nNeeds a person:\n' || v_list || case when v_more > 0 then format(E'\n+%s more', v_more) else '' end
              || E'\nAnswer here starting with the AG number and the agent does it.';
  end if;
  v_body := v_body || E'\nThe Agent desk has each one: carmacars.ca/admin/agents';
  for c in select * from agent_wa_contacts where active loop
    perform app.agent_wa_put(c.phone, v_body, 'day:' || v_day || ':' || c.id, null);
  end loop;
end $$;
