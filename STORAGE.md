# S3-compatible remote backups

## App configuration

Enter the connection once, in any app's Settings → cloud storage. Apps served
from one site share it; each app backs up to its own object path.

| Field | Example / requirement |
|---|---|
| Endpoint | `https://storage.example.org` — HTTPS origin, no bucket/path/query |
| Region | Provider's signing region |
| Bucket | A private bucket you have permission to access |
| Object path: Liftlog | `liftlog-backup.json` |
| Object path: Bike Cardio | `bike-cardio-backup.json` |
| Object path: Tabata | `tabata-backup.json` |
| Object path: Check-in | `checkin-backup.json` |
| Access key ID / secret | A matching pair authorized for the bucket |
| Addressing | Path-style or virtual-hosted style, as required by the provider |
| Backup mode | Separate backup files (default) or conditional sync, an explicit choice |

All apps share the bucket using distinct object paths. The key must allow
object read/write and bucket listing for snapshot browsing. Provider-check probe
cleanup additionally needs object deletion. Manage permissions using the
provider's administration tools; use a management credential for CORS updates.

Browsers send signed requests directly to the configured endpoint. Network and
TLS access must work on every device. Credentials remain in the browser profile
and are excluded from workout backups.

## CORS configuration

Allow each app's exact origin with GET, PUT and DELETE; expose `ETag`; explicitly
allow `authorization`, `content-type`, `x-amz-content-sha256`, `x-amz-date`,
`if-match` and `if-none-match`. Origins have no path or trailing slash. When the
apps are served from one site (`https://apps.example.org/liftlog/` and so on),
that site's single origin covers all three; the example below lists separate
origins for apps on separate hosts.

The helper requires explicit origins, preserves unrelated rules and saves
rollback XML. Examples below use reserved domains and a placeholder bucket;
replace them with your own configuration before running commands.

With Python 3, `uv` and an existing s3cmd profile:

```sh
task_bucket='your-backup-bucket'
task_profile="$HOME/.config/s3cmd/storage.s3cfg"
task_cors_dir=$(mktemp -d /tmp/s3-cors.XXXXXX)
uvx s3cmd@2.4.0 -c "$task_profile" info "s3://$task_bucket" > "$task_cors_dir/info.txt"
python3 scripts/s3-cors.py "$task_cors_dir/info.txt" "$task_cors_dir/cors.xml" \
  --origin https://liftlog.example.org \
  --origin https://bike.example.org \
  --origin https://tabata.example.org
cat "$task_cors_dir/cors.xml"
```

Apply the reviewed file and inspect the result:

```sh
uvx s3cmd@2.4.0 -c "$task_profile" setcors "$task_cors_dir/cors.xml" "s3://$task_bucket"
uvx s3cmd@2.4.0 -c "$task_profile" info "s3://$task_bucket"
```

Verify each configured origin with the browser's request headers:

```sh
task_endpoint='https://storage.example.org'
curl --silent --show-error --include --request OPTIONS \
  "$task_endpoint/$task_bucket/liftlog-backup.json" \
  --header 'Origin: https://liftlog.example.org' \
  --header 'Access-Control-Request-Method: PUT' \
  --header 'Access-Control-Request-Headers: authorization,content-type,x-amz-content-sha256,x-amz-date,if-match,if-none-match'
```

This example uses path-style addressing. Adapt the URL for virtual-hosted
addressing. Repeat with each app's origin/path. Expect a successful
preflight, the requesting origin, allowed headers/methods and exposed `ETag`.

Rollback:

```sh
uvx s3cmd@2.4.0 -c "$task_profile" setcors "$task_cors_dir/cors.before.xml" "s3://$task_bucket"
```

If the saved information originally reported `CORS: none`, use `delcors` instead
of applying an empty rule set.

## Verify and use backups

1. Save the connection in each app with its own object path.
2. Test the connection with **Test read access** under Connection. It checks
   reading and listing only; it does not verify writes.
3. Run the provider check under Troubleshooting for upload, read-back and
   compatibility results.
4. Review local data and resume backups if paused. Changes back up by themselves;
   Back up now uploads at once, even before the first change.
5. Browse earlier cloud backups and confirm the uploaded backup exists.

Separate backups use `<object-path>.snapshots/<timestamp>-<UUID>.json`. The base
object may be absent. Devices retain local data until you explicitly restore a
chosen backup. Restores and history clearing leave uploads paused for review.
Finish any saved workout before restoring. Liftlog's resume dialog can restore
the newest backup file directly. No app restores a legacy base object; browse
earlier cloud backups instead.

Conditional sync updates one shared object and requires enforced write
conditions. Verify provider compatibility before selecting it. Retain downloaded
backups; snapshots accumulate without automatic retention/deletion.

## Encrypted backups

This version opens encrypted backups and saves plain ones. A later version adds
the switch that encrypts new backups. Update every device first, because older
versions cannot open an encrypted file.

Settings → Backups & cloud storage → **Recovery key** holds one key for every
app on the site. It is stored unencrypted in the browser, next to the local
data it could reveal, and is never uploaded or written to a backup, connection
file or diagnostics file. Encryption protects files in the bucket from the
storage provider and from anyone with the bucket credentials. File sizes, times
and paths stay visible. Without the key, encrypted backups cannot be opened.

When a restore or sync meets an encrypted file:

- With no key, or a different key, cloud backups pause and nothing changes.
- With the key, the backup restores as usual and keeps a recovery copy. Cloud
  backups then stay paused, because new files would be plain.
- Conditional sync never replaces an encrypted copy with a plain one.
- **Restore from file** opens a downloaded encrypted backup. **Download** under
  Earlier cloud backups saves the encrypted file as stored.

### File format 1

| Field | Value |
|---|---|
| `kind` | `encrypted-backup` |
| `format` | `1` |
| `app` | `liftlog`, `bike-cardio`, `tabata` or `checkin` |
| `keyId` | First 8 bytes of SHA-256(`wellbeing-recovery-key-id\n` + key), lowercase hex |
| `nonce` | 12 random bytes, new for every file, base64 |
| `ciphertext` | AES-256-GCM output followed by its 16-byte tag, base64 |

The content is the plain backup as UTF-8 JSON, at most 8 MiB. The additional
authenticated data is `encrypted-backup`, `1`, the app and the key ID, joined
with newlines. The object path is not included, because conditional sync copies
files unchanged to dated paths.

The recovery key is 32 random bytes. Its text is those bytes and the first
3 bytes of SHA-256(`wellbeing-recovery-key-check\n` + key), written as 56
Crockford base32 characters in groups of 4.

## Troubleshooting

| Symptom | Check |
|---|---|
| Network/CORS failure | Network access, HTTPS, exact origin, allowed headers and browser permissions |
| Signature rejected | Matching key/secret, region, endpoint, addressing and device clock |
| Key rejected | Key validity and bucket authorization |
| Listing/upload denied | Bucket read/write permissions |
| Missing ETag | CORS exposure and endpoint response headers |
| Empty snapshot listing | Object path, paused state and last completed backup |
