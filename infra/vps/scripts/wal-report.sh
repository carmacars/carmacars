#!/usr/bin/env bash
# What writes the database's log (WAL) and what takes its disk (REQ-367; the vps-ops workflow's backup-report).
# Runs ON the server (vps_ssh 'sudo bash -s' < this file). Read only. The run's log is public: it prints sizes, counts
# and the names of tables, functions and jobs, never a row, a value or a statement's text.
set -uo pipefail
P() { docker exec supabase-db psql -U supabase_admin -d postgres -XAt -F ' | ' -c "set statement_timeout = '60s'" -c "$1" 2>&1 | grep -vx SET | cut -c1-200 | head -n "${2:-40}"; }
# a statement's name: the function it calls, else its verb and table
NAME="coalesce(substring(query from '\"public\"\.\"?([a-z0-9_]+)'), substring(query from '(?:app|public|cron|net)\.([a-z0-9_]+)\('),
  lower(substring(query from '(?i)^\s*(insert into|update|delete from|refresh materialized view concurrently|refresh materialized view|vacuum|analyze|create|alter|copy)\M')) || ' ' || coalesce(substring(query from '(?i)(?:insert into|update|delete from|view(?: concurrently)?|copy)\s+(?:only\s+)?\"?([a-z0-9_\.\"]+)'), ''), 'other')"
echo "== settings"
P "select name, setting, unit from pg_settings where name in ('wal_compression','checkpoint_timeout','max_wal_size','min_wal_size','full_page_writes','wal_recycle','archive_timeout','wal_level','wal_log_hints','data_checksums','track_wal_io_timing','pg_stat_statements.track','autovacuum_naptime') order by 1"
echo "built with: $(docker exec supabase-db pg_config --configure 2>/dev/null | tr ' ' '\n' | tr -d "'" | grep -E '^--with-(lz4|zstd)' | tr '\n' ' ')"
echo "== log written since the counters were reset"
P "select stats_reset::date as since, round(extract(epoch from now() - stats_reset)::numeric / 86400, 1) as days, wal_records, wal_fpi as full_pages, pg_size_pretty(wal_bytes) as total, pg_size_pretty(wal_bytes / greatest(extract(epoch from now() - stats_reset)::numeric / 86400, 0.01)) as per_day from pg_stat_wal"
P "select num_timed as timed_checkpoints, num_requested as requested, buffers_written, stats_reset::date from pg_stat_checkpointer"
P "select archived_count, failed_count, stats_reset::date from pg_stat_archiver"
echo "== log by statement: name, calls a day, MB a day, full pages a day"
P "with i as (select greatest(extract(epoch from now() - stats_reset)::numeric / 86400, 0.01) d from pg_stat_statements_info), s as (select $NAME as fn, calls, wal_bytes, wal_fpi from pg_stat_statements) select fn, round(sum(calls) / max(d)) as calls, round(sum(wal_bytes) / max(d) / 1e6, 1) as mb, round(sum(wal_fpi) / max(d)) as fpi from s, i group by 1 having sum(wal_bytes) > 0 order by sum(wal_bytes) desc" 45
P "select 'statement counters since', stats_reset::date, dealloc as evictions from pg_stat_statements_info"
echo "== rows written per table a day: inserted, updated (in place), deleted"
P "with d as (select greatest(extract(epoch from now() - coalesce(stats_reset, pg_postmaster_start_time()))::numeric / 86400, 0.01) d, coalesce(stats_reset::date::text, 'never reset') r from pg_stat_database where datname = current_database()) select schemaname || '.' || relname, round(n_tup_ins / d), round(n_tup_upd / d), round(n_tup_hot_upd / d) as hot, round(n_tup_del / d), d.r from pg_stat_all_tables, d where schemaname not like 'pg_toast%' order by n_tup_ins + n_tup_upd + n_tup_del desc" 45
echo "== largest tables: total, table, indexes, toast, rows"
P "select n.nspname || '.' || c.relname, pg_size_pretty(pg_total_relation_size(c.oid)), pg_size_pretty(pg_relation_size(c.oid)), pg_size_pretty(pg_indexes_size(c.oid)), pg_size_pretty(coalesce(pg_total_relation_size(nullif(c.reltoastrelid, 0)), 0)), c.reltuples::bigint from pg_class c join pg_namespace n on n.oid = c.relnamespace where c.relkind in ('r', 'm') order by pg_total_relation_size(c.oid) desc" 40
P "select datname, pg_size_pretty(pg_database_size(oid)) from pg_database where datallowconn order by pg_database_size(oid) desc" 5
echo "== uploaded files by bucket: files, MB, average KB, added in the last 7 days (MB)"
P "select bucket_id, count(*), round(sum((metadata->>'size')::bigint) / 1e6) as mb, round(avg((metadata->>'size')::bigint) / 1e3) as avg_kb, round(coalesce(sum((metadata->>'size')::bigint) filter (where created_at > now() - interval '7 days'), 0) / 1e6) as mb_7d from storage.objects group by 1 order by 3 desc nulls last"
echo "== files on the disk that no record of the site names, by bucket: files, MB (the copy in the backup bucket holds them too)"
V=/opt/carmacars/supabase/volumes/storage
known=$(mktemp); disk=$(mktemp)
docker exec supabase-db psql -U supabase_admin -d postgres -XAtc "select bucket_id || '/' || name || '/' || version from storage.objects where version is not null" | sort > "$known"
find "$V" -type f -printf '%P\t%s\t%TY-%Tm-%Td\n' | sed -E 's#^(stub/stub/|[^/]+/stub/)##' | sort > "$disk"
echo "records: $(wc -l < "$known"), files: $(wc -l < "$disk")"
awk -F '\t' -v K="$known" 'BEGIN { while ((getline l < K) > 0) k[l] = 1 } { split($1, a, "/"); t[a[1]]++; if (!($1 in k)) { n[a[1]]++; b[a[1]] += $2; if ($3 > d[a[1]]) d[a[1]] = $3 } } END { for (x in t) if (x ~ /^[a-z-]+$/) printf "%s | files %d | without a record %d | %.0f MB | newest %s\n", x, t[x], n[x], b[x] / 1e6, d[x] }' "$disk" | sort
rm -f "$known" "$disk"
docker inspect supabase-storage --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -E '^(PG_QUEUE_ENABLE|STORAGE_BACKEND|TUS_[A-Z_]*|IMAGE_TRANSFORMATION_ENABLED)=' || true
echo "== the visit records of REQ-367: rows by choice, their copies in the audit log"
P "select choice, count(*), min(recorded_at)::date, max(recorded_at)::date from cookie_consents group by 1 order by 2 desc"
P "select entity_table, count(*), min(at)::date, max(at)::date, count(*) filter (where at > now() - interval '24 hours') as last_24h from audit_log group by 1 order by 2 desc" 15
P "select 'audit copies of implied records', count(*) from audit_log where entity_table = 'cookie_consents' and action = 'INSERT' and after->>'choice' = 'implied'"
P "select 'game plays: all, last 24 h, ever opened, last 24 h opened', count(*), count(*) filter (where created_at > now() - interval '24 hours'), count(revealed_at), count(revealed_at) filter (where created_at > now() - interval '24 hours') from game_plays"
P "select 'plays of the last 24 h by trigger', trigger, context, count(*) from game_plays where created_at > now() - interval '24 hours' group by 2, 3 order by 4 desc" 8
echo "== compressed size of a whole table, from a sample (MB): gzip 6 as the nightly dump has it, zstd 9, rows"
for t in audit_log:0.5 cookie_consents:1 ca_addresses:1 game_plays:3 lens_recordings:10 notification_outbox:10; do
  n=${t%%:*}; pct=${t##*:}; f=$(mktemp)
  docker exec supabase-db psql -U supabase_admin -d postgres -Xqc "set statement_timeout = '60s'" -c "copy (select * from public.$n tablesample system ($pct)) to stdout" > "$f" 2> /dev/null
  z=$(command -v zstd > /dev/null && zstd -9 -q -c "$f" | wc -c || echo 0)
  awk -v n="$n" -v p="$pct" -v g="$(gzip -6 -c "$f" | wc -c)" -v z="$z" -v r="$(wc -l < "$f")" 'BEGIN { printf "%s | gzip %.0f | zstd %.0f | sampled rows %d\n", n, g * 100 / p / 1e6, z * 100 / p / 1e6, r }'
  rm -f "$f"
done
echo "== the second copy on Google Drive: $(jq -r '"\(.state) at \(.at), \(.database_copies // 0) database copies"' /opt/carmacars/state/drive-backup.json 2> /dev/null || echo 'no result yet')"
echo "== scheduled jobs by runs a day"
P "select j.jobname, j.schedule, count(*) as runs_24h from cron.job_run_details d join cron.job j using (jobid) where d.start_time > now() - interval '24 hours' group by 1, 2 order by 3 desc" 30
# the archived log of the last day, file by file (bucket to the server's disk, removed again): which tables filled it
HOURS="${WAL_HOURS:-24}"; [ "$(df -B1G --output=avail /opt/carmacars | tail -n 1 | tr -dc 0-9)" -ge 40 ] || HOURS=2
echo "== the archived log of the last $HOURS hours, by table"
D=/opt/carmacars; DATA=$D/supabase/volumes/db/data
W=$(mktemp -d "$D/wal-report.XXXXXX"); trap 'rm -rf "$W"' EXIT; mkdir "$W/f"
cur=$(P "select pg_walfile_name(pg_current_wal_lsn())" 1)
if [[ "$cur" =~ ^[0-9A-F]{24}$ ]]; then
  n=$((HOURS * 12)); at=$((16#${cur:8:8} * 256 + 16#${cur:16:8}))
  for ((i = at - n; i < at; i++)); do printf '%s%08X%08X\n' "${cur:0:8}" $((i / 256)) $((i % 256)); done \
    | nice -n 19 xargs -P 4 -I{} sh -c "'$D/bin/walg' wal-fetch {} '$W/f/{}' < /dev/null > /dev/null 2>&1"
  echo "files fetched: $(find "$W/f" -maxdepth 1 -type f | wc -l) of $n"
  P "select pg_relation_filenode(c.oid), coalesce((select t.relname || ' (index)' from pg_index i join pg_class t on t.oid = i.indrelid where i.indexrelid = c.oid), (select t.relname || ' (long values)' from pg_class t where t.reltoastrelid = c.oid), (select u.relname || ' (long values)' from pg_index i join pg_class u on u.reltoastrelid = i.indrelid where i.indexrelid = c.oid), c.relname) from pg_class c where pg_relation_filenode(c.oid) is not null" 100000 > "$W/map"
  img=$(docker inspect -f '{{.Config.Image}}' supabase-db)
  # only each record's kind, length, relations, pages and full-page sizes are read; nothing of a record's content is printed.
  # A page is written whole the first time it changes after a checkpoint: "if a checkpoint came every 30 or 60 minutes" counts
  # each page once in 6 or 12 files of 5 minutes
  # shellcheck disable=SC2016 # expanded in the container
  docker run --rm --network none --cpu-shares 128 -v "$W/f:/w:ro" --entrypoint sh "$img" -c 'for f in $(ls /w | sort); do echo "FILE $f"; pg_waldump -b "/w/$f" 2> /dev/null; done' \
    | awk -v M="$W/map" '
      BEGIN { while ((getline l < M) > 0) { split(l, a, " [|] "); nm[a[1]] = a[2] } }
      function rel(s,  b) { if (!match(s, /rel [0-9]+\/[0-9]+\/[0-9]+/)) return "none"; split(substr(s, RSTART + 4, RLENGTH - 4), b, "/"); return (b[3] in nm) ? nm[b[3]] : "temporary or dropped" }
      function flush() { if (len) { rest = len - fp; if (rest < 0) rest = 0; kb[kind] += rest; kf[kind] += fp; rb[first ? first : "none"] += rest; rn[first ? first : "none"]++; tot += len } len = 0; fp = 0; first = "" }
      /^FILE / { flush(); n++; w6 = int(n / 6); w12 = int(n / 12); next }
      /^rmgr: / { flush(); kind = $2; if (match($0, /len \(rec\/tot\): *[0-9]+\/ *[0-9]+/)) { t = substr($0, RSTART, RLENGTH); sub(/.*\/ */, "", t); len = t + 0 } next }
      /blkref #/ { r = rel($0); if (!first) first = r
        if ($0 ~ /FPW/) { z = 8192; if (match($0, /length: [0-9]+/)) z -= substr($0, RSTART + 8, RLENGTH - 8); if (match($0, /saved: [0-9]+/)) z -= substr($0, RSTART + 7, RLENGTH - 7)
          fp += z; full += z; pages++; rf[r] += z; match($0, /rel .* blk [0-9]+/); k = substr($0, RSTART, RLENGTH)
          if (!((w6, k) in s6)) { s6[w6, k] = 1; f6 += z } if (!((w12, k) in s12)) { s12[w12, k] = 1; f12 += z } } }
      END { flush(); printf "raw log %.0f MB; full pages %d, %.0f MB; the same with a checkpoint every 30 minutes %.0f MB, every 60 minutes %.0f MB\n", tot / 1e6, pages, full / 1e6, f6 / 1e6, f12 / 1e6
        for (k in kb) printf "kind %s | changes %.1f MB | full pages %.1f MB\n", k, kb[k] / 1e6, kf[k] / 1e6
        for (r in rb) all[r] = 1; for (r in rf) all[r] = 1
        for (r in all) printf "%.1f MB | %s | %d records | changes %.1f MB | full pages %.1f MB\n", (rb[r] + rf[r]) / 1e6, r, rn[r], rb[r] / 1e6, rf[r] / 1e6 | "sort -rn | head -n 70" }'
  # the full pages of three files, packed page by page as the other setting (wal_compression = zstd) would
  mkdir "$W/p"; chmod 777 "$W/p"
  for f in $(find "$W/f" -maxdepth 1 -type f -printf '%f\n' | sort | awk 'NR % 90 == 45'); do
    docker run --rm --network none --cpu-shares 128 -v "$W/f:/w:ro" -v "$W/p:/p" --entrypoint pg_waldump "$img" --save-fullpage="/p/$f" "/w/$f" > /dev/null 2>&1
  done
  echo "three sample files: $(find "$W/p" -type f | wc -l) full pages; lz4 is what the log holds now, zstd page by page: $(command -v zstd > /dev/null && find "$W/p" -type f -print0 | xargs -0 -r zstd -3 -q --no-check --rm && find "$W/p" -type f -printf '%s\n' | awk '{t += $1} END {printf "%.2f MB", t / 1e6}')"
  for f in $(find "$W/f" -maxdepth 1 -type f -printf '%f\n' | sort | awk 'NR % 90 == 45'); do docker run --rm --network none -v "$W/f:/w:ro" --entrypoint pg_waldump "$img" -b "/w/$f" 2> /dev/null; done \
    | awk '/FPW/ { z = 8192; if (match($0, /length: [0-9]+/)) z -= substr($0, RSTART + 8, RLENGTH - 8); if (match($0, /saved: [0-9]+/)) z -= substr($0, RSTART + 7, RLENGTH - 7); t += z; n++ } END { printf "the same %d pages with lz4: %.2f MB\n", n, t / 1e6 }'
fi
echo "== raw size of the log files still on the server: $(du -sm "$DATA/pg_wal" | cut -f1) MB; waiting to be sent: $(find /opt/carmacars/wal-spool -type f 2>/dev/null | wc -l) files"
# the counters as they are: two reports an hour apart give what each statement wrote in between
echo "== counters at $(date -u +%FT%TZ)"
P "select 'raw-wal', wal_records, wal_fpi, wal_bytes from pg_stat_wal"
P "select 'raw-stmt', $NAME as fn, sum(calls), sum(wal_bytes), sum(wal_fpi) from pg_stat_statements group by 2 having sum(wal_bytes) > 1e6 order by 4 desc" 200
exit 0
