# Database backups and restore

The live database is backed up every night, encrypted, kept 7 nights and the Sundays of 4 weeks,
and a restore of each backup is tested the same night. Free: GitHub Actions minutes and the Supabase Storage space the files take (a few MB each).

## What runs, and where things are

| What | Where |
| --- | --- |
| Workflow | `.github/workflows/backup.yml`: nightly at 07:23 UTC (backup and restore test), Mondays at 13:41 UTC (the weekly check); run by hand from Actions > backup > Run workflow (`backup` or `check`) |
| Scripts | `scripts/backup/backup.sh` (dump, encrypt, upload, keep 30 days), `scripts/backup/restore-test.sh` (download, decrypt, restore into a scratch PostgreSQL, compare every table) |
| What is in a backup | `pg_dump` 17, custom format (zstd since January 2, 2027, gzip before; `pg_restore` 16 or newer reads both), of the schemas `public`, `app`, `auth` (sign-in accounts), `storage` (the file records, not the files) and `supabase_migrations` (the migration history). Taken through the session pooler in one snapshot; every table's row count is read in that same snapshot |
| Files | Storage bucket `backups` (private), `nightly/<UTC stamp>/`: `carmacars-<stamp>.dump.age.part01` (and more parts above 45 MB, the free plan's 50 MB file limit), `manifest.json` (table names, row counts, sizes, checksums, versions; no data), `restore-report.json` (the restore test's result) |
| Encryption | age. The job encrypts to the public key in the vault secret `backup_age_recipient`. Only the private key, vault secret `backup_age_identity`, decrypts. The plain dump never leaves the runner |
| Kept | the last 7 nights and each Sunday of the last 4 weeks (scripts/backup/keep.sh); the others are deleted by the nightly job |
| Results | `job_runs` rows `backup-nightly`, `backup-restore-test` and `backup-check` (a failed row shows on Admin > Today; inserted, never updated, so no email is sent), the run's summary in the Actions tab |
| Secrets | Only the three the deploy already uses: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD` |

**Keep a copy of the private key outside Supabase.** The key is in the vault of the same project the backups protect.
If the project itself were lost, so would the key. Copy it once into the company password manager:
Supabase dashboard > SQL editor:

```sql
select decrypted_secret from vault.decrypted_secrets where name = 'backup_age_identity';
```

Save the line that starts with `AGE-SECRET-KEY-` as "CarmaCars backup key". Never paste it in a chat, email or ticket.

**Uploaded files:** not in the database dump, but `infra/vps/bin/storage-backup` (timer `carmacars-storage-backup`, 06:50 UTC) copies
them every night to the same R2 bucket (`storage/current`, encrypted, incremental; deletions kept 14 days in `storage/trash`). The
Admin Usage line "Backups (Cloudflare R2)" is that whole bucket. Not copied: the stock photos and, since January 2, 2027, the `deploy-reports` bucket (test reports; the
workflows make them again). **Not in the dump:** the vault's secrets (they are encrypted with the project's own key; the deploy's `deploy_*` secrets are entered
again), the scheduled jobs (the deploy schedules them) and the Edge Functions (deployed from this repository).

## The copy on Google Drive (REQ-1410)

A second copy off the server, for the day Cloudflare R2 cannot be reached. `infra/vps/bin/drive-backup` (timer
`carmacars-drive-backup`, 08:40 UTC) does nothing until an Admin presses **Connect Google Drive** (Admin > Self-healing) as
rent@carmacars.ca. The token is in the vault (`google_drive_refresh_token`) and reaches only files this job made.

| On Drive, in "CarmaCars backups" | What | Kept |
| --- | --- | --- |
| `database/<stamp>/` | a fresh database backup by `backup.sh` (age encrypted; `manifest.json` goes up last, so a stamp without one was cut short and never counts) | the last 7 days with a whole copy |
| `files/current/` | the uploaded files, an exact mirror (without the stock photos, as on R2) | as they are now |
| `files/trash/<day>/` | files deleted or replaced on the server that day | 14 days |

- **Encryption:** rclone crypt with the wal-g key (`BACKUP_WALG_KEY` in the company password manager) as the password, before anything
  leaves the server: contents, file names and folder names, so the folder looks like random letters in Drive. The database
  copy is also age encrypted inside. Restoring needs both keys from the password manager: neither is on Drive.
- **Each night:** the server's disk is checked before anything is written (the dump, 3 times its encrypted size and 20 GB to
  spare), then the free space on Drive (what is new plus 2 GB). The copy goes up (8 MB/s in the night, 2 MB/s from 7 am), then the database copy and 3 files at
  random are fetched back and compared. The run is the `job_runs` row `backup-drive`; the state is
  `/opt/carmacars/state/drive-backup.json`. Site health has its own line, "Backup copy on Google Drive": it fails when
  there is no first copy 48 hours after connecting, or later no good copy for 42 hours.
- **What it removes:** only its own old and cut-short copies on Drive, to Drive's bin (Google empties it after 30 days, and it counts as used
  space until then), and its own older copies in `backup/server-copy` (the newest 2 stay). Copies made by hand and everything
  on R2 stay.
- **By hand:** vps-ops `drive-backup-run` (install and run now) and `drive-backup-restore-test` (the newest database copy from
  Drive, restored into a scratch PostgreSQL, every table's count compared).

**Restoring from Drive, with the server and R2 both gone.** On any computer with [rclone](https://rclone.org) and age:

1. Signed in to Google as rent@, download the folder "CarmaCars backups" from Drive (or make an rclone remote for that
   account with `rclone config`, type drive, scope read only) and note where it is, for example `~/drive-copy`.
2. `rclone config`: a new remote `dc` of type **crypt**, its remote `~/drive-copy`, file names **standard**, folder names
   encrypted **true**, the password the wal-g key (choose "type in my own password"), no second password.
3. `rclone lsf -R --files-only --include '/*/manifest.json' dc:database` lists the whole copies: take the newest stamp (one
   without a manifest was cut short). `rclone copy dc:database/<stamp> ./db`, then "Restoring for real" below from
   `cat carmacars-<stamp>.dump.age.part*`. A test only: `scripts/backup/restore-test.sh --dir ./db`.
4. `rclone copy dc:files/current ./storage` gives the uploaded files: they go to `volumes/storage` with the storage
   container stopped.

## The tested restore (every night, and by hand)

`restore-test.sh` does, in order, and fails on any step:

1. downloads the newest folder (or the one named), checks the encrypted file's SHA-256 against the manifest;
2. decrypts with the private key from the vault, checks the dump's SHA-256;
3. starts a scratch PostgreSQL 17 from `initdb`, creates the roles and the `extensions` schema Supabase provides;
4. `pg_restore --no-owner`; errors about objects only Supabase has (its own schemas' extensions, roles, event
   triggers) are expected and counted; an error about a table or its data fails the test;
5. counts every table and compares with the manifest: every table must exist, and with counts from the dump's
   snapshot every count must be equal;
6. reads through the app's own functions (`app.settings()`, `app.today()`, the migrations, the policies).

By hand, on a computer with PostgreSQL 17 and age:

```bash
export SUPABASE_ACCESS_TOKEN=... SUPABASE_PROJECT_REF=...      # or BACKUP_AGE_IDENTITY_FILE=~/carmacars-backup-key.txt
scripts/backup/restore-test.sh --latest --keep                 # prints the scratch database's address at the end
```

## Restoring for real

Decide first what is being restored: the whole database after a loss (below), or a few rows someone deleted (restore
into a scratch database with `--keep`, then copy those rows across by hand with an Admin).

### 1. Get the files and decrypt

From the Supabase dashboard (Storage > `backups` > `nightly` > the date) download every `.part` file and
`manifest.json` into one folder, or use the API as `restore-test.sh` does. Then:

```bash
cat carmacars-<stamp>.dump.age.part* > carmacars.dump.age
sha256sum carmacars.dump.age                                    # = manifest.json encrypted.sha256
age --decrypt --identity carmacars-backup-key.txt --output carmacars.dump carmacars.dump.age
sha256sum carmacars.dump                                        # = manifest.json plain.sha256
```

### 2. Into a new Supabase project

1. Create the project (region Canada Central, the same PostgreSQL major version as `manifest.json` `server_version`).
2. In this repository's GitHub secrets, set `SUPABASE_PROJECT_REF` and `SUPABASE_DB_PASSWORD` to the new project's.
3. Restore the app's schemas, then the sign-in accounts and file records into the tables Supabase already made
   (connection string: dashboard > Connect > Session pooler):

```bash
DB="postgresql://postgres.<ref>:<password>@aws-1-ca-central-1.pooler.supabase.com:5432/postgres"
pg_restore --no-owner --schema=public --schema=app --schema=supabase_migrations --dbname="$DB" carmacars.dump
PGOPTIONS='-c session_replication_role=replica' pg_restore --no-owner --data-only --schema=auth --schema=storage --dbname="$DB" carmacars.dump
```

   Errors that an object "already exists" are expected (the extensions and the `public` schema exist on a new project).
4. Put the vault secrets back (`deploy_stripe_secret_key`, `deploy_stripe_publishable_key`, `deploy_resend_api_key`,
   `deploy_link_signing_key`, `deploy_payout_encryption_key`, `backup_age_recipient`, `backup_age_identity`; the
   deploy makes the others), then run Actions > ci > Run workflow with deploy. It applies only migrations newer than
   the backup, schedules the jobs, deploys the Edge Functions and points the Worker at the new project.
5. Run Actions > verify, then sign in as an Admin and check Admin > Today.

`deploy_payout_encryption_key` must be the old value: the owners' bank account numbers are encrypted with it.

### 3. Into a plain PostgreSQL (anywhere)

`restore-test.sh --dir <folder> --keep` with `BACKUP_AGE_IDENTITY_FILE`, or `RESTORE_PGURL` pointing at your server.

## Proof

The first runs and their results are in `docs/audit/2026-10-14-retest.md` (section "Backups").

## deploy-reports retention

The private bucket `deploy-reports` (verify reports and screenshots, guide screenshots, forms reports) is not a backup.
`scripts/backup/prune-reports.sh`, run by the backup workflow every night, keeps verify runs 3 days, the newest
`guides/<date>` and the newest 3 forms runs, and lists everything it keeps and removes. It removes only when
`PRUNE_REPORTS` is `'1'` in `.github/workflows/backup.yml`, or by hand with the `prune_now` input
(docs/changes/2026-10-21-cpu-and-storage.md).


## When the nightly backup runs (REQ-725, December 4, 2026)

`vps-backup.yml` is scheduled at 07:23 UTC and again at 01:23, 13:23 and 19:23 UTC. GitHub delays scheduled runs by
hours on busy days and sometimes drops one (December 1 and December 4, 2026: no run, and the site check "No good
backup for more than 30 hours"). At each time the gate job reads the last good `backup-nightly` run; the backup and its
restore test run only when that is 18 hours old or more (or cannot be read). Backups land 18 to 24 hours apart; a
dropped or late run is caught within about 6 hours. The run's notice "backup due" gives the age it read.

The backup bucket may go past R2's free 10 GB: the owner chose (December 4, 2026) to pay the overage (about US$0.015
per GB a month, US$0.43 at 38.8 GB) rather than cut history. The retention keeps at least 2 wal-g full backups with
their deltas (point-in-time recovery over the last 1 to 2 weeks) and 7 nightly logical copies plus 4 Sundays. Its
"deleted" count now counts only what `wal-g delete retain FIND_FULL` really removes (before December 4 it said 6 a
night while it removed none).

## Server backups (wal-g on Cloudflare R2): WAL volume and retention

Since the move to the server (`infra/vps/CUTOVER.md`), wal-g also keeps base backups and the WAL (every change, for
point-in-time recovery) in the R2 backup bucket, free up to 10 GB. In October 2026 the bucket reached 8 GB with about
2.5 GB of WAL a day. The settings below (docs/changes/2026-10-30-backup-wal-size.md):

| Setting | Before | Now | Where |
| --- | --- | --- | --- |
| `wal_compression` | `on` (pglz) | `lz4` (`PG_WAL_COMPRESSION`; `on` is the fallback) | `infra/vps/supabase/docker-compose.yml`, `defaults.env` |
| `checkpoint_timeout` | 5 min (Postgres default), then 15 | 60 min (REQ-367, January 2, 2027) | `docker-compose.yml` |
| `max_wal_size` | 4 GB | 4 GB (unchanged; an hour writes well under 1 GB) | `defaults.env` |
| `archive_timeout` | 5 min | 5 min (unchanged: at most 5 minutes of changes can be lost) | `docker-compose.yml` |
| Base backups | a full backup every night, 7 kept | a full backup once a week and a delta the other nights (`WALG_DELTA_MAX_STEPS=6`); the newest 7 kept (`WALG_RETAIN_FULL`) with the full they start from | `infra/vps/bin/walg-base`, `bin/backup-configure` |
| WAL kept | from the oldest of 7 full backups | from the oldest backup kept: 7 to 13 days | wal-g `delete retain FIND_FULL` |

After every checkpoint Postgres writes the whole page the first time it changes ("full-page image"); most of the WAL is
these images. Fewer checkpoints means fewer images, and lz4 makes each one smaller. Expected: WAL down to about a
third to a half (roughly 0.8 to 1.2 GB a day before wal-g's own zstd), base backups from 7 full copies to 1 or 2 plus
small deltas. A crash restart replays up to an hour of WAL (about 75 MB, seconds).

### Applying it on the server (by hand, in a quiet hour; not during the 06:10 UTC base backup)

1. Check the image has lz4: `docker exec supabase-db pg_config --configure | grep -o -- '--with-lz4'` prints
   `--with-lz4`. If it prints nothing, add `PG_WAL_COMPRESSION=on` to `/opt/carmacars/supabase/.env` first.
2. Install the new `docker-compose.yml`, `defaults.env` and `bin/` from `main`: the vps-ops workflow, action `reboot`,
   installs them and recreates the db container. By hand instead: copy `infra/vps/supabase/docker-compose.yml` and
   `defaults.env` to `/opt/carmacars/supabase/`, `infra/vps/bin/*` to `/opt/carmacars/bin/`, then
   `sudo /opt/carmacars/bin/dc up -d db` (recreates only the database: about a minute without the API; the other
   containers reconnect by themselves), then `sudo /opt/carmacars/bin/dc up -d` to bring back anything that stopped.
3. Check (`docker exec -it supabase-db psql -U supabase_admin -d postgres`):

   ```sql
   select name, setting, unit from pg_settings
    where name in ('wal_compression', 'checkpoint_timeout', 'max_wal_size', 'archive_mode', 'archive_command');
   -- wal_compression lz4 (or on), checkpoint_timeout 3600 s, max_wal_size 4096 MB, archive_mode on
   select pg_stat_reset_shared('wal');   -- then the next day:
   select pg_size_pretty(wal_bytes) as wal_per_day, wal_fpi as full_page_images, stats_reset from pg_stat_wal;
   select archived_count, failed_count, last_failed_time from pg_stat_archiver;   -- failed_count stays 0
   ```

4. The next night's `walg-base` adds `WALG_DELTA_MAX_STEPS='6'` to `backup/walg.env` itself and takes a delta; the
   journal says so: `journalctl -u carmacars-walg-base -n 20`. `walg backup-list` shows names with `_D_` for deltas.
5. A week later run vps-ops `backup-report` (WAL per day, full and delta counts, the projection), and
   `apply-retention` if the plan is lower than 7 / 30. `walg-restore-test` restores LATEST, delta chains included.

### Measured January 2, 2027 (REQ-367)

- The log: 0.87 to 0.96 GB a day in the bucket over the last 6 full days (1.76 GB before wal-g packs it), from 2.85 GB in December. 1.16 GB
  of the 1.76 GB is whole pages written after a checkpoint; the same day with a checkpoint every 60 minutes has 0.83 GB.
- The bucket: 40.7 GB before that night's base backup, 30.7 GB after it (the week before the newest full backup was rolled off). Before: nightly database
  copies 14.4 (10 of them), uploaded files 10.9 and their trash 1.6, the log 7.6, base backups 6.2. After: the log 1.0, base backups 2.8.
- **7 GB cannot be reached**: the uploaded files alone take 10.9 GB. The owner's choice of December 4 (pay, keep the history) stands.
- wal-g really keeps the newest 2 backups of either kind: the morning after a weekly full backup only one day of log is left, and it grows to
  about 8 days before the next one. Further back: the nightly copies.

vps-ops `backup-report` prints all of this again (`infra/vps/scripts/wal-report.sh`: the last day's log by table).

## Retention since November 6, 2026 (0320): applied every night

docs/changes/2026-11-06-owner-todo-usage-noise.md. The bucket passed 10 GB with the retention above applied only by hand.

| What | Kept | Where |
| --- | --- | --- |
| wal-g base backups and WAL | the plan of `backup-retention.sh` (7 backups when they fit, then 5, 4, 3, 2), the WAL from the oldest kept | applied **every night** by vps-backup after the logical backup (`backup-retention.sh apply`); the run's annotation gives the bucket's size and what was deleted |
| Logical nightly backups | the last 7 nights and each Sunday of the last 4 weeks (`BACKUP_KEEP_DAYS` 7, `BACKUP_KEEP_WEEKS` 4) | `scripts/backup/keep.sh`, used by `backup.sh` and `backup-retention.sh` (was 30 days) |
| The Storage files' trash | 14 days (`STORAGE_TRASH_DAYS`) | `infra/vps/bin/storage-backup` (was 30) |

Only backups are deleted, never live data, and never below two wal-g backups (`walg-base` refuses fewer). Less WAL at the
source: the deploy writes only the email templates that changed, and the search snapshots, the place roots and the
sitemap shape write nothing when nothing changed.
