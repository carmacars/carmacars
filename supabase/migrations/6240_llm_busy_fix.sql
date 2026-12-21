-- REQ-831 (Dec 6): the live chat answered nobody. The server's own model (Ollama, carmacars-llm) refused requests with
-- "503 server busy, maximum pending requests exceeded": its line was full of slow photo and copy jobs (96 h: 3,373 answers of
-- 500, 215 of 503, photo_sort calls waiting up to 41 minutes), so every visitor got "Our team is away".
-- Code (web/src/integrations/ai): a person's call now waits through busy answers and aborts the running background call (which
-- starts again after the person); background work that meets busy answers counts as slow, not as an outage.
-- Self-heal: the heal agent reports llm_busy (3 refused requests in 5 minutes) and runs the new action restart_llm.
insert into heal_actions (key, label, kind, description, sort) values
  ('restart_llm', 'Restart the AI model', 'server', 'The heal agent restarts the server''s own AI model container (it drops the requests waiting in its full line) and waits until it answers.', 175)
on conflict (key) do nothing;

insert into heal_playbooks (key, title, source, match_key, match_pattern, match_state, action, params, priority, max_attempts, cooldown_minutes, verify_minutes, builtin, learned_from) values
  ('server.llm-busy', 'Restart the AI model when it refuses requests as busy', 'server', '^llm_busy$', null, null, 'restart_llm', '{}', 10, 2, 20, 10, true,
   'REQ-831: the live chat got "503 server busy" from the model and no visitor was answered')
on conflict (key) do nothing;
