-- 7998 (REQ-1532): WhatsApp can unlink the server that posts for the CarmaCars number (a new phone, a new connection of the number, a person in
-- Linked devices). Nothing goes out then, and nobody saw it. The server now says so, and an Admin gets one To do. It closes when it is linked again. After a new
-- link, the agents' messages written before it do not go out: they are old by then.
insert into task_rules (task_type, queue, title, priority, due_kind, due_amount, description, auto_close, auto_close_note, admin_only) values
  ('wa_unlinked', 'admin', 'WhatsApp is not linked to the server', 'high', 'none', null,
   'REQ-1532: WhatsApp unlinked the server from the CarmaCars number, so the site posts nothing there.', 'person', 'Closes by itself when it is linked again', 'Only an Admin links the CarmaCars number.');

create function public.server_wa_relay_linked(p_linked boolean, p_new_link_at timestamptz default null) returns void
language plpgsql security definer set search_path to 'public', 'app', 'pg_temp' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('wa_unlinked', 0));   -- two reports at once: still one To do
  if p_linked then
    update tasks set status = 'done', completed_at = now(), completion_note = 'Linked again' where task_type = 'wa_unlinked' and status in ('open', 'in_progress', 'waiting');
    if p_new_link_at is not null then update agent_wa_outbox set failed_at = now(), last_error = 'written before the number was linked' where sent_at is null and failed_at is null and created_at < p_new_link_at; end if;
  elsif not exists (select 1 from tasks where task_type = 'wa_unlinked' and status in ('open', 'in_progress', 'waiting')) then
    perform app.raise_task(p_type => 'wa_unlinked', p_queue => 'admin', p_title => 'Link WhatsApp to the server again',
      p_detail => 'WhatsApp unlinked the server from the CarmaCars number. Until it is linked again, the partners'' chats and the team group get nothing from the site. Ask Claude for a new code, then type it on the CarmaCars phone: WhatsApp Business > Linked devices > Link a device > Link with phone number.');
  end if;
end $$;
revoke all on function public.server_wa_relay_linked(boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.server_wa_relay_linked(boolean, timestamptz) to service_role;
