-- REQ-1091 (owner Dec 12 14:08Z): "This should be automatic though. I shouldn't have to tell you about this every now and then."
-- Every To do type has an auto-close rule, and a new type cannot be added without one.
--   auto_close 'expires': the hourly sweep closes it when nobody needed it after a time (app.todo_expires_after; 30 days when the type has no shorter time)
--   auto_close 'person' : money, a dispute, a document or a live rental: only a person closes it, and auto_close_note says why
-- Restored (Dec 19, REQ-1223): 6676 was reverted from the live train on Dec 14 (b29a8f7e8). It wraps the newest app.todo_expires_after (6535).
-- Guarded: where 6676 had already been applied (task_rules.auto_close exists) nothing changes.
do $guard$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'task_rules' and column_name = 'auto_close') then return; end if;
  execute $f$
alter table task_rules add column if not exists auto_close text check (auto_close in ('expires', 'person')),
                       add column if not exists auto_close_note text;

update task_rules set auto_close = case
    when queue = 'finance' or task_type ~ '(refund|payout|deposit|release|charge|payment|money|dispute|ticket|toll|claim|invoice|statement|bank|late_return|live_rental|account_deletion|incident|etransfer|insurer_end|prepared|signature)'
      then 'person' else 'expires' end
 where auto_close is null;
update task_rules set auto_close_note = 'Money, a dispute, a document or a live rental: a person decides and closes it'
 where auto_close = 'person' and auto_close_note is null;

-- the types that were never given a time now get one; the tighter times follow the owner's rules (chat requests 24 hours)
alter function app.todo_expires_after(text) rename to todo_expires_after_pre6676;
create function app.todo_expires_after(p_type text) returns interval
language sql stable set search_path = public, app, pg_temp as $body$
  select coalesce(
    case
      when p_type in ('chat_request', 'chat_contact') then interval '1 day'
      when p_type = 'expiring_booking_lead' then interval '2 days'
      when p_type in ('request_open_to_sales', 'daily_check_problem') then interval '3 days'
      when p_type = 'game_lead_follow_up' then interval '7 days'
      when p_type in ('owner_stage_stalled', 'first_day', 'web_presence_work', 'finance_lead', 'self_heal') then interval '14 days'
    end,
    app.todo_expires_after_pre6676(p_type),
    case when (select auto_close from task_rules where task_type = p_type) = 'expires' then interval '30 days' end)
$body$;
revoke all on function app.todo_expires_after_pre6676(text) from public, anon, authenticated;
grant execute on function app.todo_expires_after_pre6676(text) to service_role;
revoke all on function app.todo_expires_after(text) from public, anon, authenticated;
grant execute on function app.todo_expires_after(text) to service_role;

alter table task_rules alter column auto_close set not null;
create function app.task_rule_needs_auto_close() returns trigger language plpgsql as $body$
begin
  if new.auto_close is null then
    raise exception 'To do type % has no auto-close rule: set auto_close to expires or person (REQ-1091)', new.task_type using errcode = '23514';
  end if;
  if new.auto_close = 'person' and nullif(btrim(coalesce(new.auto_close_note, '')), '') is null then
    raise exception 'To do type % is closed by a person: say why in auto_close_note', new.task_type using errcode = '23514';
  end if;
  return new;
end $body$;
create trigger task_rules_auto_close before insert or update on task_rules for each row execute function app.task_rule_needs_auto_close();

  $f$;
end $guard$;

select app.job_todo_sweep(now());
