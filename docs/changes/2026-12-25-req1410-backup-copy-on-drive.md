# A second copy of the backups, on the company's Google Drive

REQ-1410. Migration 7780. Off the server the backups were only on Cloudflare R2.

- Admin > Self-healing has a card "Backup copy on Google Drive": connected or not, the last copy, and one button.
- Once connected, the server makes a fresh database backup every night and sends it to the Drive with the uploaded files (only what is new or changed). Everything is encrypted on the server first. No key is uploaded and the folder is not shared.
- Each night the database copy and 3 files are fetched back and compared. Site health has its own line for it: it fails 48 hours after connecting without a first copy, later after 42 hours without a good one.
- The website asks Google only for the files it makes itself. It refuses any Google account but rent@carmacars.ca.
- New vps-ops actions: `drive-backup-run` and `drive-backup-restore-test`. How it works and how to restore: docs/backups.md.

## Guides
- `admin/email-backups-and-site-health`: the Backups list says where the second copy goes and how to connect it.

## For Admin
- The backups can now have a second, encrypted copy on the company's Google Drive. Open Self-healing, press Connect Google Drive and allow it once, signed in to Google as rent@.
