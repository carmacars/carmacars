# REQ-1348: cancel or unassign a field job from the Admin connector

The connector could give a field job to a person, but not take it off them or cancel it. It has two new tools: cancel_field_job (the reason is required) and unassign_field_job (they are told only when asked to, as on the Field jobs screen). The preview names the job, its booking, its time, who holds it now and who is told. A job that is done, cancelled or started is refused in plain words. The Fleet agent may use both. Migration 7553.

## Guides
No guide change: no screen changed.

## For admins
- Claude can cancel a field job or take it off a person. It shows the job, who holds it and who is told, and waits for your yes.
