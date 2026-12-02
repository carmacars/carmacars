-- 5490: reverse the mistaken write-off of insurer invoice INS-5007 (owner, Dec 2 12:35: "do it manually rn for me, the
-- write off reverse and resend through the system"). It was written off in full at 12:03 with the reason OVERRIDE right
-- after the adjuster approved $3,061.17, which locked the invoice so no corrected version could be sent. This puts it
-- back to sent with nothing written off; the corrected version (30 days at $86.30 plus VLF $4.00 a day) is then edited
-- and sent through the connector. Data only; runs once and only while that invoice is still written off.
update insurer_invoices
   set status = 'sent', written_off_cents = 0, written_off_reason = null
 where id = '964fceb8-44c1-4e91-af63-b95cd2a3732a'
   and status = 'written_off';
