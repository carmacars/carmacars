# REQ-1534, REQ-1542: owners and staff are greeted on the major holidays by themselves

On the ten holidays with approved words (next: Family Day, February 15, 2027), every current owner and active staff member gets one short greeting.

- An owner with a WhatsApp group is greeted there. Set the group's exact name once (connector: update_owner, whatsapp_group_name). When WhatsApp is not linked by 3 pm that day, it goes by email. An owner without a group gets nothing until emails to owners are switched on (holiday_greeting_settings.email_owners).
- Staff get it by email. The holiday points are named only to somebody who has them.
- An owner who also rents gets this greeting, not the one with a code.

## Guides
- `admin/advertising-and-owner-recruitment`: one sentence on owners and staff.

## For admins
- On ten major holidays, owners are greeted in their own WhatsApp group, and staff by email, with their holiday points and no code.
