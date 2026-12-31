# Test suite

Run these commands from the repository root with Node.js 22.13 or later and Python 3:

```sh
npm ci
npm run lint
npm test
npm run test:s3-cors
npx playwright install --only-shell chromium
npm run test:browser
```

`npm test` rebuilds all three apps and runs the workout, shared storage and Liftlog
remote and safe-clear scenarios, plus Tabata timing/schema checks.
`npm run test:browser` runs all browser suites. The Liftlog suites run several
at a time through `scripts/run-tests.mjs`, which finds every `.cjs` file in
`apps/liftlog/tests/` and lists all failures. `npm run lint` checks the module
files, then builds and checks the scripts inside each app's page. Set
`BROWSER_PATH` to an existing Chromium executable to use that browser instead.
All scenarios use synthetic records, isolated storage and mocked cloud requests.

| Location | Coverage |
|---|---|
| `tabata.test.cjs` | Tabata phase boundaries, delayed callbacks, zero rest, pause/resume, checkpoints, instructions, partner pyramids (sets, partners, parsing), data version 3 and backup validation |
| `checkin.test.cjs` | Check-in day changes across DST, the merge window and its day boundary, symptom rows (recorded and ongoing, removal), ongoing symptoms (7-day lookback, runs, gone, archived), empty check-ins removed, value ranges per kind, adding, renaming, archiving and restoring items, descriptions, and storage version and row validation |
| `checkin-browser.cjs` | Check-in at phone width under its CSP: tap counts, the merge window closing, level rows that never remove a symptom while trying levels, × with Undo, a lasting symptom added from Today and updated in its row until gone, Undo, clearing a mood, notes, history, tracked items, timing settings, Delete all check-ins with a recovery copy, backup restore and 320 px layouts |
| `tabata-pyramid-browser.cjs` | Tabata partner pyramid at phone width: mode switch, comma separated, standard and invalid sets, rests between sets, partner and rest colours, recovery, finish summary and both setups remembered |
| `tabata-instructions-browser.cjs` | Tabata instructions at phone width: editor and Preview, run-screen pop-out over a running timer, focus return, close on finish, reload and blank text |
| `tabata-browser.cjs` | Mobile layout, quick setups, decoded bell and whistle recordings (real decode, level and clipping), whistle, pause and end cues, wake-lock release/reacquisition, recovery, file/cloud backups, data isolation, CSP, safe updates, offline shell and direct HTTP/file source previews |
| `workout-core.test.cjs` | Phase skipping, HR gates, custom targets/durations and comparable history series |
| `bike-modules.test.cjs` | Canonical HR parsing, Bluetooth reconnects, stale notifications, visibility and manual fallback |
| `s3-cors.test.py` | Explicit signed headers, per-origin rules, unrelated-origin preservation, rollback and CLI failure paths |
| `shared/features.test.cjs` | Cached history serialization, unchanged backups, cleanup of state left by the removed workout handoff, and comparison semantics |
| `shared/features-browser.cjs` | Comparison layout and selected/OS theme colour matrix on a mobile profile |
| `shared/storage.test.cjs` | Migration, save failures, restore, configuration transfer, stable comparison, history merge/clear, recovery, conflicts and independent uploads despite ignored write conditions |
| `shared/plan-import.test.cjs` | Plan import without a browser: JSON in a chat reply, naming the other app's file, matching saved plans by id or by name and day, copy names, and Liftlog's templates file check field by field |
| `shared/plan-import-browser.cjs` | The shared import dialog in Liftlog and Bike at 320px: automatic check, refusals that name the field or the other app, preview, unchanged plans, Replace and Keep both, file input, copying the format, focus return |
| `shared/bike-plans-browser.cjs` | Bike planned sessions at phone width: the Import plan button, paste and import a plan, use it, confirm conditions, effort prompts and the cadence rule, effort table, conditions, baseline comparison, stale-input protection and plan deletion |
| `shared/connection.test.cjs` | Shared cloud connection across two apps' engines: per-app paths and history, history tied to its destination, moving older connections, switching, forgetting and storage events |
| `shared/connection-browser.cjs` | Shared connection on one local origin: save in Tabata, use in Check-in, separate backup paths, live change in an open app, Bike and Liftlog text, switching an app's own connection, forgetting everywhere |
| `shared/encryption.test.cjs` | Encrypted backups against a separate implementation: recovery key text and mistakes, changed files, wrong key or app, the first encrypted copy and its read-back, no plain upload with the switch on, plain and encrypted cloud copies in both modes, restores, gzip and both file formats, lost upload responses, repeated failed checks, rejected credentials and size limits |
| `shared/backup-cadence-browser.cjs` | All four apps with separate files: one file per change, none without a change, an upload when the page is hidden, and a pause for a rejected key that ends when the connection is saved |
| `shared/storage-notice-browser.cjs` | All four apps: the notice outside Settings for pauses, uploads that keep failing, cloud files adding up and browser storage running out, with Later and Review; two tabs upload one change once |
| `shared/encryption-browser.cjs` | All four apps on one origin under CSP: pause without the key, encrypted cloud and file restores, creating a key and entering its copy back, a switch per app, turning off, an existing key on a second device, 320 px layout |
| `shared/site.test.cjs` | Built site: one security policy per page, exact inline hashes per app, separate manifest identities and scopes, home page links and redirects |
| `shared/settings-parity-browser.cjs` | All four apps on one origin: Settings section order, status card, one h1, theme list, an identical Backups & cloud storage panel (parts, fields, buttons) whose shared buttons use the `btn` classes, the same cloud buttons for separate files and conditional sync, running and paused, the same App updates status colour and size, and no legacy restore |
| `shared/site-browser.cjs` | Whole site from one local origin with the root `_headers`, `_redirects` and 404 page: home page, trailing-slash redirects, three worker scopes and caches, offline launches |
| `shared/markdown.test.cjs` | Shared Markdown renderer: supported subset, escaping, hostile input, optional safe links and bounded rendering time |
| `shared/bike-notes-browser.cjs` | Bike plan notes as Markdown in the plan preview and on setup, safe links only, and the ride notes Preview switch |
| `shared/markdown-headings-browser.cjs` | Markdown heading sizes in Liftlog, Bike Cardio and Tabata: # larger than ##, ## larger than the text, at phone and desktop width. |
| `shared/browser.cjs` | Bike UI, production CSP, history editing/merging, backup/restore, configuration transfer, persistence, reminders, cloud and mobile layout |
| `shared/updates-browser.cjs` | Real local service-worker install/update, multiple-tab workout deferral, saved-workout protection, retained data and offline version |
| `shared/updates.test.cjs` | Startup/foreground/reconnect update checks, throttling, delayed waiting-state notification and active-workout protection |
| `shared/liftlog-library-browser.cjs` | Planned-workout preview, archive/unarchive, hidden history and picker entries, focus return, reload, retained workout blocks, session exercise swap and per-exercise rest |
| `shared/theme-bars-browser.cjs` | Saved theme before main scripts, full-height canvas/body backgrounds, browser hints, every appearance under both OS color schemes, and live theme changes |
| `shared/app-ui-browser.cjs` | Shared themes, phone/desktop navigation, touch targets, ride defaults versus adjustments, set-editor drafts and preserved active workouts/timers |
| `shared/remote-tools-browser.cjs` | Both apps with production CSP and generated browser CORS: provider probes, independent SigV4 verification, diagnostics redaction, mode-aware connection tests, global newest-first ordering across provider pages, local pagination/preview/download/restore and mobile layout |
| `../apps/liftlog/tests/remote.cjs` | Signing, conditional writes, retries, races and recovery |
| `../apps/liftlog/tests/clear.cjs` | Bulk-clear recovery, active workouts, cancellation, concurrent edits and storage failures |
| `../apps/liftlog/tests/regression.cjs` | Liftlog workflows, persistence and mobile layout |
| `../apps/liftlog/tests/security.cjs` | Backup validation, migrations, hostile inputs and unreadable-data recovery |
| `../apps/liftlog/tests/start-row.cjs` | Workout tab: New routine, Import and Start empty session on one row at 320, 390 and 1000px, with and without routines |
| `../apps/liftlog/tests/edit-sheet.cjs` | Editing an exercise from Exercises opens an editor sheet: no inline form, Save, Cancel and Escape return focus to the row, a name clash keeps it open |
| `../apps/liftlog/tests/duplicate-exercise.cjs` | Duplicate in an exercise's sheet: copied definition, new id, no history, next free name, archived source, touch target |
| `../apps/liftlog/tests/recovery.cjs` | Paused restore, review, reload and explicit cloud publication |
| `../apps/liftlog/tests/superset-warning.cjs` | Straight sets only and superset warnings: the rule and its reasons, the routine editor (Keep superset, Split into straight sets), the pair dialog in a routine and in a live workout, import preview, the Library toggle, kept choices per routine and files from before the field |

Browser and Liftlog suites load the built apps in `dist/`; `npm test` and the
browser npm scripts build first, and a direct `node` run needs `npm run build`.
Liftlog's harness replaces the single `/* @test-seam */` marker in the served
test copy with an internal test handle. The shipped app exposes no test handle.
Browser screenshots go to `/tmp`; the root GitHub workflow retains screenshots
when a check fails. Layout can vary slightly with the locally installed fonts.
