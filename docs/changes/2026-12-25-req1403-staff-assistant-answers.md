# The staff assistant answers everyday questions (REQ-1403)

The assistant understands the questions staff ask most in plain code (pickups, returns, a booking number, what is out, overdue or free, money owed, leads, who works, how something is done) and answers them from live data. For anything else the model looks facts up, up to three times, and answers in words. A number that is not in what was read is never shown. Each role sees only what its own portal shows.

Migration 7762: table `assistant_questions` (each question and whether it had an answer, 90 days, Admins only), functions `app.assistant_look` and `app.assistant_log`, both through the door. Links in the assistant's cards for staff now open the staff pages (they pointed to an address that does not exist).

Migration 7763: cards that change a booking's return, answer a renter, add a note or close a task, each through its screen's own function. The steps of a card are answered at the top of the door: under about 390 nested functions, Confirm failed with "stack depth limit exceeded" for publishing a car, setting rates, sending a payment link and confirming a toll.

## Guides
`admin/assistant` and `va/assistant`: what it can answer and do, with new examples. `field/my-jobs`: the assistant for field staff.

## For Admin
- Ask the assistant in your own words: "Who is picking up tomorrow?", "CC-10991", "Which black SUV is free this weekend?", "Who owes us money?". It answers in words with the facts under it.
- Ask it "What could you not answer?" to see what staff asked in the last 30 days without an answer.
- It gets everyday work done, each with a card to confirm: "Extend CC-10991 to Jan 5", "Tell the renter of CC-10991 the car is ready", "Note on CC-10991: wants a child seat", "Close the task about the keys".
- Confirm works again for publishing a car, setting rates, sending a payment link and confirming a toll.

## For Staff
- Ask the assistant in your own words: "Who is picking up tomorrow?", "Which cars are overdue?", a booking number, or "How do I extend a rental?". The steps come from your guide.
- It gets work done with a card to confirm: a note on a renter, a finished task and, for customer service and Sales, a new return date or an answer to a renter.

## For Field
- Ask the assistant "What is coming back today?", "What are my shifts?" or how to do something on a job.
