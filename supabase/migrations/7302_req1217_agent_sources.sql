-- REQ-1217 (Dec 18 2026): 7296 (REQ-1219) re-made agent_escalations_source_check with the sources it knew ('todo' added),
-- which on a database built in order drops the sources 7293 and 7294 added (inbox, routine, whatsapp). One list of every source.
-- SCHEMA_MARKER 7302.
alter table agent_escalations drop constraint if exists agent_escalations_source_check;
alter table agent_escalations add constraint agent_escalations_source_check
  check (source in ('chat', 'auto_reply', 'staff', 'undo', 'inbox', 'todo', 'routine', 'whatsapp'));
