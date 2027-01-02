# Optional managed storage and coaching

**Status** · Product decisions recorded. Architecture proposed. No implementation has started.

Applies to Liftlog, Bike Cardio, Tabata and Check-in. See the
[implementation plan and release criteria](MANAGED-STORAGE-PLAN.md).
The [current storage guide](../STORAGE.md) still describes the shipping product.

## Why change storage?

The [local engine](../packages/storage-engine/local.js) serializes app state
into localStorage. The four apps share the origin's storage allowance. The
engine estimates about five million characters and currently enforces an
8 MiB compact backup limit. App adapters also enforce record counts. A recovery
copy needs additional space. Both S3-compatible modes move whole snapshots,
so even a small edit can require transferring years of history.

The design makes the cost of everyday work depend on the records being used.
Full transfer remains appropriate for migration, recovery and explicit exports.
The [Liftlog large-history fixture](../apps/liftlog/tests/large-history.cjs)
is a useful starting point for tests, but its repeated synthetic sets do not
predict real compression ratios or database costs.

## Agreed product decisions

| Topic | Decision |
|---|---|
| Availability | The service is permanently optional. Standalone requires no account. Users can self-host the static apps. |
| Service | The backend is managed only. No self-hosted backend distribution. Support multiple users from the first release. |
| Identity | Phase 1 includes passkey sign-in. One account spans the four apps. |
| Authority | Choose storage per app. Standalone keeps the full local history with optional S3-compatible storage. Managed mode uses the server as the authority. Never run both sync engines for one app. |
| Offline use | On a provisioned device users can start, record, finish and reopen sessions offline. Check-ins also work offline. |
| Local history in managed mode | Target the last 90 days within a storage budget. Older history works offline only if already cached or explicitly saved. |
| Exit | Users can move back to standalone through verified export and migration. |
| Trust | The managed service can read hosted workout data. Explain this before uploading. |
| Interface | Reuse the existing apps. Phase 2 adds an authenticated entry point and optional session generation and completed-workout feedback. |
| Check-in | AI access requires separate, explicit consent. Account access or enabling workout coaching alone never grants it. |

The following design describes recommended implementation choices. Unresolved
product and operating policies are listed at the end.

## System boundaries

```text
Liftlog       Bike Cardio       Tabata       Check-in
    └─────────────── shared contracts and repositories ─────┘
                                │
                       Browser IndexedDB
                     /                   \
        Standalone app                    Managed app
        complete records                  cache + pending changes
               │                                  ↕
        optional S3-compatible            authenticated API
        backup or conditional sync                │
                                          PostgreSQL
                                             │
                                  summaries and optional jobs
```

**IndexedDB and PostgreSQL have different jobs.** IndexedDB gives the browser
indexed, transactional access while disconnected. Adopt it first for standalone
so the same offline path is exercised before accounts arrive. PostgreSQL enters
with the first managed release and holds complete account histories, revisions
and change records. The browser only communicates with the service through its API.

Keep clients, domain logic, shared UI and versioned contracts in this public
repository. A separate private project for the managed service is proposed.
Keep deployment configuration, provider selection, secrets and operational
runbooks outside the public tree. The standalone build must work without service
configuration, remote discovery or background account requests.

Start with a single modular service for identity, account access, app records,
synchronization, queries, import/export and jobs. Separate modules can share
transactions. Add coaching workers in Phase 2. Prefer a versioned HTTP API and
shared validation fixtures over coupling browser releases to a database schema.
Existing installed apps and service workers may lag server releases.

## Records and queries

An async repository per domain exposes record reads, paginated lists, save,
delete and app-specific queries. A local transaction includes all effects of
a user action. The managed repository can also fetch missing details and
complete historical queries. Screens must distinguish complete results, cached
subsets and unavailable data. Never present an incomplete best effort as an
all-time record.

Use stable IDs scoped by account, app and record type. Keep schema version,
server revision and observation time distinct. Index frequently queried fields
such as owner, date, exercise and session kind. Versioned detail payloads can
hold app-specific structures. Shared session metadata supports a combined
timeline. Check-in remains a separate daily record type.

| App | Durable records and query requirements |
|---|---|
| Liftlog | Workouts, exercise definitions and links, routines, prescriptions, bodyweight and progression preferences. Query comparable sets, previous loads, records and progression across the full history. |
| Bike Cardio | Rides, machines, presets, plans and recorded targets. Fetch traces separately from summaries. Preserve [history compatibility](BIKE-HISTORY.md), filters, baseline selection and missing measurements. |
| Tabata | Completed and ended sessions with their actual timer configuration. Keep setups, instructions and preferences distinct from history. |
| Check-in | Tracked items, logical days, notes and timed readings. Preserve day boundaries, edits, archived items and ongoing symptoms. Nearby workouts expose only permitted times from available sources. |

Keep device capabilities, local connection settings, credentials and active
workout checkpoints on the device. Separate synchronized preferences from
device preferences. In mixed modes, combine permitted local and hosted reads
on the device without silently uploading standalone data. Signing into a
different account must never join two people's records.

### Liftlog retention and coaching

[Workout completion](../apps/liftlog/controllers/workout.js) currently removes
untouched sets and some execution state, saves the modified workout and can
consume a one-off plan. [Progression](../apps/liftlog/index.html) and
[comparisons](../apps/liftlog/comparisons.js) depend on set-level detail.
For example, 10/10/10 and 12/10/8 at the same load have equal volume but
different performance across sets. Preserve both patterns.

| Layer | Contents | Lifetime |
|---|---|---|
| Training record | Original units and load convention, exercise identity and order, targets, planned counts, set roles, warm-ups, actual reps, loads or duration, RIR/RPE, timestamps, skips, touched incomplete sets, exclusions and user notes | Until the user deletes the history |
| Historical definitions | Immutable exercise and prescription versions or equivalent snapshots, including one-off plans | While referenced |
| Derived data | Workout summaries, exercise performance, trend points and progression state with source revision and calculation version | Rebuild on edit, deletion, identity change or calculation change |
| Active state | Navigation, live timer state and transient controls | Discard after successful finalization |
| Optional coaching details | Future rest extensions, interruption events or substitutions with a defined purpose | Proposed 30–90 days, pending policy approval |
| Coaching output | Feedback with source revisions and optional user-managed observations | User-controlled, invalidate stale conclusions |

Finalize explicitly from active state. Preserve prescription context before
removing a spent plan. Omit unused properties only when the schema preserves
the distinction between missing, zero, incomplete and completed. A gap between
set timestamps cannot establish actual rest. Do not invent telemetry for old
records. Summaries accelerate reads and can always be regenerated from source
records. A 90-day browser cache never defines server history retention.

## Offline operation and sync

1. Cache the app shell and required reference data. Checkpoint active work
   locally. Proposed Phase 1 scope keeps unfinished sessions on the originating
   device, without live handoff.
2. On completion, atomically write the record, update or invalidate summaries,
   consume any spent plan, clear the active checkpoint and, for managed mode,
   enqueue the mutation. Report local success only after commit. On failure
   keep the session recoverable and show the error.
3. Push pending mutations on save, launch, foreground, reconnect and manual
   retry. Use stable operation IDs, record IDs, base revisions and versioned
   payloads. Scope retries to their original account. The server validates
   ownership and content, then commits the mutation, deduplication result and
   change entry together. A lost response must be safe to retry.
4. Pull ordered changes since an opaque cursor. Commit a page and its cursor
   together. An acknowledgement for an earlier edit cannot clear a later
   pending edit. Propagate deletions with tombstones. An expired cursor triggers
   a consistent bootstrap that preserves pending operations and reconciles pins.
5. Keep summaries and small references available first. Evict acknowledged,
   unpinned details and large traces before recent summaries. Keep explicitly
   saved records, active sessions, unresolved conflicts and pending writes
   outside automatic eviction. If a pin cannot fit, report it. Browser storage
   can still be cleared externally. Request persistence where available.

**Conflict policy proposed for Phase 1**

| Concurrent actions | Result |
|---|---|
| Independent new records | Keep both. Deduplicate retries by operation ID. |
| Independent fields | Merge only with proof that fields do not overlap and domain validation passes. |
| Same workout or daily reading changed twice | Preserve both versions for review. Respect one Check-in per logical day. |
| Delete versus edit | Hold the edit for review. Never silently resurrect or discard it. |
| Expired login or server outage | Continue local work. Resume after reconnect or reauthentication to the same account. |

## Storage selection and migration

Extend [the shared storage panel](../packages/storage-ui/panel.js) through
`WorkoutStorage.createStoragePanel`. Preserve Settings order, existing terms,
recovery copies and confirmations in [AGENTS.md](../AGENTS.md). Distinguish
local save, pending upload, synchronized, conflict, unavailable history and
paused cloud backups. Cache cleanup must be distinct from deleting history.

Use a staged migration per app. Block replacement during active or resumable
sessions. Quiesce other tabs and writers, preserve a recovery export, validate
and stage records, compare counts, normalized content and references, then
switch authority once. Resume interrupted batches by stable import ID.
Existing account data needs duplicate and conflict review. A failed verification
leaves the source authoritative. Do not automatically delete it.

For exit, reconcile pending writes and export a consistent server revision
including all pages, definitions and trace data. Verify the destination after
import, check for intervening edits and switch only when complete. Leave
S3-compatible writes paused until explicitly configured or resumed. Switching
modes and deleting account data are separate decisions. Other devices need a
visible stale-mode warning before sending queued writes after a switch.

Support legacy JSON within its existing limits. Propose a versioned portable
archive with a manifest, counts, checksums and streamable per-app records for
larger histories. A partial cache is never a full backup. A new archive must
support independent standalone restore without the service. Document which
account-only artifacts are portable and exclude credentials.

## Identity, privacy and coaching

Use a shared passkey identity for the managed apps. Support multiple passkeys,
recovery and revocable sessions. Enforce account ownership on reads, writes,
exports, sync cursors and jobs. Partition browser records by account and app.
Avoid caching private API responses in shared service-worker caches. On sign-out,
resolve or explicitly protect unsent work before removing account data from
the device. Keep the offline path available when a session merely expires.

Explain server readability, retention and deletion before enrollment. Preserve
standalone encrypted backups. Protect hosted data in transit and at rest,
minimize logs and test backup restoration. Service recovery copies and user
exports serve different purposes.

Phase 2 reuses existing app routes behind a shared entry point. Feedback runs
after successful sync and never blocks saving. The server calculates facts
using the same domain rules as the clients. Supply the model only relevant
session details, comparable sessions, bounded trend summaries, goals and
approved preferences. Default to excluding free-text notes and Check-in.
Recheck consent when executing queued jobs. Never send standalone records
implicitly. Keep AI credentials and unrestricted database access out of the model.

Validate structured responses against the app schema, equipment, units and
configured constraints. Present editable drafts for explicit approval. Accepted
plans become ordinary offline records. Keep feedback separate from historical
facts and preserve existing finish screens. Check-in has no workout generator
or diagnostic role. Discard transient prompts after processing under the
approved retry policy. Link feedback to source revisions and allow removal.

## Decisions still needed

| Before | Decision and suggested starting point |
|---|---|
| 0.3–0.4 | Select archive format, large-history S3-compatible behavior, supported browser matrix and migration space requirements. Never silently truncate a backup. |
| 1.1–1.2 | Confirm service repository boundary, account recovery and allowed frontend origins. Start with managed sign-in on the managed frontend. Static self-hosting remains independent. |
| 1.3–1.5 | Define cache byte budgets, pin limits, cursor lifetime and how a per-app switch affects other devices. Agree on a strategy for old offline clients before enabling cutover. |
| 1.6 | Approve backup retention, recovery targets, account deletion timelines and support policies. |
| 2.1–2.2 | Decide dashboard scope, AI processing terms, cost limits, retention and whether optional telemetry is justified. Leave additional collection off until approved. |
| 2.5 | Decide whether persistent coaching observations add enough value to ship. |
