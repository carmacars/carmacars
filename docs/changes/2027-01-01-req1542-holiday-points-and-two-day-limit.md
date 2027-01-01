# REQ-1543 to 1544: holiday points for owners and staff, new holiday lines, two days between marketing emails

Migration 7978.

- Renter holiday emails use the ten lines the owner approved. Good Friday is added.
- On those ten holidays each current owner and active staff member gets the holiday points on a rewards account under their own login. A record that did not exist is created; a record made only for an owner's own bookings now shows the Rewards page.
- get_renter_rewards returns holiday_points_on.
- One address gets at most one marketing email in 48 hours. A campaign waits; any other marketing email waits. The follow-up to somebody who asked for a car does not wait. A warning that a code is ending is not sent inside those 48 hours.

## For admins
- Holiday greetings add the holiday points for owners and staff too, and no address gets two marketing emails within two days.

## For owners
- You now get reward points on major holidays. See them under Rewards.

## For staff
- You now get reward points on major holidays. See them under Rewards.

## Guides
`admin/advertising-and-owner-recruitment`: holiday greetings add points for owners and staff, and the two-day limit.
