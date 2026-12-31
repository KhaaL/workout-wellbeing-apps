/* Settings templates receive fresh state and helpers on every render. */
/* exported LiftlogSettings */
const LiftlogSettings = (() => {
  function templates(context){
    const {
      state,ui,IC,THEMES,REST_MIN,REST_MAX,LOAD_STEP_BOUNDS,WARMUP_PERCENT_BOUNDS,WARMUP_MAX_STEPS,esc,unitLabel,fmtNum,fmtDate,convertWeight,toLocalInput,
      cloudSummaryText,storageAttention,historyExerciseIdentities,exerciseById,unresolvedHistoryExercises,
      historyImportSummaryHTML,oneSetView,pinPicker
    }=context;
    function bodyweightSettingsHTML(){
      const entries = state.bodyweights || [];
      const latest = entries[0];
      return '<div class="setting-block">' +
        '<h3>Bodyweight</h3>' +
        '<p class="desc">Counts toward the volume and progression of bodyweight exercises. A workout uses the latest weight on or before its date.</p>' +
        (latest ? '<p class="hint">Latest: ' + fmtNum(convertWeight(latest.weight, latest.unit, unitLabel())) + ' ' + unitLabel() +
          ' · ' + fmtDate(latest.loggedAt) + '</p>' : '<p class="hint">No bodyweight recorded yet.</p>') +
        '<form data-form="bodyweight-add" class="form-row mt-3">' +
          '<label class="field"><span class="cap">Date</span><input type="datetime-local" name="bodyweight-date" required value="' + toLocalInput(Date.now()) + '"></label>' +
          '<label class="field"><span class="cap">Bodyweight (' + unitLabel() + ')</span><input type="number" name="bodyweight-value" min="1" step="0.1" inputmode="decimal" required placeholder="0"></label>' +
          '<button type="submit" class="btn btn-primary">Add entry</button>' +
        '</form>' +
        (entries.length ? '<div class="bodyweight-list mt-3">' + entries.map(entry =>
          '<div class="bodyweight-row"><span>' + fmtDate(entry.loggedAt) + '</span><strong>' +
            fmtNum(convertWeight(entry.weight, entry.unit, unitLabel())) + ' ' + unitLabel() + '</strong>' +
            '<button type="button" class="btn btn-sm btn-danger" data-action="bodyweight-del" data-id="' + esc(entry.id) + '" aria-label="Delete bodyweight entry from ' + esc(fmtDate(entry.loggedAt)) + '">' + IC.trash + '<span class="sr-only">Delete</span></button></div>').join('') + '</div>' : '') +
      '</div>';
    }

    /* The steps are checked together (each heavier than the one before), so
       the block is a form with its own Save and status line. Add and Remove
       edit a draft that only Save commits. */
    function warmupSettingsHTML(){
      const steps = ui.warmupDraft || state.settings.warmupSteps;
      const row = (step, i) => '<div class="form-row warmup-step">' +
        '<label class="field"><span class="cap">Warm-up ' + (i + 1) + ' (% load)</span>' +
          '<input type="number" name="wu-percent" min="' + WARMUP_PERCENT_BOUNDS[0] + '" max="' + WARMUP_PERCENT_BOUNDS[1] + '" step="1" inputmode="numeric" required value="' + esc(String(step.percent)) + '"></label>' +
        '<label class="field"><span class="cap">Rest after (s)</span>' +
          '<input type="number" name="wu-rest" min="' + REST_MIN + '" max="' + REST_MAX + '" step="1" inputmode="numeric" required value="' + esc(String(step.rest)) + '"></label>' +
        (steps.length > 1 ? '<button type="button" class="btn btn-sm btn-quiet" data-action="warmup-step-remove" data-idx="' + i + '" aria-label="Remove warm-up ' + (i + 1) + '">' + IC.trash + '<span class="sr-only">Remove</span></button>' : '') +
      '</div>';
      return '<div class="setting-block">' +
        '<h3>Warm-up sets</h3>' +
        '<p class="desc">What the warm-up button adds before the first working set. Each warm-up uses the working set’s reps and a share of its load, rounded to the load step.</p>' +
        '<form data-form="warmup-save" id="warmup-form">' + steps.map(row).join('') +
          '<div class="form-actions">' +
            (steps.length < WARMUP_MAX_STEPS ? '<button type="button" class="btn btn-sm" data-action="warmup-step-add">' + IC.plus + '<span>Add warm-up</span></button>' : '') +
            '<button type="submit" class="btn btn-primary">Save warm-ups</button>' +
          '</div>' +
          '<p class="hint" id="warmup-status" role="status">' + esc(ui.warmupStatus || '') + '</p>' +
        '</form>' +
      '</div>';
    }

    /* options.open forces the state; options.defaultOpen applies until the
       person toggles the section; options.nested marks a section inside another. */
    function settingsDisclosure(id, title, summary, body, options = {}){
      const remembered = ui.settingsSections[id];
      const compact = window.matchMedia && window.matchMedia('(max-width:600px)').matches;
      const fallback = options.defaultOpen != null ? options.defaultOpen : id!=='storage'&&!compact;
      const open = options.open != null ? options.open : remembered == null ? fallback : remembered;
      return '<details class="settings-disclosure' + (options.nested ? ' is-nested' : '') + '" data-settings-section="' + esc(id) + '"' + (open ? ' open' : '') + '>' +
        '<summary><span class="settings-summary">' + esc(title) + '<small>' + esc(summary) + '</small></span></summary>' +
        body + '</details>';
    }

    function viewSettings(){
      const s = state.settings;
      return '<div class="view-head"><h1>Settings</h1></div>' +
      '<div id="storage-summary"></div>' +
      '<section class="panel" aria-label="Preferences">' +
        '<div class="setting-block">' +
          '<h3>Weights</h3><p class="desc">A new unit converts planned weights and the workout in progress. Logged history keeps its unit.</p>' +
          '<div class="radio-row" role="radiogroup" aria-label="Unit">' +
            ['kg','lb'].map(u =>
              '<label class="radio-pill"><input type="radio" name="unit" value="' + u + '" data-change="unit"' + (s.unit === u ? ' checked' : '') + '><span>' + u + '</span></label>').join('') +
          '</div>' +
          /* The step belongs with the unit it is counted in: it sets load
             suggestions and rounds warm-up loads, and has nothing to do with rest. */
          '<div class="form-row mt-4">' +
            '<label class="field rest-field"><span class="cap">Load increase step (' + unitLabel() + ')</span>' +
            '<input type="number" id="load-step" min="' + LOAD_STEP_BOUNDS[0] + '" max="' + LOAD_STEP_BOUNDS[1] + '" step="0.25" inputmode="decimal" ' +
            'data-change="load-step" value="' + s.loadStep + '">' +
            '<span class="hint">Added to the last load when a target is met, and the rounding for warm-up loads</span></label>' +
          '</div>' +
        '</div>' +
        bodyweightSettingsHTML() +
        '<div class="setting-block">' +
          '<h3>Effort tracking</h3><p class="desc">An extra column when logging sets: RPE, effort from 1 to 10, ' +
            'or RIR, the reps you had left.</p>' +
          '<div class="radio-row" role="radiogroup" aria-label="Effort metric">' +
            [['none','None'], ['rpe','RPE'], ['rir','RIR']].map(([v,label]) =>
              '<label class="radio-pill"><input type="radio" name="effort-metric" value="' + v + '" data-change="effort-metric"' + (s.effortMetric === v ? ' checked' : '') + '><span>' + label + '</span></label>').join('') +
          '</div>' +
        '</div>' +
        '<div class="setting-block">' +
          '<h3>Value picker</h3><p class="desc">Tap a field for load, reps or effort. In All sets, the last pick logs the set. In One set, tap Done. ' +
            'When off, a field opens the number pad and you tap Done.</p>' +
          '<div class="switch-row">' +
            '<label for="sw-picker"><strong>Show the value picker</strong></label>' +
            '<input class="switch" type="checkbox" id="sw-picker" data-change="setting" data-field="valuePicker"' + (s.valuePicker ? ' checked' : '') + '>' +
          '</div>' +
        '</div>' +
        '<div class="setting-block">' +
          '<div class="switch-row"><label for="sw-pin-picker"><strong>Keep picker open in All sets</strong></label>' +
          '<input class="switch" type="checkbox" id="sw-pin-picker" data-change="pin-picker"' + (pinPicker ? ' checked' : '') + '></div>' +
        '</div><div class="setting-block">' +
          '<h3>One-set view</h3><p class="desc">Shows only the next set, with plus and minus buttons and one Done button.</p>' +
          '<div class="switch-row">' +
            '<label for="sw-one-set"><strong>Show one set at a time</strong></label>' +
            '<input class="switch" type="checkbox" id="sw-one-set" data-change="one-set-view"' + (oneSetView ? ' checked' : '') + '>' +
          '</div>' +
        '</div>' +
        '<div class="setting-block">' +
          '<h3>Rest timer</h3>' +
          '<div class="form-row">' +
            '<label class="field rest-field"><span class="cap">Rest between sets (seconds)</span>' +
            '<input type="number" min="' + REST_MIN + '" max="' + REST_MAX + '" step="15" inputmode="numeric" ' +
            'data-change="default-rest" value="' + s.defaultRest + '"></label>' +
          '</div>' +
          '<div class="switch-row">' +
            '<label for="sw-autorest"><strong>Auto-start after each set</strong></label>' +
            '<input class="switch" type="checkbox" id="sw-autorest" data-change="setting" data-field="autoRest"' + (s.autoRest ? ' checked' : '') + '>' +
          '</div>' +
          '<div class="switch-row">' +
            '<label for="sw-sound"><strong>Sound when rest ends</strong><br><span class="hint">A short alarm. Screen readers announce the end either way.</span></label>' +
            '<input class="switch" type="checkbox" id="sw-sound" data-change="setting" data-field="sound"' + (s.sound ? ' checked' : '') + '>' +
          '</div>' +
          '<div class="switch-row">' +
            '<label for="sw-vibrate"><strong>Vibrate when rest ends</strong>' +
              (navigator.vibrate ? '' : '<br><span class="hint">This browser cannot vibrate. iPhones do not let web apps vibrate.</span>') + '</label>' +
            '<input class="switch" type="checkbox" id="sw-vibrate" data-change="setting" data-field="vibrate"' +
              (s.vibrate ? ' checked' : '') + (navigator.vibrate ? '' : ' disabled') + '>' +
          '</div>' +
        '</div>' +
        '<div class="setting-block">' +
          '<h3>One side at a time</h3><p class="desc">A unilateral exercise logs each set in two taps, one per side. ' +
            'This side comes first. Each side rests on its own clock.</p>' +
          '<div class="radio-row" role="radiogroup" aria-label="Starting side">' +
            [['left','Left side first'], ['right','Right side first']].map(([v,label]) =>
              '<label class="radio-pill"><input type="radio" name="unilateral-start" value="' + v + '" data-change="unilateral-start"' + (s.unilateralStart === v ? ' checked' : '') + '><span>' + label + '</span></label>').join('') +
          '</div>' +
        '</div>' +
        warmupSettingsHTML() +
        '<div class="setting-block">' +
          '<h3>Appearance</h3>' +
          '<label class="field theme-field"><span class="cap">Theme</span><select id="themeChoice" data-change="theme">' +
            THEMES.map(t => '<option value="' + t.id + '"' + (s.theme === t.id ? ' selected' : '') + '>' + t.label + '</option>').join('') +
          '</select></label>' +
        '</div>' +
      '</section>' +
      '<section class="panel mt-4" aria-label="Data">' +
        /* The shared Backups & cloud storage panel mounts here after render.
           It opens by itself when a recovery copy needs attention. */
        settingsDisclosure('storage', 'Backups & cloud storage', cloudSummaryText(), '<div id="storage-panel" class="setting-block"></div>',
          {defaultOpen:storageAttention()}) +
        settingsDisclosure('transfer', 'Transfer templates & history', 'Import or export either data set',
        '<div class="setting-block">' +
          '<div class="block-head">' +
            '<h3>Transfer templates &amp; history</h3>' +
            '<button type="button" class="icon-btn" data-action="schema-open" ' +
              'aria-label="File format and sample files" title="File format and sample files">' + IC.help + '</button>' +
          '</div>' +
          '<p class="desc">Imports merge into this browser. Template imports add missing exercises, and a template can plan each set: warm-ups, working, top and back-off sets with their own load and target. Exercises carry a muscle group for spacing warnings. History reports new workouts, existing copies, invalid entries and ID conflicts separately; local workouts win conflicts.</p>' +
          '<div class="transfer-grid">' +
            '<div class="transfer-group" role="group" aria-labelledby="transfer-routines-title">' +
              '<h4 id="transfer-routines-title">Templates</h4>' +
              '<div class="transfer-actions">' +
                '<button type="button" class="btn" data-action="export-routines" aria-label="Export templates">' + IC.down + '<span>Export</span></button>' +
                '<label class="file-btn"><span>' + IC.up + ' Import</span><input type="file" accept=".json,application/json" data-change="import-routines" aria-label="Import templates from a JSON file"></label>' +
              '</div>' +
            '</div>' +
            '<div class="transfer-group" role="group" aria-labelledby="transfer-history-title">' +
              '<h4 id="transfer-history-title">Workout history</h4>' +
              '<div class="transfer-actions">' +
                '<button type="button" class="btn" data-action="export-history" aria-label="Export workout history">' + IC.down + '<span>Export</span></button>' +
                '<label class="file-btn"><span>' + IC.up + ' Import</span><input type="file" accept=".json,application/json" data-change="import-history" aria-label="Import workout history from a JSON file"></label>' +
              '</div>' +
              (historyExerciseIdentities().some(x => !exerciseById(x.id))
                ? '<button type="button" class="btn btn-sm mt-2" data-action="history-links-open">Review progression series' +
                    (unresolvedHistoryExercises().length ? ' (' + unresolvedHistoryExercises().length + ')' : '') + '</button>'
                : '') +
            '</div>' +
          '</div>' +
          historyImportSummaryHTML() +
        '</div>') +
        settingsDisclosure('app-updates', 'App updates', 'Version ' + (document.querySelector('meta[name="app-version"]')?.content || 'development'),
          '<div id="app-update-controls"></div>') +
        settingsDisclosure('danger', 'Advanced & destructive actions', 'Clear workout history',
        '<div class="setting-block">' +
          '<h3 class="danger-heading">Workout data</h3>' +
          '<p class="desc">Removes finished workouts after saving a recovery copy. Bodyweight entries, exercises, templates and settings are kept. Finish or discard any saved workout first; cloud uploads stay paused for review.</p>' +
          '<button type="button" class="btn btn-danger" data-action="clear-workouts">' + IC.trash + '<span>Clear workout data…</span></button>' +
        '</div>') +
      '</section>';
    }
    return {viewSettings};
  }
  return {render:context=>templates(context).viewSettings()};
})();
