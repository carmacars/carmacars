-- REQ-1231 (the owner Dec 26): "all of those cities for ticket searching, you can use their online tool". Richmond Hill's page takes a
-- plate alone (21 cars searched there Dec 26). 7829 had only seen its waiting page and told the agent to stop there.
update program_settings s set deposit_review_ticket_places = (
  select jsonb_agg(case when x.pl ->> 'key' = 'richmond_hill' then x.pl || '{"lookup": "plate", "lookup_note": "One box takes the plate alone, no ticket number (used Dec 26). \"Just a moment\" opens by itself within 10 seconds; a box to tick or a puzzle is a robot check: record blocked, never pass it. After three plates open the page again. \"Error Searching For Ticket\" is no answer: open the page again and search that plate again. Only \"No Tickets Found\" with that plate in the box is none_found."}'::jsonb else x.pl end order by x.o)
    from jsonb_array_elements(s.deposit_review_ticket_places) with ordinality x(pl, o))
 where jsonb_typeof(s.deposit_review_ticket_places) = 'array' and jsonb_array_length(s.deposit_review_ticket_places) > 0;
