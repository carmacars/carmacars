-- 6800 (REQ-1148, Dec 14): the role agents' academy run (agents.yml academy) failed two sections for every role, and a
-- person can trip on them the same way.
-- 1. "How often is payroll?" (finance and admin): 6681 turned the option "Every two weeks" into "Monthly, on the 10th",
--    so two options ("Monthly, on the 10th" and "Once a month") were right and only "Once a month" scored. One monthly
--    option now, and "Every two weeks" is back as the wrong one.
-- 2. "Sounds, many tabs and the visitor pulse" (every path): the lessons did not teach two answers of the quiz: no sound
--    for your own lead or reply, and a hidden tab closes its live connection and opens it again when shown ("does no work"
--    read as "nothing happens"). The lessons now say both.
-- SCHEMA_MARKER 6800.
update academy_questions set options = '["Every week", "Every two weeks", "Once a month, ready on the 10th", "Once a year"]'::jsonb,
       answer = 2, explain = 'Once a month: ready on the 10th for the month before.', updated_at = now()
 where section_id = (select id from academy_sections where slug = 'new-r35-finance-statements-payroll') and sort = 4;

update academy_lessons set scenes = '[{"caption": "Four sounds", "say": "An open tab plays two quick notes for a customer chat message, three notes up for a new lead, two notes down for a notification and one soft note for a new visitor. They start after your first click or key press on the page. You never hear a sound for your own lead, your own reply or something you did yourself.", "visual": {"kind": "list", "heading": "The four sounds", "items": ["Chat: two quick notes", "Lead: three notes up", "Notification: two notes down", "Visitor: one soft note", "Never for your own actions"]}}, {"caption": "Mute", "say": "The speaker button in the header turns every sound on or off. Alerts, Settings, Sounds in this browser turns each kind on or off. The choice stays in this browser.", "visual": {"kind": "rule", "heading": "Your control", "text": "Speaker button in the header, or Alerts > Settings > Sounds in this browser."}}]'::jsonb,
       updated_at = now()
 where section_id = (select id from academy_sections where slug = 'r782-sounds-tabs') and sort = 1;

update academy_lessons set scenes = '[{"caption": "Tabs are fine", "say": "Keep as many tabs as you need. A tab you are not looking at does no work: after a minute hidden its live connection closes, and it opens again and updates when you show the tab.", "visual": {"kind": "steps", "heading": "Working with many tabs", "items": ["Hidden a minute: live connection closes", "Show it: it opens again and updates", "One phone per browser"]}}, {"caption": "The visitor pulse", "say": "Your home shows people on the site now and over recent days and weeks, and their cities. It never shows a name, a page or a car. It counts a browser once and leaves out bots and staff.", "visual": {"kind": "rule", "heading": "The pulse", "text": "Totals and cities only, never a person."}}]'::jsonb,
       updated_at = now()
 where section_id = (select id from academy_sections where slug = 'r782-sounds-tabs') and sort = 2;
