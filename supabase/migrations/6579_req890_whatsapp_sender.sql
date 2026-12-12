-- 6579 (REQ-890): staff send check-in and check-out photos and bug reports to the CarmaCars WhatsApp number.
-- The server's WhatsApp poster (infra/vps/wa-relay) passes each message from a one-to-one chat to /api/whatsapp-relay/inbound.
-- The site asks this function first who the sender is: an active staff member whose phone on file matches, else nobody
-- (an unknown number gets no answer and nothing is kept). It only names the person; every action after it runs as that person
-- through the same doors as the screens (old_photo_gate, old_photo_attach, bug_report_create), so their own rights apply.
create function public.server_wa_sender(p_from text) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.receipt_sender(p_from)
$$;
revoke all on function public.server_wa_sender(text) from public, anon, authenticated;
grant execute on function public.server_wa_sender(text) to service_role;
comment on function public.server_wa_sender(text) is 'The active staff member behind a WhatsApp number, or null (6579, REQ-890). Server only.';
