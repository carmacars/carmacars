-- 8022 (REQ-1564): the two columns that 8023 needs, in a file of their own: 8023 moves work, and pages must not wait for it.

alter table agent_roles add column gone_to text check (gone_to in ('cs', 'sales', 'fleet', 'finance', 'growth')),
  add constraint agent_roles_gone_off check (gone_to is null or not enabled);
comment on column agent_roles.gone_to is 'This agent is gone: its work is with this one (REQ-1564). Null: it works.';
alter table program_settings add column owner_chase_days integer[] not null default '{2,5,10,20,40}'
  check (cardinality(owner_chase_days) <= 8 and array_position(owner_chase_days, null) is null and 1 <= all (owner_chase_days));
comment on column program_settings.owner_chase_days is 'Days after a car owner''s turn began on which the Sales agent follows up (REQ-1564). Empty: no follow-ups.';
select set_config('app.settings_gen', gen_random_uuid()::text, true);
