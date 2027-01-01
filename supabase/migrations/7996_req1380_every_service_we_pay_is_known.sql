-- REQ-1380 (Jan 1 2027): AWS moved its billing mail from amazonaws.com to aws.com (invoicing@, payment@), so its statement waited on
-- Unmatched as if a person had written, and a declined payment would have made no To do. Every service we pay (docs/owner/services.md)
-- was compared with the list: these four were missing. A phone company whose domain is also its customers' mailbox is never added.
insert into email_senders (pattern, name, kind)
select v.pattern, v.name, 'service'
  from (values ('aws.com', 'AWS'), ('anthropic.com', 'Anthropic'), ('telnyx.com', 'Telnyx'), ('resend.com', 'Resend')) v(pattern, name)
 where not exists (select 1 from email_senders s where s.pattern = v.pattern);

-- what waited on Unmatched from them files itself now, by the same rule as new mail
do $$
declare r record;
begin
  for r in select e.id from app.inbound_unmatched(now() - interval '14 days') e
            where (app.email_sender_known(e.from_address)).pattern in ('aws.com', 'anthropic.com', 'telnyx.com', 'resend.com') loop
    update inbound_emails set automated = true where id = r.id;
    perform app.inbound_email_file(r.id);
  end loop;
  perform app.email_unmatched_sync();
end $$;
