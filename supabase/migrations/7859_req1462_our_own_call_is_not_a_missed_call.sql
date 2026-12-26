-- REQ-1462 (owner, Dec 26 2026): a renter we had just called got "Sorry we missed your call".
-- Quo's transcript and summary of a call do not say who called. The website read that as "they called us" and the
-- database wrote it over the call we made. The website now says nothing when it does not know; here a call we made
-- stays one, and nobody we texted or called in the last hour gets the automatic text.
create function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '%: the text to change is not there once', p_fn; end if;
  execute replace(v, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.server_phone_event_pre0096(jsonb)'::regprocedure,
  $o$direction = case when v_new then direction else coalesce(nullif(p ->> 'direction', ''), direction) end$o$,
  $n$direction = case when v_new or direction = 'out' then direction else coalesce(nullif(p ->> 'direction', ''), direction) end /* REQ-1462 */$n$);

create function app.we_wrote_or_called(p_thread uuid, p_before timestamptz) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from phone_activity x where x.thread_id = p_thread and x.direction = 'out'
    and x.started_at > p_before - interval '1 hour' and x.started_at <= p_before
    and (x.kind = 'call' or (coalesce(x.body, '') !~* 'sorry,? we missed your call|^\s*hey!? thanks for messaging carmacars'
      and not exists (select 1 from phone_outbox o where o.id = x.outbox_id and o.kind in ('auto_reply', 'missed_call')))))
$$;
revoke all on function app.we_wrote_or_called(uuid, timestamptz) from public, anon, authenticated;
grant execute on function app.we_wrote_or_called(uuid, timestamptz) to service_role;

-- held, not dropped: a voicemail, a third try or a pickup today still goes to a person
select pg_temp.patch_fn('app.server_missed_call_due(integer)'::regprocedure,
  $o$      when not v_vm and v_calls >= 3 and exists (select 1 from missed_call_replies x$o$,
  $n$      when app.we_wrote_or_called(t.id, a.started_at) then 'we had just texted or called them' /* REQ-1462 */
      when not v_vm and v_calls >= 3 and exists (select 1 from missed_call_replies x$n$);
-- the immediate text of the same kind (a switch in Program settings) keeps the same rule
select pg_temp.patch_fn('app.phone_missed(uuid)'::regprocedure,
  'if ps.phone_missed_call_text_enabled and t.opted_out_at is null', 'if ps.phone_missed_call_text_enabled and not app.we_wrote_or_called(t.id, a.started_at) and t.opted_out_at is null');
