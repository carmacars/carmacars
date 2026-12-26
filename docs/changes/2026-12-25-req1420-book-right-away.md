# REQ-1420: "Book right away" is the final step of a request

- The page after a request opens with "Final step: Book right away", what is left and one button, on the website and in the app. The page it opens takes the address, the mobile number, the licence and the selfie together.
- 7790: the last photo or an approved licence turns the request into an offer by itself. Before, a person had to approve the selfie first, so a first-time renter never got there. `app.request_instant_path` says what is left, and "no" when a person must answer; every screen, the email and the text read it.
- A signed-in renter with an open request sees it as a pop-up, at most once a day for a request, and as the next step.
- The request form says it before the renter sends. Skipping it still sends the request.

## Guides
`renter/find-a-car-and-send-a-request` has the final step after a request (Book right away) in place of the licence upload.

## For renters
- **Book right away**: after you send a request, finish your profile and it turns into an offer you can approve, sign and pay. You can skip this step.

## For sales
- A renter who finishes the profile gets the offer by itself when the car is free at the same price. You get an alert.

## For customer service
- A renter who asks how to book faster: open the request and press **Finish and book right away**.
