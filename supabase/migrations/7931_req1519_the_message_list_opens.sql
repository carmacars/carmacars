-- REQ-1519: Admin > Messages took 8 to 24 seconds and failed with "statement timeout".
-- Cause (7912): app.text_by_person runs for every outbound text of every conversation in the list, and its one
-- "not in the outbox" check joined the thread and used an OR, so it read the whole sent-text log each time.
-- Measured on made-up data (400 conversations, 20,000 sent texts): 23.5 s before, 0.6 s after.
create index phone_outbox_quo_message_idx on public.phone_outbox (quo_message_id) where quo_message_id is not null;
create index phone_outbox_number_time_idx on public.phone_outbox (to_number, created_at);

-- the same answer as 7912, asked as two questions that each have an index
create or replace function app.text_by_person(pa public.phone_activity) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select pa.direction = 'out' and pa.kind = 'text' and pa.outbox_id is null and pa.sent_by is null and not app.quo_fixed_text(pa.body)
     and not exists (select 1 from phone_outbox o where o.quo_message_id = pa.quo_id)
     and not exists (select 1 from phone_outbox o
                      where o.to_number = (select t.number from phone_threads t where t.id = pa.thread_id)
                        and o.created_at between pa.started_at - interval '1 hour' and pa.started_at + interval '5 minutes'
                        and o.body = pa.body)
$$;

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7903: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;

-- a Messages screen that fails is a To do the same minute, not only a line in the error list
select pg_temp.patch_fn('public.server_error_log(jsonb)'::regprocedure, $o$  return 'kept';$o$,
  $n$  if v_kind = 'server' and p ->> 'path' = '/api/messages' then   -- 7931
    perform app.raise_task(p_type => 'site_alert', p_title => left('Messages will not load: ' || v_msg, 200), p_priority => 'high',
      p_dedupe => 'messages_down:' || to_char(app.local_date(now()), 'YYYY-MM-DD'));
  end if;
  return 'kept';$n$);
