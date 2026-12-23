-- 7238 (REQ-1215): the exact names of the two partner WhatsApp groups, read from the CarmaCars WhatsApp Business chat list
-- (Dec 18 2026), so the owner does not have to type them. 01 Motors' booking cards are posted in "RENTAL CHAT" (his screenshot,
-- Dec 16). Only fills an empty name: Admin > Partners > Edit changes it.
update partners set whatsapp_group_name = 'RENTAL CHAT' where business_name = '01 Motors' and whatsapp_group_name is null;
update partners set whatsapp_group_name = 'CarmaCars x Sauga City Rentals' where business_name = 'Sauga City Rentals' and whatsapp_group_name is null;
