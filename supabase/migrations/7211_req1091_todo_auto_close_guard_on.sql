-- 7211 (REQ-1091): the guard goes on after every older migration has added its To do types: the types that older
-- migrations (6680, 6697, 6715, 7170) added without a rule get one here, then a new type cannot be added without one.
update task_rules set auto_close = case
    when queue = 'finance' or task_type ~ '(refund|payout|deposit|release|charge|payment|money|dispute|ticket|toll|claim|invoice|statement|bank|late_return|live_rental|account_deletion|incident|etransfer|insurer_end|payroll|card_fee)'
      then 'person' else 'expires' end
 where auto_close is null;
update task_rules set auto_close_note = 'Money, a dispute, a document or a live rental: a person decides and closes it'
 where auto_close = 'person' and auto_close_note is null;

alter table task_rules alter column auto_close set not null;
create function app.task_rule_needs_auto_close() returns trigger language plpgsql as $$
begin
  if new.auto_close is null then
    raise exception 'To do type % has no auto-close rule: set auto_close to expires or person (REQ-1091)', new.task_type using errcode = '23514';
  end if;
  if new.auto_close = 'person' and nullif(btrim(coalesce(new.auto_close_note, '')), '') is null then
    raise exception 'To do type % is closed by a person: say why in auto_close_note', new.task_type using errcode = '23514';
  end if;
  return new;
end $$;
create trigger task_rules_auto_close before insert or update on task_rules for each row execute function app.task_rule_needs_auto_close();

