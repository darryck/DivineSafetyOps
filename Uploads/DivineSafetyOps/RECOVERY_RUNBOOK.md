# Backup & Recovery Runbook — Safety Platform 1.0

## Recovery objectives

Each production manufacturer should set and approve an RPO and RTO appropriate to its use of the platform. Record actual drill results in **Security & retention → Production operations**.

## D1 protection

Cloudflare D1 supports remote SQL export and Time Travel. A production backup procedure should use both platform Time Travel and a longer-retention exported SQL copy where required by the organization's policy.

### Export

Example:

```sh
npx wrangler d1 export safety-platform --remote --output=./backups/safety-platform-YYYYMMDD-HHMM.sql
```

After export, calculate and retain a SHA-256 hash, restrict access to the backup, and store it outside the primary production database failure domain.

### Time Travel

Use Wrangler to inspect available restore bookmarks/timestamps before any recovery action. Never perform a production Time Travel restore casually; capture the target bookmark/time and an approved change/incident record first.

## R2 evidence backup

R2 bulk backup should use a supported S3-compatible tool such as `rclone` or AWS CLI with least-privilege credentials. Keep the backup destination separate from the primary evidence bucket. A recovery drill should restore a representative set to a non-production bucket and compare keys, sizes, content hashes where available, and application metadata.

## Application manifest verification

The application already provides a tenant-scoped record-count manifest and restore comparison. Use it **in addition to**, not instead of, provider backup/restore proof:

1. Create an application backup manifest.
2. Perform the external D1/R2 backup.
3. Restore into an isolated drill environment.
4. Point the drill application at the restored resources.
5. Run the restore comparison against the original manifest.
6. Verify representative evidence objects can be downloaded and opened.
7. Record the recovery exercise, elapsed RTO, effective RPO, evidence location, and any discrepancies.

A matching application manifest proves expected tenant record counts, not byte-for-byte provider backup integrity.
