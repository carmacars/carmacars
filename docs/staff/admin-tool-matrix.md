# Admin tools by staff role

REQ-442 (the owner, Nov 5: "Why don't the portals for each staff member match the portal updates we did for admin? ... u should be discovering this on ur own"). Every Admin tool has a decision for each staff role: `yes <page>` (the staff page that gives the role the tool) or `no: <reason>`. `web/src/features/staff/admin-matrix.test.ts` fails when an Admin tool (a page group in `web/src/features/admin/hubs.ts`, or a single page in the Admin menu) has no row, a row has no decision for a role, a `yes` page is not in that role's menu, or a `no` has no reason. A new Admin tool therefore needs its row here in the same change; the same change gives the role its page when the answer is yes (Admin upgrade, staff portal follows).

Roles: CS is Customer service. Decisions come from the staff pages that exist today (`STAFF_HUBS`, `STAFF_SECTIONS`, `STAFF_GROUPS`). A `no` is a proposal for the owner to confirm or turn into a `yes`.

| Admin tool | CS | Fleet | Finance | Sales | Field work |
| --- | --- | --- | --- | --- | --- |
| payments | no: payments are Finance work; a booking shows its own payments | no: not Fleet work | yes /staff/money | no: not Sales work | no: not field work |
| deposits | no: the release decision is Fleet then Finance | yes /staff/deposit-reviews | yes /staff/deposit-reviews | no: not Sales work | no: not field work |
| owner-money | no: owner statements and payouts are Finance work | no: not Fleet work | yes /staff/owner-money | no: not Sales work | no: not field work |
| insurers | no: insurer billing is Finance work | no: not Fleet work | yes /staff/insurance-replacements | no: not Sales work | no: not field work |
| company | no: company money is Admin and Finance | yes /staff/expenses | yes /staff/finance | yes /staff/my-sales | no: pay is shown on the person's own pages |
| problems | no: damage and claims are decided by Admin | yes /staff/checks | no: claims are decided by Admin | no: not Sales work | no: the job's damage photos go to Fleet |
| /admin/messages | yes /staff/messages | yes /staff/messages | yes /staff/messages | yes /staff/messages | yes /staff/messages |
| logs | no: logs of changes and data access are Admin only | no: Admin only | no: Admin only | no: Admin only | no: Admin only |
| renters | yes /staff/renters | yes /staff/renters | yes /staff/renters | no: Sales works leads and quotes, not renter records | no: a job shows the renter's name and mobile |
| leads | yes /staff/sales-leads | no: not Fleet work | no: not Finance work | yes /staff/sales-leads | no: not field work |
| vehicles | yes /staff/cars | yes /staff/cars | yes /staff/cars | yes /staff/cars | no: a job shows its car |
| visits | yes /staff/check-ins | yes /staff/check-ins | no: not Finance work | no: not Sales work | yes /staff/field/check-ins |
| listings | yes /staff/listings | yes /staff/listings | no: not Finance work | no: not Sales work | no: not field work |
| owners | yes /staff/owners | yes /staff/owners | no: not Finance work | yes /staff/my-owner-leads | no: not field work |
| partners | no: partners and investors are Admin and Finance | no: not Fleet work | yes /staff/partners | no: not Sales work | no: not field work |
| team | yes /staff/schedule | yes /staff/schedule | yes /staff/timesheet | yes /staff/schedule | yes /staff/field/shifts |
| meetings | yes /staff/academy | yes /staff/academy | yes /staff/academy | yes /staff/academy | yes /staff/academy |
| portals | no: view as is Admin only | no: view as is Admin only | no: view as is Admin only | no: view as is Admin only | no: view as is Admin only |
| health | yes /staff/bug-reports | yes /staff/bug-reports | yes /staff/bug-reports | yes /staff/bug-reports | no: field staff report a problem from the app's button |
| ads | no: not CS work | no: not Fleet work | no: not Finance work | yes /staff/marketing | no: not field work |
| channels | no: not CS work | no: not Fleet work | no: not Finance work | yes /staff/marketing | no: not field work |
| /admin | yes /staff | yes /staff | yes /staff | yes /staff | yes /staff/field |
| /admin/overview | yes /staff/today | yes /staff/today | yes /staff/today | yes /staff/today | yes /staff/field |
| /admin/tasks | no: Admin hands out tasks, each person sees theirs on To do | no: Admin hands out tasks, each person sees theirs on To do | no: Admin hands out tasks, each person sees theirs on To do | no: Admin hands out tasks, each person sees theirs on To do | no: Admin hands out tasks, each person sees theirs on To do |
| /admin/visitors | yes /staff/visitors | no: not Fleet work | no: not Finance work | yes /staff/visitors | no: not field work |
| /admin/bookings | yes /staff/bookings | yes /staff/bookings | yes /staff/bookings | yes /staff/bookings | no: a job shows its booking |
| /admin/handovers | yes /staff/handovers | yes /staff/handovers | no: not Finance work | yes /staff/handovers | no: a job opens its own check-in or check-out |
| /admin/requests | yes /staff/requests | no: not Fleet work | no: not Finance work | yes /staff/requests | no: not field work |
| /admin/calendar | yes /staff/calendar | yes /staff/calendar | yes /staff/calendar | yes /staff/calendar | no: field staff see their own jobs |
| /admin/reviews | yes /staff/review-requests | yes /staff/reviews | no: not Finance work | no: not Sales work | no: not field work |
| /admin/field-jobs | no: not CS work | yes /staff/fleet | no: not Finance work | no: not Sales work | yes /staff/field |
| /admin/maintenance | no: not CS work | yes /staff/maintenance | yes /staff/maintenance | no: not Sales work | no: not field work |
| /admin/marketing/marketplace | no: not CS work | no: not Fleet work | no: not Finance work | yes /staff/marketing | no: not field work |
| /admin/marketing/recruit | no: not CS work | no: not Fleet work | no: not Finance work | yes /staff/recruits | no: not field work |
| /admin/tolls | no: tolls are matched by Finance | no: not Fleet work | yes /staff/tolls | no: not Sales work | no: not field work |
| /admin/settings | no: Admin only | no: Admin only | no: Admin only | no: Admin only | no: Admin only |
| /admin/company-documents | no: Admin only | no: Admin only | no: Admin only | no: Admin only | no: Admin only |
