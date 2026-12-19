# Cloudflare D1 setup

The reading-record API is a separate Worker named `very-morning-data`. It does
not replace the existing site Worker and does not use or change any R2 bucket.

1. Create a D1 database:

   ```powershell
   npx wrangler d1 create very-morning-progress
   ```

2. Copy the returned database ID into `wrangler.toml`, replacing
   `REPLACE_WITH_D1_DATABASE_ID`.
3. Apply the schema and initial member list:

   ```powershell
   npx wrangler d1 migrations apply very-morning-progress --remote
   ```

4. Deploy the API Worker:

   ```powershell
   npx wrangler deploy
   ```

The `DB` binding is declared in `wrangler.toml`. The app calls
`https://very-morning-data.mrwibette.workers.dev/api`; if Cloudflare assigns a
different Worker hostname, update `apiBase` in `index.html` to match.

The API intentionally has no login, as requested. Anyone can read public
records, submit changes for a member name, change the roster, or delete a
book's records. The "공개" setting only controls what the app displays; it is
not an access-control boundary. Do not store sensitive or private information
in these records.

The migration creates the shared member roster and reading-record table.
On the first successful D1 connection, existing local reading checks are
imported without overwriting records already in D1; offline edits are queued
and retried. Reading records, page progress, and chapter checks use D1. The
book catalogue, chapter lists, messages, and cover images remain in the
browser's existing storage. This Worker does not configure or change R2.
