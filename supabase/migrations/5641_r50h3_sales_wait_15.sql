-- 5641 (R50 hotfix 3). REQ-349, REQ-016 (owner, Nov 29 13:41: "a", salaried staff first for 15 minutes, then Sales):
-- the wait before a website request opens to Sales is 15 minutes. 3462 had set the default to 30. The setting stays editable.
alter table program_settings alter column request_sales_after_minutes set default 15;
update program_settings set request_sales_after_minutes = 15 where request_sales_after_minutes = 30;
