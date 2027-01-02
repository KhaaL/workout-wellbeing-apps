# Optional managed storage and coaching — implementation plan

**Status** · Planning only. All milestones are pending. See the
[architecture and decision record](MANAGED-STORAGE-ARCHITECTURE.md) for the
product boundaries, data model and unresolved decisions.

Each checkbox is an acceptance test for future work. Record test evidence,
remaining limitations and the recovery procedure before closing a milestone.
Release each phase independently. Keep experimental managed capabilities
disabled until their release gate passes. No phase requires a user to enroll.

| Phase | Deliverable | Dependency |
|---|---|---|
| 0 | Scalable standalone storage and portable data | Current app behavior captured in fixtures |
| 1 | Optional multi-user service, passkeys, offline cache and reversible migration | Phase 0 release gate |
| 2 | Authenticated home, optional feedback and workout generation | Phase 1 release gate |

Within a phase follow the numbered order unless dependencies below allow
parallel work. Server design can begin against stable contracts. Rollout
always follows the gates.

## Phase 0 — Standalone foundation

### 0.1 · Separate live state from durable history

Inventory all four adapters, supported imports, recovery paths, direct state
reads, service-worker upgrades and cross-app reads. Capture synthetic examples
before refactoring. Define finalization and summary contracts for each app.

- [ ] Golden fixtures cover normal completion, partial work, cancellation,
      interrupted saves, resumed workouts and edits. Include Check-in day
      boundaries, timed readings, undo and archived items.
- [ ] Liftlog preserves targets, effort, set roles, units, skips and touched
      incomplete sets. A spent plan retains its historical prescription.
      UI state disappears only after successful finalization.
- [ ] Identical-volume workouts with different set distributions remain
      distinguishable. Bike trace gaps remain unknown. Tabata preserves both
      completed and ended sessions in both timer modes.
- [ ] Capture baseline startup, save, history and export measurements using
      small and large synthetic histories on the agreed browser matrix.

### 0.2 · Extract domain logic and repository contracts

Move reusable validation, comparison, aggregation and progression rules out
of browser-specific code. Introduce async repositories backed initially by
the existing storage adapters. Specify record IDs, schema upgrades, pagination,
query completeness and invalidation dependencies.

- [ ] Contract tests cover create, edit, deletion, recovery, deterministic
      ordering with equal timestamps, pagination and unsupported versions.
- [ ] The same fixtures produce equivalent historical results before and
      after extraction, including bodyweight changes and exercise links.
- [ ] Each screen has a documented query and offline fallback. Inventory all
      paths that still require full data, including exports and restores.
- [ ] Existing static apps work without any service request or account setup.

### 0.3 · Migrate local persistence to IndexedDB

Define per-app stores, indexes, transaction boundaries and upgrade markers.
Separate local device settings from portable records. Stage legacy data,
verify normalized contents and references, then atomically select the new
store. Coordinate tabs and older installed builds. Keep the original until
verification and an explicit cleanup decision.

- [ ] Fresh install, supported legacy states, unreadable sources and recovery
      copies have tested outcomes in all four apps. Existing backup settings
      survive without credentials entering exports.
- [ ] Simulate quota exhaustion, blocked upgrades, two open tabs and a crash
      at each migration boundary. Retrying creates no duplicates. Failed
      migrations leave the original readable and authoritative.
- [ ] Closing and reopening offline after a completed save restores the
      correct state. Failure during finalization leaves the active workout
      recoverable without a second completed record.
- [ ] An old tab cannot overwrite newer records. A rollback after new edits
      uses a verified current export or compatible reader, never a stale copy.

### 0.4 · Preserve standalone backups and introduce large exports

Adapt the shared backup engine to read a consistent repository revision.
Keep existing JSON import paths. Specify a streamable archive and reader,
including manifest version, integrity checks, app boundaries and references.
Decide how each S3-compatible mode handles histories beyond legacy limits.

- [ ] Round-trip supported legacy backups and the new format, including a
      history beyond 8 MiB compact JSON and separate Bike traces. Restore
      into a clean standalone browser without a service connection.
- [ ] Reject missing parts, corruption, unsafe archive paths, excessive
      expansion and unsupported versions before replacing a live store.
- [ ] Separate backup files, Conditional sync, encrypted backups, earlier
      backups, conflict handling and paused restores pass the existing tests.
      Oversize histories either round-trip through the chosen cloud format
      or show an explicit limit with a verified portable export available.
- [ ] An export includes all relevant history regardless of current filters.
      No connection secrets, session credentials or private deployment values
      appear in files or diagnostics.

### 0.5 · Switch screens to bounded queries

Replace full-history reads with indexed pages, specific lookups and derived
summaries. Rebuild stale summaries after edits, deletes, identity changes and
calculation upgrades. Keep expensive detail reads on demand.

- [ ] With 100, 1,000 and 10,000 synthetic sessions, instrument record reads.
      Opening the first history page reads a bounded page and required
      references. A set edit never serializes the whole history.
- [ ] Bike lists fetch zero trace bodies. Liftlog progression, prior loads
      and records match full scans even with long gaps. Check-in nearby
      sessions and ongoing symptoms survive the storage change.
- [ ] Compare timings and peak memory to 0.1, record budgets and investigate
      regressions. Confirm rebuilding summaries reproduces fixture results.
- [ ] All shared Settings flows pass browser tests across all four apps.

**Phase 0 release gate** · Ship only after existing static installs upgrade
safely, offline operation works, backups restore independently and the new
store can be recovered after an interrupted migration. Hold rollout on any
unexplained change to historical results.

## Phase 1 — Managed accounts and synchronization

### 1.1 · Establish service and data contracts

Define the managed service boundary, API compatibility policy, database
migrations and account-scoped schema. Specify bootstrap, paginated reads,
push, change feed, import and export contracts. Use a consistent snapshot
boundary for bootstrap plus subsequent changes.

- [ ] Empty and populated databases upgrade successfully. Demonstrate
      recovery from an interrupted upgrade in a disposable environment.
- [ ] Two synthetic accounts may use identical app and record IDs without
      collisions. Ownership covers related records, revisions and jobs.
- [ ] Client and service validation agree on shared fixtures. Unsupported
      writers receive an actionable update message without data loss.
- [ ] Changes committed during paginated bootstrap appear exactly once in
      the reconciled client state. No managed data is public before 1.2.

### 1.2 · Passkeys, sessions and privacy

Resolve allowed origins and recovery policy. Implement enrollment, sign-in,
additional passkeys, recovery, revocation and shared sessions. Explain server
readability, offline retention and deletion before any upload.

- [ ] Test successful and cancelled enrollment, second device sign-in,
      recovery, lost credential, revoked sessions and rejection of an
      unapproved origin. One account works across all four managed apps.
- [ ] Account A cannot read, change, enumerate or export account B's records
      using guessed IDs, cursors, import handles or job references.
- [ ] Expiration offline preserves local work. Signing in as another user
      never exposes or submits the previous user's data. Sign-out protects
      unsent work and removes accessible cached private data.
- [ ] Declining enrollment leaves standalone data and existing backups intact.

### 1.3 · Durable synchronization and conflicts

Build the transactionally persisted pending queue, ordered pull cursor,
retry policy, deletion markers and conflict review. Pilot end to end using
Tabata internally. Deliver shared UI changes together across all four apps.

- [ ] Simulate offline completion, process termination, duplicate requests,
      lost acknowledgements and retries. One completion produces one server
      record. Local status never claims synchronization before acknowledgement.
- [ ] Two devices adding independent sessions converge. Concurrent edits,
      edit versus deletion and overlapping daily readings retain both
      versions until resolved. A later local edit survives an earlier reply.
- [ ] Interrupt a change page and expire its cursor. Rebootstrap preserves
      pending writes, removes stale deleted records and refreshes saved pins.
- [ ] Foreground, reconnect and manual retry all drain the queue without
      relying on a background worker remaining alive.

### 1.4 · Integrate all apps, cache policy and shared Settings

After the Tabata pilot, integrate Bike Cardio, Liftlog and Check-in in that
order. Implement server queries with parity fixtures and apply account-scoped
cache budgets. Mount storage selection and status through the existing shared
panel. Keep local-only mode available per app.

| App | Required end-to-end scenario |
|---|---|
| Tabata | Start offline, pause, resume, finish or end, reconnect and verify outcome and configuration on another device. |
| Bike Cardio | Finish offline with measurements, retry an interrupted trace upload and retrieve an older compatible baseline. Verify charts and full export. |
| Liftlog | Start from a saved plan offline, log working sets and warm-ups, finish once, then verify progression against a baseline older than 90 days. |
| Check-in | Record timed symptoms offline across the logical day boundary. Reconcile concurrent edits and display permitted nearby workouts without uploading standalone data. |

- [ ] All four scenarios pass with a fresh device, a returning device and
      after an app-shell update. Offline gaps are labeled and never silently
      treated as complete history.
- [ ] Test days 89, 90 and 91 with ample and constrained budgets. Older
      pinned records reopen offline. Active work, unsent edits and conflicts
      survive eviction. Insufficient pin space produces a visible error.
- [ ] A mixed configuration keeps Check-in standalone while workout apps
      sync. Network assertions show no Check-in upload or simultaneous
      S3-compatible and managed writes for the same app.
- [ ] A cross-app browser suite verifies Settings order, status, actions,
      confirmations and recovery. Preserve Bike's finish comparison and
      Liftlog's existing finish behavior.

### 1.5 · Verify both directions of migration

Stage and verify a single app at a time. Coordinate active tabs, pending
changes and other enrolled devices. Resolve the stale-device policy before
enabling cutover. Include a transfer path between different browser origins
using portable files.

- [ ] Migrate an empty account and one with overlapping history. Reimport
      from a second device without duplication. Present divergent versions
      for explicit review.
- [ ] Interrupt each batch, corrupt one record, exhaust local space and
      modify the source during transfer. Failed verification leaves the
      original authoritative. Resumption is safe.
- [ ] After a successful round trip, compare normalized records, counts,
      relationships, prescriptions, units, readings, notes and trace contents.
      Verify data older than the browser cache and above legacy file limits.
- [ ] Exit to a clean standalone install, disconnect and access all imported
      history. A partial cache cannot masquerade as an export. Account data
      remains until separately deleted. Old clients cannot silently restart
      the previous sync mode.

### 1.6 · Recovery, deletion and staged rollout

Define recovery time, acceptable data loss, retention and deletion targets.
Implement monitored backups, restoration drills, deletion propagation,
privacy-safe diagnostics and compatibility checks. Keep deployment-specific
procedures outside this repository.

- [ ] Restore synthetic accounts into an isolated environment, verify records
      and references and measure recovery against approved targets.
- [ ] Exercise export, confirmed deletion and reconnect of a stale device.
      Deleted data cannot reappear through sync or background jobs. Document
      backup expiry and handling of offline device copies.
- [ ] Simulate a server outage during each app's active workflow. Save locally,
      reconnect and verify convergence. Review logs for private data leakage.
- [ ] Pilot with synthetic accounts, then opt-in users. Demonstrate pausing
      enrollment and reverting a service release without stranding writes,
      switching authority or disabling standalone access.

**Phase 1 release gate** · All four apps pass the two-device, isolation,
offline, migration and restoration scenarios. Publish user-facing limitations,
retention and exit instructions. Stop expansion on any cross-account exposure,
lost acknowledged write, duplicate completion or failed recovery drill.

## Phase 2 — Hosted interface and optional coaching

### 2.1 · Authenticated home and existing app routes

Reuse the four frontends, passkey session and installed-app entry points.
Provide account and device management. Treat combined activity views and
a calendar as separate optional scope.

- [ ] Signed-in users can open each existing app directly or from the home
      page. A provisioned offline device can bypass an unavailable portal.
- [ ] The home shows only authorized hosted information. Standalone builds
      and users with coaching disabled retain their existing workflows.

### 2.2 · Consent and coaching context

Define allowed inputs, processing disclosure, retention, cost limits and
revocation. Build deterministic context selection with a token budget.
Start with current detail, a few comparable sessions and longer-term
summaries. Exclude notes by default. Keep optional telemetry disabled until
its purpose and expiry are approved.

- [ ] With coaching off, no model job or request is produced. Enabling
      workout coaching alone sends no Check-in fields, including indirect
      summaries. Test the actual outgoing payload with a recording stub.
- [ ] Separate Check-in consent is scoped and revocable. Revoke between
      enqueue and execution and verify queued work cannot use withdrawn
      data. Standalone records remain local.
- [ ] Long histories respect the context budget. Missing measurements stay
      unknown. Facts match domain calculations. No model gets credentials,
      direct database access or unrelated account data.
- [ ] Test expiry and removal of transient inputs, including failure retries.

### 2.3 · Completed-workout feedback

Run optional asynchronous feedback after sync for the three workout apps.
Associate each result with the source revision, calculation and model
versions. Surface it separately from existing finish behavior.

- [ ] Repeated sync produces at most one current result per requested
      revision. Edits invalidate stale feedback. Deletion cancels pending
      work and removes related results under the agreed policy.
- [ ] Exercise timeout, quota exhaustion, malformed output and unavailable
      service. Saving, history, exports and offline workouts remain usable.
- [ ] Evaluate synthetic cases including missing effort, incompatible loads,
      interrupted rides and early timer endings. Reject unsupported numeric
      claims and diagnostic content. Users can dismiss or delete feedback.

### 2.4 · Generated sessions

Generate reviewable Liftlog plans, Bike Cardio sessions and Tabata setups.
Validate schema, exercise availability, equipment, units, durations and
approved constraints using deterministic rules before showing a draft.

- [ ] Valid drafts can be edited, accepted, synchronized and started offline
      in the existing apps. Declining a draft leaves plans unchanged.
- [ ] Reject unknown exercise IDs, incompatible equipment, invalid intervals,
      unsupported units and out-of-policy prescriptions. No model response
      starts a session or overwrites a plan automatically.
- [ ] Check-in offers no workout generator. Coaching remains independently
      switchable without changing storage mode.

### 2.5 · Optional coaching memory and evaluation

Review whether persistent observations improve feedback over recomputed
summaries. If approved, store observations separately from measured facts,
with supporting record revisions, expiry and user controls.

- [ ] Compare outputs with and without memory on a fixed evaluation set.
      Record the decision to ship or defer, quality criteria and cost.
- [ ] If shipped, users can inspect and remove observations. Changes to
      evidence, revoked consent and account deletion invalidate affected
      observations. Prior model statements alone cannot establish facts.
- [ ] Demonstrate disabling generation and feedback independently without
      losing accepted plans or affecting synchronization.

**Phase 2 release gate** · Pass consent, isolation, output validation and
failure tests for every enabled feature. Review representative outputs before
rollout. An optional dashboard or memory experiment can be deferred without
blocking core feedback and generation.

## Verification across releases

Use synthetic data and generic service doubles in the public test suite.
Run `npm run lint`, `npm test` and `npm run test:browser` for client releases.
Extend the existing shared browser suite for every shared flow. Add service
contract, database, isolation and recovery tests alongside the managed service.
Exercise old and new client versions together during staged upgrades.

For each release record the tested versions, fixture sizes, browser coverage,
pass/fail evidence, outstanding decisions and rollback outcome. A green build
alone cannot establish that migration, offline recovery or account isolation
works.
