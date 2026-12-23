# Renter IDs are checked and approved within minutes (REQ-1282)

The owner (Dec 22): "make sure the agents are approving IDs". A renter's ID was approved on Dec 12, a new selfie sent 13 seconds later put it back to pending, and it waited 10 days, to the pickup.

- Every licence and selfie is checked within minutes of the last photo, in the name of the customer service agent. It is approved only when the number is the same on both sides, the name and date of birth are the driver's, the licence is valid past the return, every other licence check passes and the selfie is clearly the person on the licence.
- Nothing is approved before the face comparison is proven on the site's own past IDs: at least 60 licences put next to another person's selfie, with none called the same person. Until then every ID waits for a person. One such mistake stops the approvals.
- Anything else goes to a person: the To do "identity documents or coverage proof to review" says why. The check never rejects an ID and never decides a proof of coverage.
- A new photo is checked again by itself.
- An ID still waiting from 2 hours before the pickup sends an urgent alert every 10 minutes until someone takes the To do.
- Claude's connector gets review_document for an Admin: approve or reject one uploaded document. Agents cannot use it.
- Switch: Admin > Agents, the customer service agent. Off: every ID waits for a person.

## Guides
- `va/customer-service`: "Check renter documents" says clear IDs are approved for you and what a person still reviews.

## For Admin
- Clear renter IDs are approved within minutes, once the check has proven itself on past IDs. Doubtful ones wait for a person, and the To do says why.
- An ID still waiting 2 hours before a pickup alerts you every 10 minutes until someone takes it.

## For staff
- Once the check has proven itself, clear licences and selfies are approved for you. Review the ones left in To do: each says what to look at.

## For renters
- Your licence and selfie are usually reviewed within minutes.
