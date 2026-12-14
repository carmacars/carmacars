-- 7052 (REQ-982; follows 6490 and 6394): "text and email replies into same thread". Since 6394 an email a renter or an owner
-- sends to our inboxes (rent@ and the others) is kept in inbound_emails and tied to them, but the Messages screen read only
-- public.messages, so those emails never showed in the person's conversation, made no unread count and could not be found
-- by search. Now a tied email (never an automatic one) is an item of the renter's or owner's conversation (app.msg_items),
-- a conversation with one is listed (app.msg_list_rows), and the reply goes back by portal and email (the last item came
-- in by email: features/messenger/model.ts). Only the conversation reads change; nothing is copied.
-- No applied migration is edited: both functions are patched from their live definitions.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare
  d text := pg_get_functiondef(p_sig);
begin
  if position(p_old in d) = 0 then
    raise exception '7052: the text to change was not found in %: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.msg_items(text, integer)'::regprocedure,
$o$    union all
    -- texts and calls$o$,
$n$    union all
    -- REQ-982 (7052): an email the person sent to our inboxes, tied to them (6394), never an automatic one
    select 'e' || e.id::text, 'in', 'email', e.body, e.subject, e.received_at, null::text, null::uuid, null::text, null::uuid,
           (select b.booking_number from bookings b where b.id = e.booking_id)
      from inbound_emails e
     where not e.automated and ((k = 'r' and e.renter_id = v_id) or (k = 'o' and e.owner_id = v_id and e.renter_id is null))
    union all
    -- texts and calls$n$);

select pg_temp.patch_fn('app.msg_list_rows(uuid, text)'::regprocedure,
$o$    union select 'r:' || a.renter_id from phone_activity a where a.started_at >= v_since and a.renter_id is not null$o$,
$n$    union select 'r:' || a.renter_id from phone_activity a where a.started_at >= v_since and a.renter_id is not null
    union select 'r:' || e.renter_id from inbound_emails e where e.received_at >= v_since and e.renter_id is not null and not e.automated
    union select 'o:' || e.owner_id from inbound_emails e where e.received_at >= v_since and e.owner_id is not null and e.renter_id is null and not e.automated$n$);
