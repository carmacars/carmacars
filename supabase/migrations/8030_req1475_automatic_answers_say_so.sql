-- 8030 (REQ-1475, what customers asked for): 7952 marks the texts of a template as automatic. These four answers are written in code and were missed.
-- And the text about a changed price says when the car is due back.
create or replace function pg_temp.patch_fn(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_old, ''))) / length(p_old) <> 1 then raise exception '8030: % does not hold the text once: %', p_fn, left(p_old, 80); end if;
  execute replace(v, p_old, p_new);
end $$;
select pg_temp.patch_fn(f::regprocedure, $o$it''s CarmaCars. $o$, $n$it''s CarmaCars'' automatic reply. $n$)
  from unnest(array['app.inbound_ack(jsonb)', 'app.lead_first_touch()', 'app.request_first_touch()', 'app.contact_confirm(text,text,text,text,text)']) f;
update sms_templates set body = replace(body, '{{money_text}} Details:', 'Return {{return_date}} at {{return_time}}. {{money_text}} Details:')
 where code = 'renter_price_changed' and updated_by is null and body not like '%{{return_date}}%';
