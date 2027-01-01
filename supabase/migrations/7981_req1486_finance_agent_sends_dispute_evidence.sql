-- 7981 (REQ-1486, the owner, Dec 29 2026: "the finance agent should be able to handle deposits and bank disputes.")
-- The Finance agent sends the evidence of an Airwallex card dispute itself. Only a complete file goes: the renter's own
-- licence and selfie, with a signed agreement and a built pack (one answer per dispute, so a missing part is lost for good). No money moves here. Every other agent is refused.

create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '7981: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;
create or replace function pg_temp.layer(p_like text, p_text text) returns regprocedure language plpgsql as $$
declare v regprocedure[];
begin
  select array_agg(p.oid::regprocedure) into v from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname like p_like and position(p_text in p.prosrc) > 0;
  if coalesce(cardinality(v), 0) <> 1 then raise exception '7981: % functions like % hold: %', coalesce(cardinality(v), 0), p_like, left(p_text, 80); end if;
  return v[1];
end $$;

-- the To do goes to Finance (the agent reads that queue) when it can be sent from here
create function app.dispute_by_airwallex(p_dispute uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from disputes d join payment_processor_details pd on pd.payment_id = d.payment_id where d.id = p_dispute and pd.processor = 'airwallex')
$$;
revoke all on function app.dispute_by_airwallex(uuid) from public, anon, authenticated;
grant execute on function app.dispute_by_airwallex(uuid) to service_role;
-- the ones open now: first, before the table of disputes is locked
update tasks t set queue = 'finance' from dispute_packs k
 where t.related_table = 'dispute_packs' and t.related_id = k.id and t.task_type in ('dispute_pack_ready', 'dispute_pack_submit') and t.status in ('open', 'in_progress', 'waiting') and app.dispute_by_airwallex(k.dispute_id);

select pg_temp.patch_fn(pg_temp.layer('agent_guard%', $o$if p_tool in ('airwallex_dispute_submit', 'review_document') and exists ($o$),
  $o$if p_tool in ('airwallex_dispute_submit', 'review_document') and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null)$o$,
  $n$if p_tool in ('airwallex_dispute_submit', 'review_document') and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null
                and not (p_tool = 'airwallex_dispute_submit' and ar.role = 'finance'))$n$);   -- app.dispute_airwallex_target holds the Finance agent to a complete file

-- The dispute's life: the card company may ask again after an answer (a second stage). Then a new pack may be sent; the old one never again.
alter table disputes add column reopened_at timestamptz, add column evidence_claimed_at timestamptz;
comment on column disputes.reopened_at is 'REQ-1486: when the card company asked for an answer again after one was sent';
comment on column disputes.evidence_claimed_at is 'REQ-1486: when the website last began to send the evidence of this dispute';
create function app.dispute_reopened() returns trigger language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  new.reopened_at := now(); new.evidence_submitted_at := null; new.evidence_claimed_at := null;
  if new.booking_id is not null then perform app.dispute_pack_queue(new.booking_id, new.id, null); end if;   -- a fresh pack, and with it the To do
  return new;
end $$;
revoke all on function app.dispute_reopened() from public, anon, authenticated;
grant execute on function app.dispute_reopened() to service_role;
create trigger disputes_reopened before update of status on disputes for each row when (old.status = 'evidence_submitted' and new.status = 'open') execute function app.dispute_reopened();

-- The renter's own licence and selfie on this booking: what an agent may send to the card company. Never another driver's or a partner's.
create function app.dispute_renter_files(p_booking uuid) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('kind', replace(u.kind, '_pickup', ''), 'path', d.storage_path) order by u.uploaded_at), '[]'::jsonb)
    from verification_uploads u join documents d on d.id = u.document_id
    join booking_drivers bd on bd.booking_id = u.booking_id and bd.driver_id = u.driver_id and bd.role = 'renter'
   where u.booking_id = p_booking and u.kind ~ '^(licence_front|licence_back|selfie)' and u.status in ('submitted', 'approved', 'at_pickup') and d.storage_path is not null and d.purged_at is null
$$;
revoke all on function app.dispute_renter_files(uuid) from public, anon, authenticated;
grant execute on function app.dispute_renter_files(uuid) to service_role;

-- the pack: of two disputes on a booking, the one still waiting for an answer, the nearest deadline first
select pg_temp.patch_fn('app.dispute_airwallex_target(uuid,text)'::regprocedure, $o$  select * into k from dispute_packs where booking_id = b.id order by created_at desc limit 1;$o$,
  $n$  select x.* into k from dispute_packs x left join disputes y on y.id = x.dispute_id where x.booking_id = b.id
   order by coalesce(x.status <> 'submitted' and y.status = 'open' and y.evidence_submitted_at is null, false) desc, case when x.status <> 'submitted' and y.status = 'open' and y.evidence_submitted_at is null then y.evidence_due_at end, x.created_at desc limit 1;$n$);
-- asked at the preview and again at the confirmation
select pg_temp.patch_fn('app.dispute_airwallex_target(uuid,text)'::regprocedure, $o$  return jsonb_build_object('pack_id', k.id,$o$,
  $n$  -- 7981: one answer each time the card company asks, also when a newer pack was built after it
  if d.evidence_submitted_at is not null or exists (select 1 from dispute_packs x where x.dispute_id = d.id and x.status = 'submitted' and x.submitted_at > coalesce(d.reopened_at, '-infinity')) then
    raise exception 'The evidence of this dispute was already sent: a dispute takes one answer' using errcode = '23514';
  end if;
  if exists (select 1 from agent_roles r where r.user_id = p_by) then
    declare v_files jsonb := app.dispute_renter_files(b.id); v_gaps text;
    begin
      if not exists (select 1 from agent_roles r where r.user_id = p_by and r.role = 'finance') then raise exception 'Only the Finance agent sends dispute evidence' using errcode = '42501'; end if;
      if d.evidence_due_at < now() then raise exception 'The deadline of this dispute has passed. Hand this back' using errcode = '23514'; end if;
      v_gaps := nullif(concat_ws(', ', case when not v_files @> '[{"kind": "licence_front"}]' then 'the renter''s licence, front' end, case when not v_files @> '[{"kind": "licence_back"}]' then 'the renter''s licence, back' end,
        case when not v_files @> '[{"kind": "selfie"}]' then 'the renter''s selfie' end,
        (select 'the signed rental agreement' from jsonb_array_elements(app.dispute_pack_view(p_by, jsonb_build_object('booking', b.id)) -> 'checklist') c where c ->> 'key' = 'agreement' and not (c ->> 'done')::boolean)), '');
      if v_gaps is not null then
        raise exception 'The file of % is not complete: %. An agent sends only a complete file. Hand this back with the deadline and what is missing', b.booking_number, v_gaps using errcode = '23514';
      end if;
      return jsonb_build_object('renter_files', v_files, 'pack_id', k.id, 'booking_id', b.id, 'booking_number', b.booking_number, 'dispute_ref', d.processor_dispute_ref, 'intent_id', pd.processor_payment_id, 'amount_cents', d.amount_cents);
    end;
  end if;
  return jsonb_build_object('pack_id', k.id,$n$);

-- two at the same minute, from the page or the connector: the first one sends. Taken just before the answer goes out, so a file that
-- could not be read blocks nobody; an answer that failed on the way can be tried again after 15 minutes
create function public.server_dispute_airwallex_claim(p_pack uuid) returns void language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  update disputes d set evidence_claimed_at = now() from dispute_packs k
   where k.id = p_pack and d.id = k.dispute_id and k.status <> 'submitted' and d.status = 'open' and d.evidence_submitted_at is null and coalesce(d.evidence_claimed_at, '-infinity') < now() - interval '15 minutes';
  if not found then raise exception 'The evidence of this dispute was sent or is being sent now: look again in 15 minutes' using errcode = '23514'; end if;
end $$;
revoke all on function public.server_dispute_airwallex_claim(uuid) from public, anon, authenticated;
grant execute on function public.server_dispute_airwallex_claim(uuid) to service_role;

-- sent for one of two disputes: the booking's To do stays while the other one waits
select pg_temp.patch_fn('app.dispute_pack_mark_submitted(uuid,jsonb)'::regprocedure, $o$where dedupe_key = 'dispute_pack_submit:' || b.id and status in ('open', 'in_progress', 'waiting');$o$,
  $n$where dedupe_key = 'dispute_pack_submit:' || b.id and status in ('open', 'in_progress', 'waiting')
     and not exists (select 1 from disputes d where d.booking_id = b.id and d.status = 'open' and d.evidence_submitted_at is null and d.evidence_due_at > now() and d.id is distinct from k.dispute_id);$n$);

-- the To do goes to Finance
select pg_temp.patch_fn('public.server_dispute_pack_built(uuid,jsonb)'::regprocedure, $o$perform app.raise_task(p_type => 'dispute_pack_ready', p_booking => k.booking_id,$o$,
  $n$perform app.raise_task(p_type => 'dispute_pack_ready', p_booking => k.booking_id,
      p_queue => case when app.dispute_by_airwallex(k.dispute_id) then 'finance' end,   -- 7981
      p_title => case when app.dispute_by_airwallex(k.dispute_id) then 'Card dispute: check the evidence pack and send it to Airwallex' end,$n$);
select pg_temp.patch_fn('app.dispute_pack_prepare(uuid,jsonb)'::regprocedure, $o$submit it in the Stripe Dashboard (Payments, Disputes) before %s, then press Mark submitted.$o$,
  $n$send it before %s (an Airwallex dispute is sent from the dispute pack; any other on the card company''s own page, then press Mark submitted).$n$);
select pg_temp.patch_fn('app.dispute_pack_prepare(uuid,jsonb)'::regprocedure, $o$p_queue => 'admin', p_created_by => p_by$o$,
  $n$p_queue => case when app.dispute_by_airwallex((select x.dispute_id from dispute_packs x where x.id = v_id)) then 'finance' else 'admin' end, p_created_by => p_by$n$);
