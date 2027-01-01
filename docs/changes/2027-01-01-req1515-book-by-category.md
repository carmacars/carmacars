# REQ-1515: book by type, we pick the car

A renter can pick a type of car (economy sedan, SUV, 7-seat SUV, pickup, van, luxury sedan, luxury SUV, convertible, coupe, exotic) and dates, and sees the price before sending. The site picks the cheapest free car of that type: one of our own first, a 01 Motors car only when ours are all booked. A sample car is never picked, and a type with no car says so.

If the car is taken or lost before it is paid, the site moves the request to another car of the type at the same price and sends a new offer. A daily check raises one To do when a type has no car left.

Migration 7920: `app.car_types`, `public.car_type_prices`, `app.car_type_move`, `app.car_type_keep`, `app.car_type_check`.

## Guides
- `renter/find-a-car-and-send-a-request`: let us pick the car.
- `va/customer-service`: what "Booked by type" means on a request.

## For Renters
- Pick a type of car, such as an economy sedan or an SUV, and we pick the car. You see the price first.

## For Admin
- Renters can book by type of car. The request says "Booked by type". If its car is taken, the site moves them to a similar one at the same price.
- A new To do says when a type has no car left to offer.

## For Sales
- A request can say "Booked by type": the site picked the car. Change it only to a similar car at the same price.

## For Customer service
- A renter who only wants "a sedan" or "an SUV" can pick a type on the Cars page, and the site picks the car.
