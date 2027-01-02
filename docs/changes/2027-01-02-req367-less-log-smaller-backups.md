# REQ-367: less database log, smaller new backups

Measured January 2, 2027: the backup bucket holds 40.7 GB and the log grows about 0.95 GB a day (2.85 GB in December).

- 8038: the sitemap lists, made again every half hour, touch only the rows that changed. Before, every run locked every row, 1.9 million a day, and each lock went to the log. The lists stay the same.
- The database's checkpoint comes every 60 minutes instead of 15 (`infra/vps/supabase/docker-compose.yml`): 28% fewer whole pages in the log. At most 5 minutes of changes can be lost, as before. It starts when the database container is next made again with this file (vps-ops `reboot`).
- New nightly database copies are packed with zstd instead of gzip, about 15% smaller. Old copies stay readable.
- The nightly copy of uploaded files leaves out the test reports (`deploy-reports`). Those copied before stay. It starts when bin/ is next installed (vps-ops `reboot` or `apply-storage-backup`).
- vps-ops `backup-report` also shows what fills the log and the disk, by table.

No existing backup or file is removed by this change, and no retention rule changed.

## Guides
No guide change: no screen changed.
