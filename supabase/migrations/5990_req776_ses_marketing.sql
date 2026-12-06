-- 5990 (REQ-776, owner Dec 5): Resend's free plan is too small for CarmaCars marketing. Marketing email may go through
-- Amazon SES too (the Program setting email_ses_marketing, off since 2600). Resend stays the fallback when SES refuses or is
-- down, within its free daily budget (notify_resend_daily_budget). SES's day (email_ses_daily_max) is now shared by booking
-- mail and marketing; the marketing allowance of the day follows it (app.marketing_daily_max).
update program_settings set email_ses_marketing = true where email_ses_marketing is distinct from true;
