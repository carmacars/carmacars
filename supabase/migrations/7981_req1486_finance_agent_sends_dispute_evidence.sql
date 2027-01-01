-- 7981 (REQ-1486, the owner, Dec 29 2026: "the finance agent should be able to handle deposits and bank disputes.")
-- The Finance agent sends the evidence of an Airwallex card dispute itself. Only a complete file goes: the licence, the selfie, the signed
-- agreement and the built pack (one answer per dispute, so a missing part is lost for good). No money moves here. Every other agent is refused.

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

select pg_temp.patch_fn(pg_temp.layer('agent_guard%', $o$if p_tool in ('airwallex_dispute_submit', 'review_document') and exists ($o$),
  $o$if p_tool in ('airwallex_dispute_submit', 'review_document') and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null)$o$,
  $n$if p_tool in ('airwallex_dispute_submit', 'review_document') and exists (select 1 from api_keys k join agent_roles ar on ar.user_id = k.user_id where k.key_hash = p_hash and k.revoked_at is null
                and not (p_tool = 'airwallex_dispute_submit' and ar.role = 'finance'))$n$);   -- app.dispute_airwallex_target holds the Finance agent to a complete file

-- asked at the preview and again at the confirmation
select pg_temp.patch_fn('app.dispute_airwallex_target(uuid,text)'::regprocedure, $o$  return jsonb_build_object('pack_id', k.id,$o$,
  $n$  -- 7981: one answer per dispute, also when a newer pack was built after it
  if d.evidence_submitted_at is not null or exists (select 1 from dispute_packs x where x.dispute_id = d.id and x.status = 'submitted') then
    raise exception 'The evidence of this dispute was already sent: a dispute takes one answer' using errcode = '23514';
  end if;
  if exists (select 1 from agent_roles r where r.user_id = p_by) then
    declare v_gaps text;
    begin
      if not exists (select 1 from agent_roles r where r.user_id = p_by and r.role = 'finance') then raise exception 'Only the Finance agent sends dispute evidence' using errcode = '42501'; end if;
      if d.evidence_due_at < now() then raise exception 'The deadline of this dispute has passed. Hand this back' using errcode = '23514'; end if;
      select string_agg(c ->> 'label', ', ') into v_gaps from jsonb_array_elements(app.dispute_pack_view(p_by, jsonb_build_object('booking', b.id)) -> 'checklist') c
       where c ->> 'key' in ('renter_licence', 'renter_selfie', 'agreement', 'pack') and not (c ->> 'done')::boolean;
      if v_gaps is not null then
        raise exception 'The file of % is not complete: %. An agent sends only a complete file. Hand this back with the deadline and what is missing', b.booking_number, v_gaps using errcode = '23514';
      end if;
    end;
  end if;
  return jsonb_build_object('complete_only', exists (select 1 from agent_roles r where r.user_id = p_by), 'pack_id', k.id,$n$);

-- two confirmations at the same minute: the first one sends. One that failed on the way can be tried again after 15 minutes
alter table disputes add column evidence_claimed_at timestamptz;
comment on column disputes.evidence_claimed_at is 'REQ-1486: when the connector last began to send the evidence of this dispute';
select pg_temp.patch_fn(pg_temp.layer('api_call%', $o$'run', 'airwallex_dispute', 'actor'$o$), $o$      v_result := jsonb_build_object('run', 'airwallex_dispute', 'actor', k.user_id, 'params', t);$o$,
  $n$      update disputes set evidence_claimed_at = now() where id = (select x.dispute_id from dispute_packs x where x.id = (t ->> 'pack_id')::uuid) and coalesce(evidence_claimed_at, '-infinity') < now() - interval '15 minutes';
      if not found then raise exception 'The evidence of this dispute is being sent now: look again in 15 minutes' using errcode = '23514'; end if;   -- 7981
      v_result := jsonb_build_object('run', 'airwallex_dispute', 'actor', k.user_id, 'params', t);$n$);

-- the To do goes to Finance (the agent reads that queue) when it can be sent from here
create function app.dispute_by_airwallex(p_dispute uuid) returns boolean language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from disputes d join payment_processor_details pd on pd.payment_id = d.payment_id where d.id = p_dispute and pd.processor = 'airwallex')
$$;
revoke all on function app.dispute_by_airwallex(uuid) from public, anon, authenticated;
grant execute on function app.dispute_by_airwallex(uuid) to service_role;

select pg_temp.patch_fn('public.server_dispute_pack_built(uuid,jsonb)'::regprocedure, $o$perform app.raise_task(p_type => 'dispute_pack_ready', p_booking => k.booking_id,$o$,
  $n$perform app.raise_task(p_type => 'dispute_pack_ready', p_booking => k.booking_id,
      p_queue => case when app.dispute_by_airwallex(k.dispute_id) then 'finance' end,   -- 7981
      p_title => case when app.dispute_by_airwallex(k.dispute_id) then 'Card dispute: check the evidence pack and send it to Airwallex' end,$n$);
select pg_temp.patch_fn('app.dispute_pack_prepare(uuid,jsonb)'::regprocedure, $o$submit it in the Stripe Dashboard (Payments, Disputes) before %s, then press Mark submitted.$o$,
  $n$send it before %s (an Airwallex dispute is sent from the dispute pack; any other on the card company''s own page, then press Mark submitted).$n$);
select pg_temp.patch_fn('app.dispute_pack_prepare(uuid,jsonb)'::regprocedure, $o$p_queue => 'admin', p_created_by => p_by$o$,
  $n$p_queue => case when app.dispute_by_airwallex((select x.dispute_id from dispute_packs x where x.id = v_id)) then 'finance' else 'admin' end, p_created_by => p_by$n$);
