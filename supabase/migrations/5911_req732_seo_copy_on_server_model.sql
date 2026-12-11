-- REQ-732: the search copy (car pages, landing pages, guides) is written by the website with the server's own model, not by
-- the daily Claude session. The website's writer was off by default (0133); it is on now. The pages the Claude batch already
-- wrote keep their text (source claude-batch comes before the website's own, as before).
alter table program_settings alter column seo_ai_writer_enabled set default true;
update program_settings set seo_ai_writer_enabled = true;
