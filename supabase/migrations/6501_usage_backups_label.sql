-- REQ-992: the R2 usage line is the backup bucket (database backups plus the encrypted nightly copy of the uploaded
-- files). The photos and documents themselves live on the server (Supabase Storage). Only the label changes.
update usage_services
   set label = 'Backups (Cloudflare R2)',
       measured_by = 'Cloudflare''s analytics (r2StorageAdaptiveGroups), reported by the usage workflow. The bucket holds the database backups and the encrypted nightly copy of the uploaded files; the files themselves are on the server.'
 where service = 'r2_storage';
