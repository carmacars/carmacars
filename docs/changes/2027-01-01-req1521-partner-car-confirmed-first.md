# REQ-1521: a partner's car is confirmed before an agent offers it

The owner, Jan 1: "Yes, check with the partner first". Our calendar does not show a partner's other rentals: on Dec 31 a renter drove in for a car that was gone.

A request for a partner's car now opens one To do for the Admins, one a car and dates: "Is the ... free?", with It's free and It's taken. Until it is answered the database refuses an agent's offer on that car, whatever tool sends it, and the agent tells the renter that we are checking the car for their dates. The answer wakes the Sales agent: free, it sends the offer; taken, it offers one of our own cars. A yes is for that car and those dates: other dates or another car are asked again. An offer that a person sends needs no answer, because that person checked. Nobody writes to the partner by itself. The same refusal covers an agent that moves a booking to such a car or to other dates, or books an open offer.

An accepted offer on a partner's car that was not paid is offered again as "still free" only when somebody confirmed the car. A request that waits for our answer is not followed up as if the renter were silent. A partner's car that is confirmed can be offered for a pickup within 7 days too (an agent was always refused it before). The requests and unpaid offers on such cars that are open at the release each get the same To do. No booking is changed.

## Guides
`admin/requests-offers-and-bookings` (Answer a request with an offer: the To do "Is the (car) free?").

## For Admin
- A request for a partner's car gives you one To do: ask the partner, then press It's free or It's taken. The Sales agent does the rest.

## For Sales
- The Sales agent offers a partner's car only after an Admin has confirmed it for those dates. Your own offer still goes at once: check with the partner before you send it.
