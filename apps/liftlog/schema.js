/* What Liftlog's saved data looks like: the values each field may hold, the
   check every load, restore and cloud copy passes, and the upgrades from older
   versions. No screen, no storage and no app state here, so tests run it
   without a browser. */
/* exported LiftlogSchema */
const LiftlogSchema = (() => {
const deepCopy = typeof structuredClone === 'function'
  ? (o => structuredClone(o))
  : (o => JSON.parse(JSON.stringify(o)));
/* Numeric coercion used by every form field and every importer:
   blank / null / non-numeric all collapse to null. */
function toNum(v){
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}
function clamp(n, lo, hi){ return Math.min(hi, Math.max(lo, n)); }
/* IDs are opaque strings, not HTML or CSS selectors. Control characters cannot
   round-trip through HTML attributes; punctuation, quotes and Unicode can. */
function validId(id){
  return typeof id === 'string' && !!id.trim() && !/[\u0000-\u001f\u007f]/.test(id);
}
/* How an exercise is measured. Bodyweight sets can carry separate added load. */
const UNITS = ['kg','lb','bw','time'];
const isUnit = u => UNITS.indexOf(u) !== -1;
const exerciseMeasureKind = unit => unit === 'time' ? 'time' : unit === 'bw' ? 'bodyweight' : 'weighted';
const EXERCISE_CATEGORIES = ['Push','Pull','Legs','Hinge','Core','Cardio','Other'];
function normalizeCategory(value, name){
  const raw = String(value || '').trim().toLowerCase();
  const n = String(name || '').toLowerCase();
  if (['push','chest','shoulders','triceps'].includes(raw)) return 'Push';
  if (['pull','back','biceps'].includes(raw)) return 'Pull';
  if (['legs','leg','quads','quadriceps','calves','glutes'].includes(raw)) return 'Legs';
  if (['hinge','posterior','hamstrings'].includes(raw)) return 'Hinge';
  if (raw === 'core' || /plank|crunch|ab /.test(n)) return 'Core';
  if (raw === 'cardio') return 'Cardio';
  const exact = EXERCISE_CATEGORIES.find(x => x.toLowerCase() === raw);
  return exact || 'Other';
}
function inferMovementFamily(name, category){
  const n = String(name || '').toLowerCase(), c = normalizeCategory(category, name);
  if (c === 'Push') return /shoulder|overhead|military/.test(n) ? 'vertical_push' : 'horizontal_push';
  if (c === 'Pull') return /pull.?up|chin.?up|pulldown|lat pull/.test(n) ? 'vertical_pull' : /row/.test(n) ? 'horizontal_pull' : 'other';
  if (c === 'Hinge') return 'hinge';
  if (c === 'Legs') return /deadlift|romanian|hip hinge|hip thrust|glute bridge|good morning/.test(n) ? 'hinge' : 'squat';
  if (c === 'Core') return 'core';
  if (c === 'Cardio') return 'cardio';
  return 'other';
}
/* The muscle group an exercise loads, for spacing exercises apart: one that
   starts less than 3:00 after its group's last working set is a conflict. The
   default comes from the movement family; an exercise's own `group` overrides it. `none` takes an exercise out
   of every rule (rehab work, arm isolation). Unclassified families default to
   none, so an unknown movement never raises a warning. */
const EXERCISE_GROUPS = ['press', 'back', 'quads', 'posterior', 'core', 'none'];
const GROUP_BY_FAMILY = { horizontal_push:'press', vertical_push:'press', horizontal_pull:'back', vertical_pull:'back',
  squat:'quads', hinge:'posterior', core:'core' };
/* Why an exposure is left out of progression (excludeFromProgression.reason). */
const EXCLUDE_REASONS = { 'order-conflict':'Order conflict', sleep:'Sleep', illness:'Illness', injury:'Injury', other:'Other' };
function defaultGroup(family){ return GROUP_BY_FAMILY[String(family || '').trim()] || 'none'; }
function normalizeGroup(value){ return EXERCISE_GROUPS.includes(value) ? value : null; }
function normalizeLoadMode(mode, unit){
  const kind = exerciseMeasureKind(unit);
  if (kind === 'time') return 'duration';
  if (kind === 'bodyweight') return 'bodyweight_added';
  return ['total','per_hand','machine_stack'].includes(mode) ? mode : 'total';
}
function progressionContract(ex){
  if (!ex) return null;
  return {
    kind:exerciseMeasureKind(ex.unit),
    loadMode:normalizeLoadMode(ex.loadMode, ex.unit),
    equipmentKey:String(ex.equipmentKey || '').trim().toLowerCase(),
    movementFamily:String(ex.movementFamily || inferMovementFamily(ex.name, ex.category))
  };
}
function sameProgressionContract(a, b){
  const x = progressionContract(a), y = progressionContract(b);
  if (!x || !y || x.kind !== y.kind || x.loadMode !== y.loadMode) return false;
  if (x.loadMode === 'machine_stack') return !!x.equipmentKey && x.equipmentKey === y.equipmentKey;
  return x.equipmentKey === y.equipmentKey;
}
/* kg/lb is a display preference, not a property of one movement. Exercise
   definitions store the active display unit only as the legacy representation
   of "weighted"; logged sets remain the source of truth for their actual unit. */
const normalizedExerciseUnit = (unit, displayUnit) =>
  exerciseMeasureKind(unit) === 'weighted' ? (displayUnit === 'lb' ? 'lb' : 'kg') : unit;
/* Rest timer bounds, shared by the settings field and the routine editor. */
const REST_MIN = 15, REST_MAX = 600;
/* The two sides of a unilateral set, in the words and letters the app shows. */
const SIDES = ['left', 'right'];
const SIDE_LETTER = { left:'L', right:'R' };

/* Routine item bounds, applied on save and on import alike. */
const ITEM_LIMITS = { sets:[1,12], reps:[0,999] };
/* A planned set's role besides warm-up (which is countForVolume/countForPR). */
const SET_ROLES = ['top', 'backoff'];
/* Two kinds of routine pair share one set of rules. Either-of: perform one of
   the two. Superset: perform both, alternating set by set. An item belongs to
   at most one pair; either-of wins a conflict because it is the older contract. */
const PAIR_KEYS = ['eitherOf', 'supersetOf'];
function normalizeRestSeconds(value){
  const n = toNum(value);
  return n == null || n <= 0 ? null : clamp(Math.round(n), REST_MIN, REST_MAX);
}
/* The one guard every stored URL passes through before it can reach an href.
   esc() is not enough on its own here: `javascript:alert(1)` contains nothing
   escapable, so it would survive escaping intact and run on click. Only http
   and https get through; anything else — a bad parse, a data:, a javascript:,
   a mailto: — becomes the empty string, which every caller reads as "no link".

   A bare `example.com/how-to` is what a person actually types, so it is given
   https:// rather than refused; the scheme is then ours, not theirs. */
const URL_MAX = 500;
function safeUrl(raw){
  const s = String(raw == null ? '' : raw).trim();
  if (!s || s.length > URL_MAX) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s;
  let u;
  try{ u = new URL(withScheme); }catch(e){ return ''; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  /* new URL() will percent-encode almost anything into a hostname — a typed
     sentence becomes https://not%20a%20url/ and looks accepted. A real host
     has dot-separated labels (or is an IP), so require that rather than trust
     the parse. */
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(u.hostname)) return '';
  return u.href.length > URL_MAX ? '' : u.href;
}
/* Every path that can create or edit a set uses these bounds: live logging,
   history editing, transfer import and full-backup restore. HTML min/max is
   only a keyboard hint and cannot be the data invariant. */
function normalizeSetNumber(field, raw){
  const n = toNum(raw);
  if (n == null) return null;
  if (field === 'weight' || field === 'addedWeight' || field === 'durationSeconds') return n < 0 ? null : n;
  if (field === 'reps') return Math.max(0, Math.round(n));
  if (field === 'rpe') return clamp(n, 1, 10);
  if (field === 'rir') return clamp(Math.round(n), 0, 10);
  return n;
}
function normalizeSetMeasurements(set){
  ['weight','addedWeight','reps','durationSeconds','rpe','rir'].forEach(field => {
    if (field in set) set[field] = normalizeSetNumber(field, set[field]);
  });
  /* Distance was briefly accepted by the transfer parser without any way to
     log or edit it. Do not retain fields the application cannot manage. */
  delete set.distance;
  delete set.distanceUnit;
  if (set.unit === 'bw'){
    set.weight = null;
    set.addedWeightUnit = set.addedWeightUnit === 'lb' ? 'lb' : 'kg';
  } else {
    delete set.addedWeight;
    delete set.addedWeightUnit;
  }
  return set;
}
function normalizeBodyweightEntry(entry){
  if (!entry) return null;
  const loggedAt = toNum(entry.loggedAt), weight = toNum(entry.weight);
  if (!validId(String(entry.id || '')) || loggedAt == null ||
      !Number.isFinite(new Date(loggedAt).getTime()) || !(weight > 0)) return null;
  return { id:String(entry.id), loggedAt, weight, unit:entry.unit === 'lb' ? 'lb' : 'kg' };
}
const SCHEMA_VERSION = 19;  /* v3: sets carry durationSeconds (time no longer overloads reps)
                               + countForVolume / countForPR split execution from analytics
                               v4: settings carry effortMetric ('none'|'rpe'|'rir'), sets carry rir
                               v5: library exercises carry url (how to perform the movement)
                               v6: rest is settings.defaultRest alone — items[].rest and
                                   exercises[].restSeconds are gone
                               v7: routine items can share an eitherOf pair key
                               v8: routine/workout targets carry a rep range and optional target RIR
                               v9: exerciseLinks connect historical IDs to current Library exercises
                               v10: dated bodyweights and added load on bodyweight sets
                               v11: archive, load convention, equipment and movement family
                               v12: per-series load cue preferences
                               v13: routine items can share a supersetOf pair key
                               v14: routines can be one-off plans (plan, plannedFor)
                               v15: library exercises can override the rest length (restSeconds)
                               v16: library exercises carry instructions (Markdown text)
                               v17: library exercises can be straight sets only; routines can keep a flagged superset
                               v18: library exercises can rest between sides (sideRestSeconds); sets carry leftDoneAt
                               v19: exercises[].unilateral replaces sideRestSeconds; sets carry firstSide and firstSideAt
                                    in place of leftDoneAt; settings.unilateralStart picks the first side */
const EXPORT_SCHEMA = '1.19.0'; /* version of the documented import/export contract — 1.1: sets[].rir;
                                  1.2: exercises[].url; 1.3: per-item rest dropped; 1.4: items[].eitherOf;
                                  1.5: lower/upper rep targets and optional target RIR;
                                  1.6: reversible historical exercise links;
                                  1.7: bodyweights plus sets[].addedWeight/unit, distance removed;
                                  1.8: settings.lastModifiedAt for automatic remote backup/restore;
                                  1.9: archived/loadMode/equipmentKey/movementFamily exercise metadata;
                                  1.10: progressionPreferences in full backups and history transfers;
                                  1.11: items[].supersetOf; 1.12: routines[].plan/plannedFor;
                                  1.13: exercises[].restSeconds; 1.14: exercises[].instructions;
                                  1.15: items[].setPlan and items[].implementCount, sets[].role and
                                  per-set targets (optional: older versions read the item summary);
                                  1.16: exercises[].group and workout exercises[].excludeFromProgression;
                                  1.17: exercises[].straightSetsOnly and routines[].keptSupersets;
                                  1.18: exercises[].sideRestSeconds and sets[].leftDoneAt;
                                  1.19: exercises[].unilateral, sets[].firstSide/firstSideAt, settings.unilateralStart */
/* The optional per-set effort field shown when logging: 'none' hides it,
   otherwise it's whichever of RPE (Rate of Perceived Exertion) or RIR (Reps
   In Reserve) the lifter prefers — the two are inverses of roughly the same
   scale, so only one is shown at a time rather than both. */
const EFFORT_METRICS = ['none', 'rpe', 'rir'];
/* The load a suggestion adds, in the display unit: the smallest plate pair
   on a bar, and a step most stacks can make. */
const LOAD_STEP_DEFAULT = { kg:2.5, lb:5 };
const LOAD_STEP_BOUNDS = [0.25, 50];
/* Warm-up sets, lightest first: a share of the first working set's load and
   the rest that follows the set. */
const WARMUP_STEPS_DEFAULT = [{ percent:50, rest:60 }, { percent:75, rest:120 }];
const WARMUP_PERCENT_BOUNDS = [5, 95], WARMUP_MAX_STEPS = 4;
/* Steps that are not a number, out of bounds or not heavier than the one
   before are dropped; nothing usable left means the default steps. */
function normalizeWarmupSteps(steps){
  const out = [];
  for (const step of Array.isArray(steps) ? steps : []){
    const percent = toNum(step && step.percent), rest = toNum(step && step.rest);
    if (percent == null || rest == null || percent < WARMUP_PERCENT_BOUNDS[0] || percent > WARMUP_PERCENT_BOUNDS[1]) continue;
    if (out.length && percent <= out[out.length - 1].percent) continue;
    out.push({ percent:Math.round(percent), rest:clamp(Math.round(rest), REST_MIN, REST_MAX) });
  }
  return (out.length ? out : WARMUP_STEPS_DEFAULT).slice(0, WARMUP_MAX_STEPS).map(step => ({ ...step }));
}
function defaultSettings(){
  return { theme:'system', unit:'kg', defaultRest:90, autoRest:true, sound:true, vibrate:true, effortMetric:'none', valuePicker:true, unilateralStart:'left',
           warmupSteps:normalizeWarmupSteps(WARMUP_STEPS_DEFAULT),
           loadStep:LOAD_STEP_DEFAULT.kg, lastFileBackupAt:null, lastModifiedAt:null, seededAt:null, historyLinksDismissedKey:'' };
}

/* The app supplies what the data rules share with its screens: the routine
   controller (plan fields, set plans, pairs) and the workout controller (the
   place in a superset), both read when needed because a load runs while the app
   is still being set up; the sample library, which version 1 data is upgraded
   to; and the size limits of a file or cloud copy. */
function create(app){
/* Validate the complete candidate before migrations or state replacement. The
   structure is the same for legacy exports (which had no app/kind markers).
   Optional newer fields may be absent; missing collections are never silently
   interpreted as empty, and dangling exercise references are legal after a
   library deletion. ID uniqueness follows the scopes used by action handlers. */
function validateBackup(s){
  const fail = (path, expected) => { throw new Error(path + ': expected ' + expected); };
  const object = (v, path) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail(path, 'an object');
  };
  const array = (v, path) => { if (!Array.isArray(v)) fail(path, 'an array'); };
  const text = (v, path, required = false) => {
    if (required ? typeof v !== 'string' || !v.trim() : v != null && typeof v !== 'string')
      fail(path, required ? 'a nonempty string' : 'a string or null');
  };
  const number = (v, path, required = false) => {
    if ((required || v != null) && (typeof v !== 'number' || !Number.isFinite(v))) fail(path, 'a finite number');
  };
  const fields = (o, path, keys, check) => keys.forEach(key => check(o[key], path + '.' + key));
  const bool = (v, path) => { if (v != null && typeof v !== 'boolean') fail(path, 'a boolean'); };
  const id = (v, path, seen) => {
    if (!validId(v)) fail(path, 'a nonempty ID without control characters');
    if (seen){ if (seen.has(v)) fail(path, 'a unique ID'); seen.add(v); }
  };
  const timestamp = (v, path, required = false) => {
    number(v, path, required);
    if (v != null && !Number.isFinite(new Date(v).getTime())) fail(path, 'a valid epoch timestamp');
  };
  object(s, 'backup');
  if (!Number.isInteger(s.version) || s.version < 1 || s.version > SCHEMA_VERSION)
    fail('version', 'an integer from 1 to ' + SCHEMA_VERSION + ' (newer backups need a newer Liftlog)');
  if (s.app != null && s.app !== 'liftlog') fail('app', 'liftlog');
  if (s.kind != null && s.kind !== 'backup') fail('kind', 'backup');
  ['exercises', 'routines', 'workouts'].forEach(key => array(s[key], key));
  if (s.bodyweights != null) array(s.bodyweights, 'bodyweights');
  if (s.exerciseLinks != null) array(s.exerciseLinks, 'exerciseLinks');
  if (s.historySeparateIds != null) array(s.historySeparateIds, 'historySeparateIds');
  if (s.progressionPreferences != null) array(s.progressionPreferences, 'progressionPreferences');
  if (s.settings != null){
    object(s.settings, 'settings');
    fields(s.settings, 'settings', ['theme', 'unit', 'effortMetric', 'historyLinksDismissedKey', 'unilateralStart'], text);
    fields(s.settings, 'settings', ['defaultRest', 'loadStep', 'lastFileBackupAt', 'lastModifiedAt', 'seededAt'], number);
    fields(s.settings, 'settings', ['autoRest', 'sound', 'vibrate', 'valuePicker'], bool);
    if (s.settings.warmupSteps != null){
      array(s.settings.warmupSteps, 'settings.warmupSteps');
      s.settings.warmupSteps.forEach((step, i) => {
        const here = 'settings.warmupSteps[' + i + ']'; object(step, here);
        fields(step, here, ['percent', 'rest'], number);
      });
    }
    if (s.settings.lastModifiedAt != null && (!Number.isSafeInteger(s.settings.lastModifiedAt) || s.settings.lastModifiedAt < 0 || s.settings.lastModifiedAt > 8640000000000000))
      fail('settings.lastModifiedAt', 'a nonnegative integer epoch revision');
  }
  const exercises = new Set(), routines = new Set(), workouts = new Set(), bodyweights = new Set();
  (s.bodyweights || []).forEach((entry, i) => {
    const path = 'bodyweights[' + i + ']'; object(entry, path);
    id(entry.id, path + '.id', bodyweights);
    timestamp(entry.loggedAt, path + '.loggedAt', true);
    number(entry.weight, path + '.weight', true);
    text(entry.unit, path + '.unit', true);
  });
  s.exercises.forEach((e, i) => {
    const path = 'exercises[' + i + ']'; object(e, path);
    id(e.id, path + '.id', exercises); text(e.name, path + '.name', true);
    fields(e, path, ['category', 'unit', 'notes', 'instructions', 'url', 'loadMode', 'equipmentKey', 'movementFamily'], text);
    if (typeof e.instructions === 'string' && e.instructions.length > WorkoutMarkdown.MAX_LENGTH)
      fail(path + '.instructions', 'at most ' + WorkoutMarkdown.MAX_LENGTH + ' characters');
    number(e.restSeconds, path + '.restSeconds');
    number(e.sideRestSeconds, path + '.sideRestSeconds');
    bool(e.unilateral, path + '.unilateral');
    if (e.group != null && !EXERCISE_GROUPS.includes(e.group)) fail(path + '.group', 'one of ' + EXERCISE_GROUPS.join(', '));
    bool(e.archived, path + '.archived');
    bool(e.straightSetsOnly, path + '.straightSetsOnly');
  });
  const linkSources = new Set();
  (s.exerciseLinks || []).forEach((link, i) => {
    const path = 'exerciseLinks[' + i + ']'; object(link, path);
    id(link.sourceId, path + '.sourceId'); id(link.targetId, path + '.targetId');
    if (link.sourceId === link.targetId) fail(path, 'different source and target IDs');
    if (linkSources.has(link.sourceId)) fail(path + '.sourceId', 'a unique source ID');
    linkSources.add(link.sourceId);
  });
  const separateIds = new Set();
  (s.historySeparateIds || []).forEach((value, i) => {
    id(value, 'historySeparateIds[' + i + ']');
    if (separateIds.has(value)) fail('historySeparateIds[' + i + ']', 'a unique ID');
    separateIds.add(value);
  });
  const preferenceIds = new Set();
  (s.progressionPreferences || []).forEach((pref, i) => {
    const path = 'progressionPreferences[' + i + ']'; object(pref, path);
    id(pref.exerciseId, path + '.exerciseId', preferenceIds);
    bool(pref.loadCuesOff, path + '.loadCuesOff');
    text(pref.dismissedExposureKey, path + '.dismissedExposureKey');
  });
  s.routines.forEach((r, i) => {
    const path = 'routines[' + i + ']'; object(r, path);
    id(r.id, path + '.id', routines); text(r.name, path + '.name', true);
    bool(r.plan, path + '.plan');
    if (r.keptSupersets != null){
      array(r.keptSupersets, path + '.keptSupersets');
      r.keptSupersets.forEach((v, k) => text(v, path + '.keptSupersets[' + k + ']', true));
    }
    if (r.plannedFor != null && !app.routines().validPlanDay(r.plannedFor)) fail(path + '.plannedFor', 'a calendar day as YYYY-MM-DD');
    array(r.items, path + '.items');
    const items = new Set();
    r.items.forEach((it, j) => {
      const at = path + '.items[' + j + ']'; object(it, at);
      id(it.id, at + '.id', items); id(it.exerciseId, at + '.exerciseId');
      fields(it, at, ['sets', 'reps', 'repsMin', 'repsMax', 'targetRir', 'weight', 'rest', 'implementCount'], number);
      if (it.setPlan != null){
        array(it.setPlan, at + '.setPlan');
        it.setPlan.forEach((e, k) => {
          const here = at + '.setPlan[' + k + ']'; object(e, here);
          const types = app.routines().SET_PLAN_TYPES;
          if (!types.includes(e.type)) fail(here + '.type', 'one of ' + types.join(', '));
          fields(e, here, ['weight', 'reps', 'repsMin', 'repsMax', 'targetRir', 'restSec'], number);
        });
        const work = it.setPlan.filter(e => e.type !== 'warmup').length;
        if (!work) fail(at + '.setPlan', 'at least one non-warm-up set');
        if (it.sets != null && it.sets !== work) fail(at + '.sets', 'the number of non-warm-up setPlan entries (' + work + ')');
      }
      text(it.eitherOf, at + '.eitherOf');
      text(it.supersetOf, at + '.supersetOf');
    });
  });
  const workout = (w, path, active = false) => {
    object(w, path); id(w.id, path + '.id', workouts);
    if (w.routineId != null) id(w.routineId, path + '.routineId');
    fields(w, path, ['routineName', 'notes'], text);
    timestamp(w.startedAt, path + '.startedAt', true);
    timestamp(w.finishedAt, path + '.finishedAt');
    array(w.exercises, path + '.exercises');
    if (w.currentExerciseIndex != null && (!Number.isInteger(w.currentExerciseIndex) ||
        w.currentExerciseIndex < 0 || (active && w.currentExerciseIndex > w.exercises.length)))
      fail(path + '.currentExerciseIndex', 'an exercise index from 0 to ' + w.exercises.length);
    if (w.supersetSide != null && (!Number.isInteger(w.supersetSide) || w.supersetSide < 0))
      fail(path + '.supersetSide', 'a nonnegative integer');
    fields(w, path, ['skipRestWarning'], bool);
    const restTimer = (t, at) => {
      object(t, at);
      fields(t, at, ['key', 'label', 'group'], text);
      fields(t, at, ['seconds', 'total', 'remaining', 'endsAt'], number);
      fields(t, at, ['running', 'done'], bool);
    };
    if (w.timer != null) restTimer(w.timer, path + '.timer');
    if (w.restTimers != null){
      array(w.restTimers, path + '.restTimers');
      w.restTimers.forEach((t, i) => restTimer(t, path + '.restTimers[' + i + ']'));
    }
    const sets = new Set();
    w.exercises.forEach((ex, i) => {
      const at = path + '.exercises[' + i + ']'; object(ex, at);
      if (ex.exerciseId != null) id(ex.exerciseId, at + '.exerciseId');
      fields(ex, at, ['name', 'category', 'unit', 'notes', 'eitherOf', 'supersetOf', 'loadMode', 'equipmentKey', 'movementFamily'], text);
      fields(ex, at, ['plannedSets', 'targetReps', 'targetRepsMin', 'targetRepsMax', 'targetRir', 'targetWeight', 'restSeconds', 'implementCount'], number);
      bool(ex.skipped, at + '.skipped');
      if (ex.excludeFromProgression != null){
        object(ex.excludeFromProgression, at + '.excludeFromProgression');
        if (!EXCLUDE_REASONS[ex.excludeFromProgression.reason])
          fail(at + '.excludeFromProgression.reason', 'one of ' + Object.keys(EXCLUDE_REASONS).join(', '));
        text(ex.excludeFromProgression.note, at + '.excludeFromProgression.note');
      }
      array(ex.sets, at + '.sets');
      ex.sets.forEach((set, j) => {
        const here = at + '.sets[' + j + ']'; object(set, here);
        id(set.id, here + '.id', sets);
        fields(set, here, ['weight', 'addedWeight', 'reps', 'durationSeconds', 'rpe', 'rir', 'distance', 'restSeconds', 'targetRepsMin', 'targetRepsMax', 'targetRir'], number);
        if (set.role != null && !SET_ROLES.includes(set.role)) fail(here + '.role', 'one of ' + SET_ROLES.join(', '));
        timestamp(set.completedAt, here + '.completedAt');
        timestamp(set.leftDoneAt, here + '.leftDoneAt');
        timestamp(set.firstSideAt, here + '.firstSideAt');
        if (set.firstSide != null && !SIDES.includes(set.firstSide)) fail(here + '.firstSide', 'one of ' + SIDES.join(', '));
        fields(set, here, ['unit', 'setType', 'addedWeightUnit', 'distanceUnit'], text);
        fields(set, here, ['completed', 'countForVolume', 'countForPR', 'includeInVolume'], bool);
      });
    });
  };
  s.workouts.forEach((w, i) => workout(w, 'workouts[' + i + ']'));
  if (s.activeWorkout != null) workout(s.activeWorkout, 'activeWorkout', true);
}
function prepareBackup(obj, options){
  if (!options || !options.local) app.enforceLimits(obj);
  validateBackup(obj);
  const candidate = deepCopy(obj); // migration/normalization must not mutate the caller
  migrateState(candidate);
  normalizeState(candidate);
  /* File-envelope metadata describes one transfer, not the application state.
     Keeping it in state lets an old restored schemaVersion/exportedAt overwrite
     the fresh values on the next export. */
  ['app','kind','schemaVersion','source','exportedAt'].forEach(key => { delete candidate[key]; });
  validateBackup(candidate);
  if (!options || !options.local) app.enforceLimits(candidate);
  return candidate;
}
/* Startup and both restore paths must run the same migration chain. */
function migrateState(s){
  if (s.version === 1) migrateToV2(s);
  if (s.version === 2) migrateToV3(s);
  if (s.version === 3) migrateToV4(s);
  if (s.version === 4) migrateToV5(s);
  if (s.version === 5) migrateToV6(s);
  if (s.version === 6) s.version = 7; // optional eitherOf: old routines need no conversion
  if (s.version === 7) migrateToV8(s);
  if (s.version === 8) migrateToV9(s);
  if (s.version === 9) migrateToV10(s);
  if (s.version === 10) migrateToV11(s);
  if (s.version === 11) migrateToV12(s);
  if (s.version === 12) s.version = 13; // optional supersetOf: old routines need no conversion
  if (s.version === 13) s.version = 14; // optional plan fields: old routines stay stable routines
  if (s.version === 14) s.version = 15; // optional rest override: old exercises use Settings
  if (s.version === 15) s.version = 16; // optional instructions: old exercises have none
  if (s.version === 16) s.version = 17; // optional straightSetsOnly and keptSupersets: older data has none, which means false and none kept
  if (s.version === 17) s.version = 18; // optional sideRestSeconds and leftDoneAt: older exercises train both sides together
  if (s.version === 18) s.version = 19; // normalizeState turns sideRestSeconds into unilateral and leftDoneAt into firstSide/firstSideAt
  return s;
}
/* v1 shipped an earlier seed library/routines. v2 refreshes both to the
   current sample data, but keeps logged workouts and prefs untouched. */
function migrateToV2(s){
  s.exercises = app.sampleExercises();
  s.routines = app.sampleRoutines(s.exercises);
  s.version = 2;
}
/* v2 timed sets abused `reps` to hold seconds. v3 gives them durationSeconds
   and keeps `reps` a pure integer count, so rep aggregates stay correct. */
function migrateToV3(s){
  const fix = w => (w && Array.isArray(w.exercises)) && w.exercises.forEach(ex => {
    const exTime = ex.unit === 'time';
    (ex.sets || []).forEach(set => {
      const time = set.unit === 'time' || (exTime && set.unit == null);
      if (time && set.durationSeconds == null){
        set.durationSeconds = set.reps != null ? Number(set.reps) : null;
        set.reps = null;
      }
      set.unit = set.unit || ex.unit || 'kg';
    });
  });
  (s.workouts || []).forEach(fix);
  fix(s.activeWorkout);
  s.version = 3;
}
/* v3 had no per-set effort field beyond RPE and no way to turn it off. v4
   adds a settings-level choice (None / RPE / RIR); installs that already had
   logged RPE values keep seeing that column instead of losing it. */
function migrateToV4(s){
  const setHasRpe = set => set && set.rpe != null;
  const exHasRpe = ex => (ex && ex.sets || []).some(setHasRpe);
  const woHasRpe = w => (w && w.exercises || []).some(exHasRpe);
  const hadRpe = (s.workouts || []).some(woHasRpe) || woHasRpe(s.activeWorkout);
  s.settings = s.settings || {};
  s.settings.effortMetric = hadRpe ? 'rpe' : 'none';
  s.version = 4;
}
/* v5 adds a per-exercise instructions link. Nothing to convert — the field is
   new and empty — but the version has to move so a v5 file is never handed to
   a v4 build, which would drop the links on its next save. */
function migrateToV5(s){
  (s.exercises || []).forEach(e => { if (e) e.url = ''; });
  s.version = 5;
}
/* v6 makes settings.defaultRest the only rest length there is. The per-item
   and per-exercise copies are removed rather than left unread: a number still
   sitting in the file that nothing honours is the same confusion in a new
   place. Logged sessions lose nothing that was ever shown — restSeconds was
   the plan for a rest, never a record of one.

   This is one-way. Hand-tuned rest lengths are not recoverable from a migrated
   file, only from a backup taken before the upgrade. */
function migrateToV6(s){
  (s.routines || []).forEach(r => (r && r.items || []).forEach(it => { if (it) delete it.rest; }));
  const strip = w => (w && Array.isArray(w.exercises)) &&
    w.exercises.forEach(ex => { if (ex) delete ex.restSeconds; });
  (s.workouts || []).forEach(strip);
  strip(s.activeWorkout);
  s.version = 6;
}
/* v8 replaces a single target with a lower/upper range. Copying the old value
   into both bounds preserves every existing prescription exactly. Workout
   blocks receive the same treatment so an active session and exported history
   keep the plan that was in force when they were created. */
function migrateToV8(s){
  (s.routines || []).forEach(r => (r && r.items || []).forEach(it => {
    if (!it) return;
    const legacy = it.reps;
    if (it.repsMin == null) it.repsMin = legacy;
    if (it.repsMax == null) it.repsMax = legacy;
    delete it.reps;
  }));
  const convert = w => (w && Array.isArray(w.exercises)) && w.exercises.forEach(ex => {
    if (!ex) return;
    const legacy = ex.targetReps;
    if (ex.targetRepsMin == null && legacy != null) ex.targetRepsMin = legacy;
    if (ex.targetRepsMax == null && legacy != null) ex.targetRepsMax = legacy;
    delete ex.targetReps;
  });
  (s.workouts || []).forEach(convert);
  convert(s.activeWorkout);
  s.version = 8;
}
function migrateToV9(s){
  s.exerciseLinks = [];
  s.historySeparateIds = [];
  s.version = 9;
}
function migrateToV10(s){
  s.bodyweights = [];
  const migrateWorkout = w => (w && w.exercises || []).forEach(ex => {
    (ex.sets || []).forEach(set => {
      if (set.unit === 'bw' && set.weight != null){
        set.addedWeight = set.weight;
        set.addedWeightUnit = s.settings && s.settings.unit === 'lb' ? 'lb' : 'kg';
        set.weight = null;
      }
      delete set.distance;
      delete set.distanceUnit;
    });
  });
  (s.workouts || []).forEach(migrateWorkout);
  migrateWorkout(s.activeWorkout);
  s.version = 10;
}
function migrateToV11(s){
  const normalizeDefinition = ex => {
    if (!ex) return;
    ex.category = normalizeCategory(ex.category, ex.name);
    ex.movementFamily = String(ex.movementFamily || inferMovementFamily(ex.name, ex.category));
    ex.loadMode = normalizeLoadMode(ex.loadMode, ex.unit);
    ex.equipmentKey = String(ex.equipmentKey || '');
    ex.archived = !!ex.archived;
  };
  (s.exercises || []).forEach(normalizeDefinition);
  const workout = w => (w && w.exercises || []).forEach(ex => {
    ex.movementFamily = String(ex.movementFamily || inferMovementFamily(ex.name, ex.category));
    ex.loadMode = normalizeLoadMode(ex.loadMode, ex.unit);
    ex.equipmentKey = String(ex.equipmentKey || '');
  });
  (s.workouts || []).forEach(workout);
  workout(s.activeWorkout);
  s.version = 11;
}
function migrateToV12(s){
  s.progressionPreferences = [];
  s.version = 12;
}
/* A unilateral set keeps when its first side was logged and which side that
   was. v18 only knew left first (leftDoneAt). */
function normalizeSetSides(set){
  if (set.firstSideAt == null && set.leftDoneAt > 0){ set.firstSideAt = set.leftDoneAt; set.firstSide = 'left'; }
  delete set.leftDoneAt;
  if (!(set.firstSideAt > 0)){ delete set.firstSideAt; delete set.firstSide; return; }
  if (!SIDES.includes(set.firstSide)) set.firstSide = 'left';
}
/* Anything reachable from disk or an import file gets clamped to a known value
   here, so the render layer never has to defend against stray strings. */
function normalizeState(s){
  const d = defaultSettings();
  const set = { ...d, ...s.settings };
  set.theme = WorkoutUI.themes.some(t => t.id === set.theme) ? set.theme : d.theme;
  set.unit = set.unit === 'lb' ? 'lb' : 'kg';
  set.defaultRest = clamp(Math.round(toNum(set.defaultRest) || d.defaultRest), REST_MIN, REST_MAX);
  set.loadStep = toNum(set.loadStep) > 0 ? clamp(toNum(set.loadStep), ...LOAD_STEP_BOUNDS) : LOAD_STEP_DEFAULT[set.unit];
  set.autoRest = !!set.autoRest;
  set.sound = !!set.sound;
  set.vibrate = !!set.vibrate;
  set.valuePicker = set.valuePicker !== false;   /* on for data saved before the setting existed */
  set.effortMetric = EFFORT_METRICS.includes(set.effortMetric) ? set.effortMetric : d.effortMetric;
  set.unilateralStart = SIDES.includes(set.unilateralStart) ? set.unilateralStart : d.unilateralStart;
  set.warmupSteps = normalizeWarmupSteps(set.warmupSteps);
  set.lastFileBackupAt = toNum(set.lastFileBackupAt);
  set.lastModifiedAt = toNum(set.lastModifiedAt);
  set.seededAt = toNum(set.seededAt);
  set.historyLinksDismissedKey = typeof set.historyLinksDismissedKey === 'string' ? set.historyLinksDismissedKey : '';
  s.settings = set;
  const bodyweightIds = new Set(), bodyweightDates = new Set();
  s.bodyweights = (Array.isArray(s.bodyweights) ? s.bodyweights : []).map(normalizeBodyweightEntry)
    .filter(Boolean).sort((a,b) => b.loggedAt - a.loggedAt)
    .filter(entry => {
      if (bodyweightIds.has(entry.id) || bodyweightDates.has(entry.loggedAt)) return false;
      bodyweightIds.add(entry.id); bodyweightDates.add(entry.loggedAt); return true;
    });
  /* v18's rest between sides marked a one-side-at-a-time exercise: it becomes unilateral */
  s.exercises = (s.exercises || []).map(({ restSeconds, sideRestSeconds, unilateral, group, straightSetsOnly, ...e }) => ({ ...e,
    ...(normalizeRestSeconds(restSeconds) != null ? { restSeconds:normalizeRestSeconds(restSeconds) } : {}),
    ...(unilateral === true || normalizeRestSeconds(sideRestSeconds) != null ? { unilateral:true } : {}),
    ...(normalizeGroup(group) ? { group } : {}),
    ...(straightSetsOnly === true ? { straightSetsOnly:true } : {}),
    category: normalizeCategory(e.category, e.name),
    unit: normalizedExerciseUnit(isUnit(e.unit) ? e.unit : set.unit, set.unit),
    loadMode: normalizeLoadMode(e.loadMode, isUnit(e.unit) ? e.unit : set.unit),
    equipmentKey: typeof e.equipmentKey === 'string' ? e.equipmentKey.trim() : '',
    movementFamily: typeof e.movementFamily === 'string' && e.movementFamily.trim() ? e.movementFamily.trim() : inferMovementFamily(e.name, e.category),
    archived: !!e.archived,
    notes: typeof e.notes === 'string' ? e.notes : '',
    instructions: typeof e.instructions === 'string' ? e.instructions.slice(0, WorkoutMarkdown.MAX_LENGTH) : '',
    url: safeUrl(e.url)
  }));
  const libraryIds = new Set(s.exercises.map(e => e.id));
  const seenLinks = new Set();
  s.exerciseLinks = (Array.isArray(s.exerciseLinks) ? s.exerciseLinks : []).filter(link => {
    if (!link || !validId(link.sourceId) || !validId(link.targetId) ||
        link.sourceId === link.targetId || libraryIds.has(link.sourceId) ||
        !libraryIds.has(link.targetId) || seenLinks.has(link.sourceId)) return false;
    seenLinks.add(link.sourceId); return true;
  }).map(link => ({ sourceId:String(link.sourceId), targetId:String(link.targetId) }));
  const separateSeen = new Set();
  s.historySeparateIds = (Array.isArray(s.historySeparateIds) ? s.historySeparateIds : []).filter(id => {
    if (!validId(id) || libraryIds.has(id) || seenLinks.has(id) || separateSeen.has(id)) return false;
    separateSeen.add(id); return true;
  }).map(String);
  s.routines  = s.routines || [];
  const plans = app.routines(), session = app.workout();
  s.routines.forEach(r => {
    plans.normalizePlanFields(r);
    r.items.forEach(it => plans.normalizeRoutineItem(it));
    plans.cleanRoutinePairs(r.items); plans.keepRoutinePairsAdjacent(r.items); plans.normalizeKeptSupersets(r);
  });
  s.workouts  = s.workouts || [];
  s.activeWorkout = s.activeWorkout || null;
  const normalizeWorkout = (w, active) => {
    w.routineName = w.routineName == null ? 'Imported session' : w.routineName;
    w.notes = w.notes || '';
    if (w.finishedAt != null && w.finishedAt < w.startedAt) w.finishedAt = w.startedAt;
    /* History edits may have removed blocks since this cursor was recorded. */
    w.currentExerciseIndex = w.currentExerciseIndex == null ? (active ? 0 : w.exercises.length)
      : Math.min(w.currentExerciseIndex, w.exercises.length);
    w.exercises.forEach(ex => {
      ex.name = ex.name == null ? 'Unknown exercise' : ex.name;
      ex.unit = isUnit(ex.unit) ? ex.unit : 'kg';
      ex.category = typeof ex.category === 'string' ? ex.category : '';
      ex.loadMode = normalizeLoadMode(ex.loadMode, ex.unit);
      ex.equipmentKey = typeof ex.equipmentKey === 'string' ? ex.equipmentKey.trim() : '';
      ex.movementFamily = typeof ex.movementFamily === 'string' && ex.movementFamily.trim() ? ex.movementFamily.trim() : inferMovementFamily(ex.name, ex.category);
      plans.normalizeWorkoutTargets(ex);
      ex.sets.forEach(set => {
        set.unit = isUnit(set.unit) ? set.unit : ex.unit;
        normalizeSetMeasurements(set);
        normalizeSetSides(set);
      });
    });
    /* A superset is a way of performing a plan, not part of the record: only
       the workout in progress carries it, and only while its members touch. */
    if (active){
      session.settleSupersets(w);
      w.supersetSide = Number.isInteger(w.supersetSide) && w.supersetSide > 0 ? w.supersetSide : 0;
      session.pointAt(w, session.currentMemberIndex(w));
      if (!w.skipRestWarning) delete w.skipRestWarning;
    } else {
      delete w.supersetSide; delete w.skipRestWarning;
      w.exercises.forEach(ex => { delete ex.supersetOf; });
    }
  };
  s.workouts.forEach(w => normalizeWorkout(w, false));
  if (s.activeWorkout) normalizeWorkout(s.activeWorkout, true);
  /* Same-series links need one unambiguous load/equipment contract. */
  const historyContracts = sourceId => {
    const contracts = [];
    s.workouts.forEach(w => (w.exercises || []).forEach(ex => {
      if (ex.exerciseId === sourceId) contracts.push(ex);
    }));
    return contracts;
  };
  s.exerciseLinks = s.exerciseLinks.filter(link => {
    const target = s.exercises.find(ex => ex.id === link.targetId);
    const sources = historyContracts(link.sourceId);
    return target && sources.length && sources.every(source => sameProgressionContract(source, target));
  });
  const preferenceMap = new Map();
  (Array.isArray(s.progressionPreferences) ? s.progressionPreferences : []).forEach(pref => {
    if (!pref || !validId(pref.exerciseId)) return;
    const link = s.exerciseLinks.find(x => x.sourceId === pref.exerciseId);
    const id = link ? link.targetId : String(pref.exerciseId);
    const existing = preferenceMap.get(id) || {exerciseId:id, loadCuesOff:false, dismissedExposureKey:''};
    existing.loadCuesOff ||= !!pref.loadCuesOff;
    if (!existing.dismissedExposureKey && typeof pref.dismissedExposureKey === 'string')
      existing.dismissedExposureKey = pref.dismissedExposureKey;
    preferenceMap.set(id, existing);
  });
  s.progressionPreferences = [...preferenceMap.values()].filter(pref => pref.loadCuesOff || pref.dismissedExposureKey);
  s.workouts.sort((a, b) => b.startedAt - a.startedAt); // newest first, as the app keeps it
  return s;
}
return { prepareBackup, validateBackup, migrateState, normalizeState };
}

return { create,
  deepCopy, toNum, clamp, validId, UNITS, isUnit, exerciseMeasureKind, EXERCISE_CATEGORIES, normalizeCategory,
  inferMovementFamily, EXERCISE_GROUPS, EXCLUDE_REASONS, defaultGroup, normalizeGroup,
  normalizeLoadMode, progressionContract, sameProgressionContract, normalizedExerciseUnit, REST_MIN, SIDES,
  SIDE_LETTER, ITEM_LIMITS, SET_ROLES, PAIR_KEYS, normalizeRestSeconds, safeUrl, normalizeSetNumber,
  normalizeSetMeasurements, normalizeBodyweightEntry, SCHEMA_VERSION, EXPORT_SCHEMA,
  LOAD_STEP_DEFAULT, LOAD_STEP_BOUNDS, WARMUP_PERCENT_BOUNDS, normalizeWarmupSteps,
  defaultSettings, REST_MAX, WARMUP_MAX_STEPS };
})();
