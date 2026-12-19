-- REQ-309 (every Academy section has at least one visual with alt text). REQ-1223 (Dec 19): the Dec 19 live audit failed
-- because 7213 added the section "Your expense card" (REQ-1129) with visuals but no alt text. The first visual gets one.
update academy_lessons l
   set scenes = jsonb_set(l.scenes, '{0,visual,alt}',
         to_jsonb('Get the card: Open Today, then press Get an expense card, then type your date of birth and address.'::text))
  from academy_sections s
 where s.id = l.section_id and s.slug = 'r1129-field-expense-card'
   and l.scenes -> 0 -> 'visual' is not null and not (l.scenes::text like '%"alt"%');
