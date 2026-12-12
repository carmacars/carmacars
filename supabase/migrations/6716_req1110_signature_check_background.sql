-- REQ-1110 (Abbas Dec 12 2026 17:59 UTC, CC-10879): "This shouldn't be happening. Renter needs to pay asap". Then:
-- "Well it shouldn't take that long". The drawn signature was compared with the ID by a vision model WHILE the renter
-- waited (over 49 seconds, "This can take a few minutes"), and the Sign button stayed off until it answered.
-- Now the signature is saved at once (id_match 'not_checked', "checked after signing"); the comparison runs after the
-- answer is sent and writes its result here. A mismatch or an unclear result raises the staff To do as before. The renter
-- never waits for it and is never asked to draw again.

create or replace function public.server_esign_id_match_set(p_session uuid, p_result text, p_reason text) returns boolean
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  s esign_sessions;
begin
  if p_result not in ('match', 'unsure', 'mismatch', 'no_id', 'not_checked') then return false; end if;
  select * into s from esign_sessions where id = p_session for update;
  if s.id is null or s.signature_method is distinct from 'drawn' then return false; end if;
  update esign_sessions set id_match = p_result, id_match_reason = left(coalesce(p_reason, ''), 300), id_match_at = now(), updated_at = now()
   where id = s.id;
  if p_result in ('mismatch', 'unsure') then
    perform app.raise_task(p_type => 'signature_id_review', p_title => 'Check a signature against the ID',
      p_detail => format('%s signed with a drawn signature that the check found %s against the signature on their ID: %s. The signature is recorded; check it against the ID on file.',
                         s.signer_name, case p_result when 'mismatch' then 'different' else 'unclear' end, left(coalesce(p_reason, 'no reason given'), 200)),
      p_booking => s.booking_id, p_queue => 'cs', p_priority => case when p_result = 'mismatch' then 'high' else 'normal' end,
      p_dedupe => 'signature_id_review:' || s.id::text);
  end if;
  return true;
end $$;
revoke all on function public.server_esign_id_match_set(uuid, text, text) from public, anon, authenticated;
grant execute on function public.server_esign_id_match_set(uuid, text, text) to service_role;
