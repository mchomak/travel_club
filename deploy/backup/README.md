# PostgreSQL backups on the deployment host

This workflow is for the production Compose checkout on the Linux host. **Do not install or run it until after the approved clean internal database reset.** It does not reset, start, stop, or modify services. It requires root, Docker Compose, Bash, `flock`, and GNU coreutils/findutils. The Compose project and database users come from `compose.deploy.yaml` and the running containers; no password is passed on the command line. The Website target uses `WEBSITE_DATABASE_NAME` from its PostgreSQL container, defaulting to `travel_club_website`, as in its initialization script.

Choose an absolute checkout path and a dedicated backup directory outside the checkout. Run each configured target separately as root, substituting the actual paths:

```bash
bash /srv/travel-club/deploy/backup/backup.sh private /srv/travel-club /var/backups/travel-club 14
# Only if the separate website-leads PostgreSQL service is configured and running:
bash /srv/travel-club/deploy/backup/backup.sh website /srv/travel-club /var/backups/travel-club 14
```

The last argument is the number of verified archives to retain **per target**. Directories must be root-owned and are set to mode 0700; files are created with mode 0600. A per-target lock prevents overlapping runs. A temporary dump is published only after a successful `pg_dump`, nonempty check, and `pg_restore --list`; failures return a nonzero status and leave previously completed archives intact. Retention runs only after successful verification. The commands operate on the named running PostgreSQL service; they never start it. Check command output and exit status after the initial runs.

To schedule daily runs, after the reset and successful manual checks create a dedicated root-owned `/etc/cron.d/travel-club-backup` (mode 0644), with paths adjusted to the actual checkout. Enable the Website line only when that separate database is in use:

```cron
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
15 2 * * * root /bin/bash /srv/travel-club/deploy/backup/backup.sh private /srv/travel-club /var/backups/travel-club 14
# 45 2 * * * root /bin/bash /srv/travel-club/deploy/backup/backup.sh website /srv/travel-club /var/backups/travel-club 14
```

Use paths without spaces or cron metacharacters in the cron file. Monitor cron failures and the age of the latest archive for each enabled target. Archives remain on the same host and do not protect against host loss; copy them to a separate protected location according to the operational backup policy. Archive listing checks readability of the catalog, not recoverability or completeness. Periodically perform an isolated restore and compare data as described in [the restore runbook](../../docs/tc-research/backup.md); adapt the checks and destination to the database being restored. Do not restore into a live database.

Local script checks without a database: `bash deploy/backup/test-backup.sh` and `bash -n deploy/backup/backup.sh deploy/backup/test-backup.sh`.
