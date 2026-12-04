# Shareholder agreement: draft text (REQ-310)

Status: **draft for the two shareholders**. Not legal advice and not signed. Every term below comes from the owner's own
recorded answers (REQ-092 and REQ-310 in the requirements file). Every term he has not answered is a blank marked
**[BLANK: ...]** for him to fill. Nothing here is invented: where the owner gave no rule, the clause says so and stops.

Where it goes: the company document kind `shareholder_agreement` in Admin > Company documents (two signers, Admins only;
migrations 5060 to 5062, `supabase/tests/99_r50_company_documents.sql`). After the blanks are filled and a lawyer has read
it, an Admin uploads the final PDF there and both shareholders sign it.

Terms used: "Corporation" is 18122211 Canada Inc., which operates CarmaCars. "Shareholder 1" and "Shareholder 2" are
the two holding companies, each owned by one of the two partners. "Partner 1" and "Partner 2" are those two people.

## Source of each term

| Term | Owner's recorded words (short) | Where |
| --- | --- | --- |
| The Corporation is 18122211 Canada Inc. | "CarmaCars.ca is 18122211 Canada Inc." | REQ-092 |
| 50% each, each under his own corporation | "My 50% shares should be under my own corp and [the partner]'s 50% shares should be under his own corp" | REQ-092 |
| Equal workload, investment, ownership, withdrawals | "share all workload, invest equally, own equally and withdraw in equal amounts" | REQ-092 |
| Personal car 90 to 10 | A shareholder's personally owned car: 10% to the Corporation, 90% to that shareholder | REQ-092 |
| Cohosted car | Revenue goes to the Corporation, then the owner share is paid out | REQ-092 |
| Company costs on shareholder cars | They pay the Corporation's monthly insurance and trackers, and first and last upfront | REQ-092 |
| 90% of deposit amounts kept | Amounts kept from deposits on shareholder cars split 90% to the shareholder | REQ-296 note, Nov 17 |
| No selling the other's personal car | "he cant sell my cars and i cant sell his" | REQ-310 |
| Corporation cars need both | "the cars that are owned by the corp we must both agree to sell" | REQ-310 |
| Shareholder cars sit under only the two shareholder owner accounts | "The only 2 owners accounts for shareholder cars are [the partner]'s and mine" | REQ-482 |

## Text

### 1. Parties and the Corporation

1.1 This agreement is made on **[BLANK: date]** between **[BLANK: Shareholder 1 holding company, full legal name]**
("Shareholder 1"), **[BLANK: Shareholder 2 holding company, full legal name]** ("Shareholder 2"), and 18122211 Canada Inc.
(the "Corporation").

1.2 The Corporation operates the car rental business trading as CarmaCars.

1.3 Partner 1 is **[BLANK: name of the person who owns Shareholder 1]** and Partner 2 is **[BLANK: name of the person
who owns Shareholder 2]**. [BLANK: whether each partner also signs personally as guarantor of his holding company.]

### 2. Shares

2.1 Shareholder 1 holds 50% of the shares of the Corporation and Shareholder 2 holds 50%. Each holds them through its own
holding company, not in the partner's own name.

2.2 [BLANK: share classes, number of shares, and the register of who holds which. Not yet answered.]

### 3. Investment

3.1 The shareholders invest equally. The amount each invests is **[BLANK: amount each, and the date due]**.

3.2 [BLANK: whether more money is called later, by what vote, and what happens if one shareholder does not pay. Not yet
answered.]

### 4. Work

4.1 The partners share all workload. [BLANK: how the work is divided by area, if at all.]

### 5. Money out

5.1 The shareholders withdraw equal amounts. [BLANK: when, how often, and from what funds.]

5.2 Spending limit: neither partner may spend more than **[BLANK: amount]** of the Corporation's money on one item or in
one month without the other's written consent. [BLANK: the owner has not given a limit.]

### 6. Cars owned by a partner personally (personal cars)

6.1 A car owned by a partner or by his holding company, and not by the Corporation, is a "personal car". Each partner's
personal cars are listed in Schedule A. Schedule A is **[BLANK: list each car by year, make and model only here; the
registration details stay in the Corporation's records, not in this text]**.

6.2 **Neither partner may sell, transfer, lend as security or otherwise dispose of the other partner's personal car, and
neither partner may authorise anyone else to.** This holds even if the personal car is listed on the CarmaCars site or
managed by the Corporation. Only the partner who owns the personal car may sell it.

6.3 A personal car listed with CarmaCars earns on the split of the owner's agreement: 10% to the Corporation and 90% to
its owner, with the Corporation's monthly insurance and tracker costs and the first and last month paid upfront. Deposit
amounts kept on it split 90% to its owner. [BLANK: whether the 10% share changes if the car is cohosted rather than
managed, in writing for each car, as the owner has said cohosted revenue goes to the Corporation first.]

6.4 Shareholder-owned cars sit only under the two shareholder owner accounts in the platform.

### 7. Cars owned by the Corporation (joint-sale clause)

7.1 A car owned by the Corporation is a "Corporation car".

7.2 **A Corporation car is sold, transferred, pledged or otherwise disposed of only if both shareholders agree in writing.
The agreement of one shareholder is not enough, whatever the price and whether or not the car is listed for rent.**

7.3 [BLANK: how a disagreement is settled (a buy-sell offer, a mediator, a court). The owner has not answered. Nothing is
decided here.]

### 8. Other decisions

8.1 [BLANK: which other decisions need both shareholders (new debt, new shareholders, selling the business, hiring a
manager). The owner has named only the two clauses above.]

### 9. Leaving, death, sale of shares

9.1 [BLANK: the owner has not given terms for a shareholder leaving, dying, becoming unable to act, or selling shares,
including first refusal and valuation.]

### 10. Records, notices and law

10.1 Notices go to: Shareholder 1 at **[BLANK: address]**; Shareholder 2 at **[BLANK: address]**; the Corporation at
**[BLANK: address]**.

10.2 [BLANK: governing law and where disputes are heard. Ontario is the law used in the Corporation's other documents, but
the owner has not confirmed it for this agreement.]

10.3 Each shareholder signs by drawing his signature and typing his full name in Admin > Company documents. The audit
page of the signed copy records the time, device and place.

## Blanks the owner must fill (count: 17)

1. Date. 2. Holding company 1 name. 3. Holding company 2 name. 4. Partner 1 name. 5. Partner 2 name. 6. Personal
guarantee yes or no. 7. Share classes and register. 8. Amount each invests and due date. 9. Later calls for money and
non-payment. 10. Work division. 11. Withdrawal timing and funds. 12. Spending limit. 13. Schedule A cars. 14. Cohosted
split detail. 15. Disagreement settlement. 16. Other joint decisions. 17. Exit terms; and the three notice addresses and
the governing law (counted with 10.1 and 10.2).

## Admin To do and alerts

The REQ also asks that Admin To do and alerts hold no stale shareholder items. That is a database check, not a document
change; it is listed in the change note `docs/changes/2026-12-04-tw6jrh-w6.md` as open for the owner's review.
