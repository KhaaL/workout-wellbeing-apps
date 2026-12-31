# Backlog

Audit follow-ups completed on 2026-10-13. Live bucket configuration and app
deployment are separate operational steps documented in `STORAGE.md`.

## 3. Generic S3 CORS helper and storage guide — completed

- `scripts/s3-cors.py` explicitly allows signed-request headers, requires the
  app origins as input, preserves unrelated rules and saves rollback XML.
- `STORAGE.md` covers generic S3-compatible configuration and verification using
  reserved example domains. No instance-specific infrastructure notes belong here.
- Generated rules are verified through both apps' signed browser requests and
  CORS responses in isolated tests.

## 6. Incremental module extraction — first pass completed

- Bike targets, workout timing, HR interpretation and Bluetooth connection
  lifecycle now have canonical source modules.
- Liftlog's storage policy adapter and Settings templates now have separate
  modules. Settings receives fresh state and explicit helpers on every render.
- The build embeds modules into the standalone outputs in `dist/` only and checks
  marker integrity. CSP generation and offline versioning still cover all code.
- Lint covers extracted code; migration, storage, recovery and mobile checks
  retain their existing coverage. Old migrations and recovery paths remain.

## Controller and storage-summary pass — completed

- Liftlog workout/set actions, routine/plan editing and exercise-library actions
  have separate controllers. Live context getters follow restored state and UI.
- Bike storage controls, recovery copies and device diagnostics are extracted.
- Both apps share a storage summary and next-action model. Detailed controls
  remain expandable. Local failures take priority over successful cloud writes.
- Build, lint, state-replacement and browser checks cover the new modules.

## Low text contrast on filled buttons — open

Text on a filled button should reach 4.5:1. Found on 2026-12-31 while fixing
the shared dialog, whose own buttons are done.

- [ ] **Solarized, main button:** 4.25:1. `--on-accent` on `--accent-strong`
  (`packages/app-ui/themes.css`). Affects every main button in all apps. A
  slightly darker `--accent-strong` fixes it.
- [ ] **Dracula, red button:** 4.11:1. `--on-danger` on `--danger-strong`
  (`packages/app-ui/themes.css`). A slightly darker `--danger-strong` fixes it.
- [ ] **Liftlog, selected value in the value picker:** 2.18:1 in Dark and
  3.68:1 in Solarized. `.vp-btn[aria-pressed="true"]` in
  `apps/liftlog/index.html` fills with `--accent`; use `--accent-strong`.
- [ ] **Liftlog, own red button:** 2.28 to 2.51:1 in the dark versions of
  Contrast, Lamplight, Forest, Blossom, Ink and Iron. `.btn-danger-solid` in
  `apps/liftlog/index.html` sets white text; use `--on-danger`.

`tests/shared/theme-bars-browser.cjs` lists the first two as exceptions in
`lowFills`. Remove each entry with its fix.

## Undo after a plan import replaces an entry — open

Found on 2026-12-31 while building the shared import dialog
(`packages/app-ui/plan-import.js`).

- [ ] Choosing Replace in the import dialog overwrites a saved template or plan
  with no undo, in Liftlog and in Bike Cardio. Add an Undo that puts the earlier
  version back, in both apps in the same change, with a browser test.

## Merged branches to delete — open

Checked on 2026-12-31: none of these held a commit missing from `main`. Before
deleting one, confirm that `git rev-list --count origin/main..origin/<branch>`
prints 0.

- [ ] `claude/harmonize-plan-import`
- [ ] `claude/liftlog-done-rest`
- [ ] `claude/amazing-ptolemy-l92vag`
- [ ] `claude/stoic-fermat-nlnoyd`
- [ ] `ccr-f1489dee-9gqor8`
- [ ] `ccr-e5fb579d-5s1i25`

## Future extraction candidates

- Liftlog workout, history, exercise and routine templates remain inline, along
  with history actions and event routing. Extract those in bounded passes.
- Bike workout UI orchestration and history editing still live in the HTML;
  timing, data validation and Bluetooth already have separate modules.
- Keep schema migrations beside their validation contract until a dedicated
  schema-module extraction can be reviewed independently.
