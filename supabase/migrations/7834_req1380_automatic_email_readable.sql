-- REQ-1380: an automatic email (a supplier's or a service's answer) was kept and filed, but nobody could read its words on
-- the site: message_thread gave an empty conversation. An Admin now reads it there. Answering it stays refused.
create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then raise exception '7834: not exactly once in %: %', p_sig, p_old; end if;
  execute replace(d, p_old, p_new);
end $$;
select pg_temp.patch_fn('app.api_msg_thread(uuid, jsonb)'::regprocedure, $o$  v_why := app.email_no_answer(v_id);
$o$, $n$  v_why := app.email_no_answer(v_id);
  if (select e.automated from inbound_emails e where e.id = v_id) then
    return (select jsonb_build_object('convo', v_key, 'channel', 'email', 'reply_by', null, 'no_reply', v_why, 'from', e.from_address, 'items',
              jsonb_build_array(jsonb_build_object('dir', 'in', 'channel', 'email', 'at', e.received_at, 'by', e.from_name, 'subject', e.subject,
                'body', left(e.body, 8000), 'booking', (select b.booking_number from bookings b where b.id = e.booking_id)))) from inbound_emails e where e.id = v_id);
  end if;
$n$);
