# What staff can ask for, and who hears (REQ-1338)

Each kind was filed in a test database and the notices read from it (Dec 24 2026, migration 7554). "Bell" is the portal bell
with its push. Each answer goes to the person who asked, with the outcome and the reason. `supabase/tests/99_req556_manager_invite_door.sql`
files most kinds and fails when a new `*_requests` table is not listed below.

A new kind that opens a To do for the Admins with `p_created_by` is covered by itself: `app.staff_request_alert` tells the
Admins and `app.staff_request_answered` tells the person who asked.

| Kind | Sent from | Notifies | Decided at | Answer goes to |
|---|---|---|---|---|
| Name change | My profile, site and app | Admins: bell | Settings > Staff, first card (Approve, Decline); To do pop-up | The person: bell (new) |
| Commission change for a team member | Team > Commission (managers) | Admins: bell (new) | Commission requests | The manager: bell (new) |
| Commission on an owner they brought in | Owners (Sales) | Admins: bell (new) | Staff commissions > Owner requests | The salesperson: bell (new) |
| "I sourced this client" | The offer (Sales) | Admins: bell (new) | The booking; Staff commissions > Sourcing claims | The salesperson: bell (new) |
| Show a lead's phone | The lead (Sales) | Admins: bell (new) | The lead; To do pop-up | The salesperson: bell |
| Waive a deposit | The booking, Money | Admins: bell | The booking, Money | The person: bell |
| Override (pickup, return, offer) | The booking (Fleet, Sales) | Admins: urgent bell | The booking; To do pop-up | The person: bell (new) |
| Refund | The booking, Money (Finance) | Admins: bell, digest | The booking, Money; To do pop-up | Finance: bell (new) |
| Deposit release above the limit | The booking, Money (Finance) | Admins: bell, digest | The booking, Money; To do pop-up | Finance: bell (new) |
| Disable a car's tracker | The car (Fleet) | Admins: bell | To do list | Fleet: bell (new) |
| Late return approval | The booking (Fleet) | Admins: bell (new) | The booking | The person: bell (new) |
| Car terms off the standard | The car (CS, Fleet) | Admins: bell (new) | The car | The person: bell (new) |
| Add a car for an owner | Owners > Add car (CS, Fleet) | Admins: bell (new) | The application | The person: bell (new) |
| e-Transfer a renter sent | The booking, Money (Sales) | Finance and Admins: bell | The booking, Money | Sales: bell |
| Money spent (field) | My spending | Finance and Admins: bell | Field spending; Field pay | The person: bell |
| Pay details | My profile | Admins: bell (new) | Settings > Staff, "Pay details to check" (new) | The person: bell (new) |
| Payroll run to approve | Payroll (Finance) | Admins: bell | Field pay | The run's page shows it |
| Expense card | My portal (field) | Issued by itself; Admins hear after 3 failures: bell | Field jobs, Field staff cards | The person: bell when it is ready (new) |
| Cancel a subscription | Expenses | Admins: bell (new) | Expenses, Subscriptions | The person: bell (new) |
| To do for the Admins | Tasks | Admins: bell (new) | To do list | The person: bell (new) |
| Escalate a To do | The To do | Admins: bell, digest | To do list | The person: bell (new) |
| Report about a car: ticket or toll | The field job | Finance: bell (new) | The To do | No answer needed: bell when it is closed (new) |
| Report about a car: lost property | The field job | Customer service: bell (new) | The To do | Bell when it is closed (new) |
| Report about a car: warning light, other | The field job | Fleet: bell (new) | The To do | Bell when it is closed (new) |
| A job with a problem | The field job | Fleet: bell (new) | The To do | Bell when it is closed (new) |
| Swap a shift | My shifts | The colleague: bell | My shifts | The person: bell (new) |
| Give up a shift | My shifts | Admins: urgent bell when nobody can take it; else the field staff offered it | Plan the week | The plan shows it |
| Claim a field shift (Sales) | Shifts | Admins: bell | Shift claims | The person: bell |
| Approve my onboarding | Welcome (sent by itself) | Fleet and Admins: urgent bell | Settings > Staff; Fleet | The person: bell (new) |
| Staff access back | The no access page | Admins: bell | Settings > Staff, Unlock | The person: sign-in works again |
| Resign, or withdraw it | My profile | Admins and Finance: bell, email | Settings > Staff | The person: bell, email |
| Delete my account | My profile | Admins: urgent bell | The person's record | By the Admin who does it |
| Bug report | Report a problem, any page | Blocks work: Admins, urgent bell. Else: the Admins' morning digest | Bug reports | The person: bell |
| Ask an agent | Ask an agent | The agent of that role | The agent | The person: bell |
| Re-shoot of photos | Photo review (Fleet) | The field person: bell (a new job) | The job | The photos arrive in the review |

A queue with no active member (Finance, Fleet, customer service) goes to the Admins. Nobody is told of their own request.

## Tables named `*_requests` that staff do not send

- From customers, owners or partners: `account_deletion_requests` (staff too, above), `booking_change_requests`, `chauffeur_requests`,
  `owner_reward_requests`, `partner_price_requests`, `protection_requests`, `rideshare_doc_requests`.
- From us to a customer, a partner or a signer: `booking_info_requests`, `etransfer_requests`, `payment_requests`, `review_requests`,
  `sign_requests`, `signature_requests`.
- System records: `deleted_booking_requests`, `heal_requests`, `insurer_money_requests`, `vehicle_catalog_import_requests`.
- Staff send these, in the table above: `commission_requests`, `deposit_waive_requests`, `name_change_requests`, `owner_recruit_requests`,
  `staff_restore_requests`.

## Not in the product

Staff cannot send these today, so there is nothing to notify: time off, supplies, a pay advance or a pay question, a car for
themselves, a discount to approve. A To do for the Admins covers them.
