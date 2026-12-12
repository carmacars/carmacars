-- 6554 (REQ-476, owner Nov 8 2026: "My budget is $50 per month."): the daily photo budget is US$1.60, so a month of
-- full days stays under US$50. The live setting was US$10 a day (US$300 a month); the Dec 12 live audit caught it.
-- Photo work runs on the flat Gemini subscription in Chrome (REQ-743), so this cap only bounds the metered path.
alter table program_settings alter column photo_daily_budget_microusd set default 1600000;
update program_settings set photo_daily_budget_microusd = 1600000 where photo_daily_budget_microusd > 1600000;
comment on column program_settings.photo_daily_budget_microusd is 'Listing photos: metered image spend allowed a day, in micro USD (6554: 1,600,000 = US$1.60, under the owner''s US$50 a month, REQ-476).';
