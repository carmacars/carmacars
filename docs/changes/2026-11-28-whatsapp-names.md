# WhatsApp group names (5240)

The owner, Nov 28 10:40: "The website has the old WhatsApp group chat names in it." REQ-142 in `docs/owner/requirements.md`.

The real group names live only in WhatsApp, so the site names the groups "the Team group" (all staff) and "the Sales group" and never by the old names.

- Migration 5240 replaces the current definition of every function that built an old name (`app.staff_group_list`, `app.staff_groups`, `app.staff_team_groups`, `app.staff_waiting_on`, `app.hire_onboard_pre1067`), the email subject of `staff_team_group`, and the stored guide chapters, academy lessons and academy questions that named a group.
- The staff funnel card (`web/src/features/staff-onboarding/FunnelCard.tsx`), the emails `staff_team_group` and `applicant_hired`, and the guide content (`docs/guides/content`) use the new words.

Tests: `supabase/tests/99_whatsapp_group_names.sql`; `web/src/features/staff-onboarding/model.test.ts`; `web/src/features/academy/gate.test.ts`.

## Guides

`va/start-here`, `va/your-workday`, `field/start-here`, `admin/people-and-access` (the group names in the first-day step, the work chats rule and the Sales group note; edited in 5240).
