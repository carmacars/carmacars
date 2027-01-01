-- 7976 (REQ-1541, Jan 1 2027): a car on file as ours belonged to a partner rental company, and only the Admin car page could say
-- so ("Change who supplies it"). The connector does the same with set_car_supply, preview then confirm. The partner is named by
-- id, name or number. A car's row in the connector now says who supplies it, so the preview and the log show before and after.
-- The rules of the page stay: no open booking, no signed owner schedule or owner invoice. An agent's key is refused.
set local check_function_bodies = off;

create function pg_temp.patch_fn(p_sig regprocedure, p_old text, p_new text) returns void
language plpgsql as $$
declare d text := pg_get_functiondef(p_sig);
begin
  if (length(d) - length(replace(d, p_old, ''))) / length(p_old) <> 1 then
    raise exception '7976: the text to change is not in % exactly once: %', p_sig, left(p_old, 160);
  end if;
  execute replace(d, p_old, p_new);
end $$;

select pg_temp.patch_fn('app.api_vehicle_row(uuid)'::regprocedure, $o$'class', v.class,$o$,
  $n$'supplied_by', v.supply_type, 'partner', (select p.business_name from partners p where p.id = v.partner_id), 'class', v.class,$n$);
select pg_temp.patch_fn('app.vehicle_set_supply(uuid,jsonb)'::regprocedure, $o$  if v_type = v.supply_type and v_type <> 'partner' then$o$,
  $n$  -- 7976: the connector names the partner; exactly one may match
  if v_type = 'partner' and nullif(p ->> 'partner_id', '') is null and nullif(btrim(p ->> 'partner'), '') is not null then
    if (select count(*) from partners x where lower(btrim(p ->> 'partner')) in (lower(x.business_name), lower(x.partner_number))) <> 1 then
      raise exception 'No single partner has that name or number' using errcode = '22023';
    end if;
    p := p || jsonb_build_object('partner_id', (select x.id from partners x where lower(btrim(p ->> 'partner')) in (lower(x.business_name), lower(x.partner_number))));
  end if;
  if v_type = v.supply_type and v_type <> 'partner' then$n$);
select pg_temp.patch_fn('app.api_action(text)'::regprocedure, 'select case p_tool', $n$select case p_tool
    when 'set_car_supply' then '{"call":"ops_do","name":"vehicle_set_supply","target":"vehicle"}'::jsonb$n$);
select pg_temp.patch_fn('app.agent_guard_pre7313(text,text,boolean)'::regprocedure, $o$'set_staff_phone'$o$, $n$'set_staff_phone', 'set_car_supply'$n$);
