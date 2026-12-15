-- 7180 (REQ-836, REQ-831, Dec 14): the server's own AI model (carmacars-llm) is gone: site AI runs on the API (REQ-836) and
-- live chat on plain code (REQ-835). Nothing reports llm_busy any more, so the heal playbook that restarted the model is
-- switched off (kept for its run history; the heal agent no longer has the restart_llm step, infra/vps/bin/heal-agent).
update heal_playbooks set enabled = false where key = 'server.llm-busy';
