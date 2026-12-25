# Car owners get through onboarding without a salesperson (REQ-1374)

One list of steps feeds the owner's pages, emails, automatic answers and the agents.

- Home and the car's page show one card: what to do now, why, how long it takes, what to bring and what comes after. The second and third step cards are gone. While we set the terms, the card offers what the owner can already do (complete the profile, sign the main agreement).
- A step that waits on the owner is reminded after 2, 5 and 10 days, between 9 am and 6 pm, one email a day (Program settings owner_step_reminder_days). A To do for a person is raised only after the last reminder, and says what is done. A step that waits on us raises one as soon as it is later than promised; so does a Turo-only application with no answer after 1 business day.
- Messages and email answer common owner questions from web/src/features/owner-help/answers.json, and "what is next" with the owner's own step. Money owed, problems and anything unclear go to a person. No automatic answer within 2 hours of a person's reply, at most 5 a day.
- Owners who never rented are out of the renter marketing audience.
- The connector has a new read, owner_next_step, for the agents.
- A car with no tracker fee has no tracker line in the agreement email.

## Guides
`owner/home-and-your-vehicles`, `admin/owners-and-onboarding` and `va/sales` (published by migration 7709).

## For Owner
- Home now shows one card with the one thing to do for your car, why, and how long it takes.
- Ask a question in Messages: common ones are answered at once, and a person answers the rest.
## For Admin
- Owners are reminded of their next step by themselves after 2, 5 and 10 days.
- You get an owner To do only when we are late, or when the owner did not act after every reminder.
## For Sales
- The site reminds owners and answers their common questions. You get a To do only after the last reminder, with what is already done.
