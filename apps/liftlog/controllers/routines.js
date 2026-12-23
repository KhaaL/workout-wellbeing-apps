/* liftlog routines controller. Context getters always read current app state. */
/* exported LiftlogRoutineController */
const LiftlogRoutineController = {
  create(context){
function pairKeyOf(it){
  return it.eitherOf ? 'e:' + it.eitherOf : it.supersetOf ? 's:' + it.supersetOf : '';
}
/* A pair key is local to a routine, independent of item order and IDs. */
function cleanRoutinePairs(items){
  items.forEach(it => context.PAIR_KEYS.forEach(key => {
    if (typeof it[key] !== 'string' || !it[key].trim()) delete it[key];
  }));
  items.forEach(it => { if (it.eitherOf) delete it.supersetOf; });
  context.PAIR_KEYS.forEach(key => {
    const groups = new Map();
    items.forEach(it => {
      if (!it[key]) return;
      if (!groups.has(it[key])) groups.set(it[key], []);
      groups.get(it[key]).push(it);
    });
    groups.forEach(pair => {
      if (pair.length !== 2 || pair[0].exerciseId === pair[1].exerciseId)
        pair.forEach(it => delete it[key]);
    });
  });
}
function routineGroups(items){
  const groups = [], pairs = new Map();
  items.forEach(it => {
    const key = pairKeyOf(it);
    if (key && pairs.has(key)) pairs.get(key).push(it);
    else { const group = [it]; groups.push(group); if (key) pairs.set(key, group); }
  });
  return groups;
}
/* Either-of plans the larger alternative; a superset plans every member. */
function groupPlannedSets(group, count){
  return group[0].supersetOf ? group.reduce((n, it) => n + count(it), 0) : Math.max(...group.map(count));
}
function keepRoutinePairsAdjacent(items){
  items.splice(0, items.length, ...routineGroups(items).flat());
}
/* A superset warning can be kept, and the choice belongs to the pair of
   exercises in this routine: the exercise IDs, in either order, so reordering
   or re-pairing the same two exercises changes nothing. Another partner is a
   different pair and warns again. */
function keptSupersetKey(a, b){
  return [a, b].sort().join('|');
}
/* The supersets of a list of routine items: exactly two different exercises
   sharing a key, as cleanRoutinePairs leaves them. */
function supersetPairs(items){
  const groups = new Map();
  items.forEach(it => {
    if (!it.supersetOf || it.eitherOf) return;
    if (!groups.has(it.supersetOf)) groups.set(it.supersetOf, []);
    groups.get(it.supersetOf).push(it);
  });
  return [...groups].filter(([, g]) => g.length === 2 && g[0].exerciseId !== g[1].exerciseId)
    .map(([supersetOf, g]) => ({ supersetOf, items:g, key:keptSupersetKey(g[0].exerciseId, g[1].exerciseId) }));
}
/* A routine or its draft keeps only the choices that still name one of its
   supersets: a split or re-paired pair takes its choice with it. */
function normalizeKeptSupersets(r){
  const live = new Set(supersetPairs(r.items || []).map(p => p.key));
  const kept = [...new Set((Array.isArray(r.keptSupersets) ? r.keptSupersets : []).filter(k => live.has(k)))];
  if (kept.length) r.keptSupersets = kept; else delete r.keptSupersets;
  return r;
}
/* The pairs in the routine being edited that carry a warning nobody has kept. */
function flaggedSupersets(draft){
  const kept = new Set(draft.keptSupersets || []);
  return supersetPairs(draft.items).map(p => ({ ...p, reasons:context.supersetWarning(
    context.exerciseById(p.items[0].exerciseId), context.exerciseById(p.items[1].exerciseId)) }))
    .filter(p => p.reasons.length && !kept.has(p.key));
}
/* Back to straight sets: both items lose the link and nothing else changes,
   so their order, sets and set plans stay as they were. */
function splitSuperset(supersetOf){
  return unpairRoutineItems(supersetOf);
}
function keepSuperset(supersetOf){
  const d = context.ui.routineDraft; if (!d) return false;
  const pair = supersetPairs(d.items).find(p => p.supersetOf === supersetOf);
  if (!pair) return false;
  d.keptSupersets = [...new Set([...(d.keptSupersets || []), pair.key])];
  return true;
}
function routineSummary(items){
  const groups = routineGroups(items);
  const sum = (g, pick) => g[0].supersetOf ? g.reduce((n, it) => n + it.sets, 0) : pick(...g.map(it => it.sets));
  const low = groups.reduce((n, g) => n + sum(g, Math.min), 0);
  const high = groups.reduce((n, g) => n + sum(g, Math.max), 0);
  const exercises = groups.reduce((n, g) => n + (g[0].supersetOf ? g.length : 1), 0);
  return context.plural(exercises, 'exercise') + ' · ' + low + (high !== low ? '–' + high : '') + ' planned sets';
}
/* A set plan: one entry per set, in order. Warm-ups carry a fixed load, a
   fixed count (reps) and optionally their own rest (restSec); working, top and
   back-off sets carry a load and a target range with an optional RIR. Entries
   of an unknown type are dropped. A plan with no non-warm-up entry, or more
   than the item set limit of them, is dropped whole, and the item falls back
   to its own sets, reps and load. */
const SET_PLAN_TYPES = ['warmup', 'working', 'top', 'backoff'];
const SET_PLAN_MAX = 24;
function normalizeSetPlan(list){
  if (!Array.isArray(list)) return null;
  const n = v => context.toNum(v), reps = v => context.clamp(Math.round(v), ...context.ITEM_LIMITS.reps);
  const out = [];
  for (const e of list){
    if (!e || typeof e !== 'object' || !SET_PLAN_TYPES.includes(e.type)) continue;
    const entry = { type:e.type }, weight = n(e.weight);
    if (weight != null && weight >= 0) entry.weight = weight;
    if (e.type === 'warmup'){
      const count = n(e.reps != null ? e.reps : e.repsMin);
      if (count != null) entry.reps = reps(count);
      const rest = context.normalizeRestSeconds(e.restSec);
      if (rest != null) entry.restSec = rest;
    } else {
      let low = n(e.repsMin != null ? e.repsMin : e.reps), high = n(e.repsMax != null ? e.repsMax : e.reps);
      if (low == null) low = high;
      if (high == null) high = low;
      if (low != null){
        low = reps(low); high = reps(high);
        if (high < low) [low, high] = [high, low];
        entry.repsMin = low; entry.repsMax = high;
      }
      const rir = n(e.targetRir);
      entry.targetRir = rir == null ? null : context.clamp(Math.round(rir), 0, 10);
    }
    out.push(entry);
  }
  const work = out.filter(e => e.type !== 'warmup').length;
  return work >= 1 && work <= context.ITEM_LIMITS.sets[1] && out.length <= SET_PLAN_MAX ? out : null;
}
/* The non-warm-up entries of an item's set plan, or null without one. */
function workEntries(it){
  return it && Array.isArray(it.setPlan) ? it.setPlan.filter(e => e.type !== 'warmup') : null;
}
function normalizeRoutineItem(it){
  it.sets = context.clamp(parseInt(it.sets, 10) || context.ITEM_LIMITS.sets[0], ...context.ITEM_LIMITS.sets);
  const legacy = context.toNum(it.reps);
  let low = context.toNum(it.repsMin), high = context.toNum(it.repsMax);
  if (low == null) low = legacy == null ? 0 : legacy;
  if (high == null) high = legacy == null ? low : legacy;
  low = context.clamp(Math.round(low), ...context.ITEM_LIMITS.reps);
  high = context.clamp(Math.round(high), ...context.ITEM_LIMITS.reps);
  if (high < low) [low, high] = [high, low];
  it.repsMin = low;
  it.repsMax = high;
  const rir = context.toNum(it.targetRir);
  it.targetRir = rir == null ? null : context.clamp(Math.round(rir), 0, 10);
  it.weight = context.toNum(it.weight);
  if (it.weight != null && it.weight < 0) it.weight = null;
  delete it.reps;
  delete it.rest;
  /* A set plan overrides the item's own figures, which stay as a summary for
     older versions; its non-warm-up entries decide the set count. */
  const plan = normalizeSetPlan(it.setPlan);
  if (plan){ it.setPlan = plan; it.sets = plan.filter(e => e.type !== 'warmup').length; }
  else delete it.setPlan;
  const count = context.toNum(it.implementCount);
  if (Number.isInteger(count) && count >= 1 && count <= 10) it.implementCount = count;
  else delete it.implementCount;
  return it;
}
function normalizeWorkoutTargets(ex){
  const legacy = context.toNum(ex.targetReps);
  let low = context.toNum(ex.targetRepsMin), high = context.toNum(ex.targetRepsMax);
  if (low == null && legacy != null) low = legacy;
  if (high == null && legacy != null) high = legacy;
  if (low == null && high != null) low = high;
  if (high == null && low != null) high = low;
  if (low != null){
    low = context.clamp(Math.round(low), ...context.ITEM_LIMITS.reps);
    high = context.clamp(Math.round(high), ...context.ITEM_LIMITS.reps);
    if (high < low) [low, high] = [high, low];
    ex.targetRepsMin = low;
    ex.targetRepsMax = high;
  } else {
    delete ex.targetRepsMin;
    delete ex.targetRepsMax;
  }
  const rir = context.toNum(ex.targetRir);
  ex.targetRir = rir == null ? null : context.clamp(Math.round(rir), 0, 10);
  delete ex.targetReps;
  delete ex.restSeconds;
  return ex;
}
/* Where a logged count sits against the target range. Warm-ups are not held
   to the working target. */
/* A set's own target when its plan gave it one, else the exercise's. Set
   plans write targetRepsMin/Max and targetRir onto each planned set. */
function setTarget(ex, s){
  return s && Object.prototype.hasOwnProperty.call(s, 'targetRepsMax')
    ? { targetRepsMin:s.targetRepsMin, targetRepsMax:s.targetRepsMax, targetRir:s.targetRir != null ? s.targetRir : null }
    : { targetRepsMin:ex.targetRepsMin, targetRepsMax:ex.targetRepsMax, targetRir:ex.targetRir != null ? ex.targetRir : null };
}
function repRangeState(ex, s){
  const v = context.toNum(ex.unit === 'time' ? s.durationSeconds : s.reps);
  const t = setTarget(ex, s);
  const low = context.toNum(t.targetRepsMin), high = context.toNum(t.targetRepsMax);
  if (v == null || low == null || context.isWarmup(s)) return null;
  const target = targetRangeLabel(t);
  if (v < low) return { cls:'reps-under', title:'Below the ' + target + ' target' };
  if (high != null && v > high) return { cls:'reps-over', title:'Above the ' + target + ' target. Time for more load?' };
  return null;
}
/* The count inputs commit without a re-render, so the mark is repainted here. */
function paintRepRange(ex){
  ex.sets.forEach(s => {
    const el = document.getElementById('sr-' + s.id); if (!el) return;
    const st = repRangeState(ex, s);
    el.classList.remove('reps-under', 'reps-over');
    if (st){ el.classList.add(st.cls); el.title = st.title; } else el.removeAttribute('title');
  });
}
/* The routine editor takes a range as one field: "8", "8-12", "8–12",
   "8 to 12". Null when the text is not a count or a range. */
function parseRepRange(text){
  const m = String(text == null ? '' : text).trim().match(/^(\d+)(?:\s*(?:-|–|—|to)\s*(\d+))?$/i);
  if (!m) return null;
  const a = Number(m[1]), b = m[2] != null ? Number(m[2]) : a;
  return { min:Math.min(a, b), max:Math.max(a, b) };
}
function targetRangeLabel(ex){
  const low = context.toNum(ex.targetRepsMin), high = context.toNum(ex.targetRepsMax);
  if (low == null && high == null) return '–';
  if (low == null || high == null || low === high) return context.fmtNum(low == null ? high : low);
  return context.fmtNum(low) + '–' + context.fmtNum(high);
}
function pairRoutineItems(firstId, secondId, key = 'eitherOf'){
  const items = context.ui.routineDraft && context.ui.routineDraft.items;
  if (!items || !context.PAIR_KEYS.includes(key)) return false;
  const first = items.find(it => it.id === firstId);
  const second = items.find(it => it.id === secondId);
  if (!first || !second || first === second || pairKeyOf(first) || pairKeyOf(second) ||
      first.exerciseId === second.exerciseId) return false;
  first[key] = second[key] = context.uid();
  keepRoutinePairsAdjacent(items);
  return true;
}
function unpairRoutineItems(groupId){
  const items = context.ui.routineDraft && context.ui.routineDraft.items;
  if (!items || !groupId) return false;
  let removed = false;
  items.forEach(it => context.PAIR_KEYS.forEach(key => {
    if (it[key] === groupId){ delete it[key]; removed = true; }
  }));
  normalizeKeptSupersets(context.ui.routineDraft);
  return removed;
}
/* One dialog serves both kinds of pair; only its words change. */
const PAIR_KINDS = {
  eitherOf:{ title:'Either of', second:'Or this exercise', add:'Pair exercises',
    desc:'Choose two exercises already in this template. Completing either one removes the other from that workout only.',
    current:'Current pairs', join:' or ', unpair:'Unpair', empty:'Add two unpaired exercises to create another pair.' },
  supersetOf:{ title:'Superset', second:'Alternate with', add:'Create superset',
    desc:'Choose two exercises already in this template. In a workout you alternate between them set by set, and each exercise rests on its own timer.',
    current:'Current supersets', join:' + ', unpair:'Split', empty:'Add two unpaired exercises to create a superset.' }
};
/* …and both places that pair: the routine being edited, and the workout in
   progress. A scope names its list, which entries in it may pair, how a pair
   is made and undone, and the button focus returns to. The picker's values are
   positions in the list, which nothing can move while the dialog is open. */
const PAIR_SCOPES = {
  routine:{
    list:() => context.ui.routineDraft ? context.ui.routineDraft.items : [],
    name:it => (context.exerciseById(it.exerciseId) || {}).name || '(removed exercise)',
    free:it => !pairKeyOf(it) && !!context.exerciseById(it.exerciseId),
    pair:(a, b, kind) => { const items = context.ui.routineDraft.items; return pairRoutineItems(items[a].id, items[b].id, kind); },
    unpair:key => unpairRoutineItems(key),
    opener:() => 'routine-pair-open'
  },
  session:{
    list:() => context.state.activeWorkout ? context.state.activeWorkout.exercises : [],
    name:ex => ex.name,
    free:ex => context.hasWorkLeft(ex) && !ex.eitherOf && !ex.supersetOf,
    pair:(a, b) => context.pairSessionExercises(a, b),
    unpair:key => context.unpairSessionExercises(key),
    opener:() => 'session-superset-open',
    copy:{ desc:'Choose two exercises with sets still to do. You alternate between them set by set, and each exercise rests on its own timer. ' +
      'This workout only: the template or plan stays as it is.', empty:'A superset needs two unpaired exercises with sets still to do.' }
  }
};
const pairScope = () => PAIR_SCOPES[context.ui.pairScope] || PAIR_SCOPES.routine;
/* Positions of the entries that can pair with something, in list order. */
function pairCandidates(scopeName, first){
  const scope = PAIR_SCOPES[scopeName], list = scope.list();
  const free = list.map((it, i) => i).filter(i => scope.free(list[i]));
  const fits = (i, j) => i !== j && list[i].exerciseId !== list[j].exerciseId;
  return first == null ? free.filter(i => free.some(j => fits(i, j))) : free.filter(j => fits(first, j));
}
function pairPickerOptions(positions){
  const scope = pairScope(), list = scope.list();
  return positions.map(i => '<option value="' + i + '">' + context.esc(scope.name(list[i])) + ' · #' + (i + 1) + '</option>').join('');
}
/* Before a superset is made, the dialog says what is worth a second look and
   the button says it will go ahead anyway. Nothing here blocks the pairing. */
function renderPairWarning(){
  const box = context.$('#pair-warning'), add = context.$('#pair-add');
  const first = context.$('#pair-first').value, second = context.$('#pair-second').value;
  const list = pairScope().list();
  const reasons = context.ui.pairKind === 'supersetOf' && first !== '' && second !== '' && list[Number(first)] && list[Number(second)]
    ? context.supersetWarning(list[Number(first)], list[Number(second)]) : [];
  box.hidden = !reasons.length;
  box.textContent = reasons.length ? 'Worth a second look: ' + reasons.join('; ') + '. You can still create the superset.' : '';
  add.textContent = reasons.length ? 'Create superset anyway' : add.dataset.label;
}
function refreshSecondPairPicker(){
  const first = context.$('#pair-first').value;
  const second = context.$('#pair-second');
  const selected = second.value;
  const choices = first === '' ? [] : pairCandidates(context.ui.pairScope, Number(first));
  second.innerHTML = pairPickerOptions(choices);
  if (choices.includes(Number(selected))) second.value = selected;
  renderPairWarning();
}
function openPairDialog(scopeName, kind){
  context.ui.pairScope = PAIR_SCOPES[scopeName] ? scopeName : 'routine';
  context.ui.pairKind = PAIR_KINDS[kind] ? kind : 'eitherOf';
  const scope = pairScope(), list = scope.list();
  if (list.length < 2) return;
  const copy = { ...PAIR_KINDS[context.ui.pairKind], ...(scope.copy || {}) };
  context.$('#pair-title').textContent = copy.title;
  context.$('#pair-desc').textContent = copy.desc;
  context.$('#pair-second-cap').textContent = copy.second;
  context.$('#pair-add').textContent = copy.add; context.$('#pair-add').dataset.label = copy.add;
  context.$('#pair-empty').textContent = copy.empty;
  const groups = new Map();
  list.forEach(it => { const key = it[context.ui.pairKind]; if (key) groups.set(key, (groups.get(key) || []).concat([it])); });
  const paired = [...groups].filter(([, group]) => group.length === 2);
  context.$('#pair-existing').innerHTML = paired.length
    ? '<h3>' + copy.current + '</h3>' + paired.map(([key, group]) =>
      '<div class="routine-pair-existing-row"><span>' + group.map(it => context.esc(scope.name(it))).join(copy.join) +
        '</span><button type="button" class="btn btn-sm" data-action="pair-unpair" data-group="' +
        context.esc(key) + '">' + copy.unpair + '</button></div>').join('') : '';
  const firstChoices = pairCandidates(context.ui.pairScope);
  const canPair = firstChoices.length > 0;
  context.$('#pair-picker').hidden = !canPair;
  context.$('#pair-empty').hidden = canPair;
  context.$('#pair-add').disabled = !canPair;
  context.$('#pair-error').hidden = true;
  context.$('#pair-first').innerHTML = pairPickerOptions(firstChoices);
  refreshSecondPairPicker();
  context.$('#pair-dlg').showModal();
  (canPair ? context.$('#pair-first') : context.$('#pair-dlg [data-action="pair-close"]')).focus();
}
function closePairDialog(changed){
  const opener = pairScope().opener(context.ui.pairKind);
  context.$('#pair-dlg').close();
  if (changed){ context.ui.focus = opener; context.render(); }
  else { const el = document.getElementById(opener); if (el) el.focus(); }
}
function addPair(){
  const a = context.$('#pair-first').value, b = context.$('#pair-second').value;
  const list = pairScope().list();
  /* asked about before it was made, so a routine keeps it: choosing to go ahead is the answer */
  const warned = context.ui.pairKind === 'supersetOf' && context.ui.pairScope === 'routine' && a !== '' && b !== '' &&
    list[Number(a)] && list[Number(b)] && context.supersetWarning(list[Number(a)], list[Number(b)]).length > 0;
  const key = warned ? keptSupersetKey(list[Number(a)].exerciseId, list[Number(b)].exerciseId) : '';
  if (a !== '' && b !== '' && pairScope().pair(Number(a), Number(b), context.ui.pairKind)){
    if (warned){ const d = context.ui.routineDraft; d.keptSupersets = [...new Set([...(d.keptSupersets || []), key])]; }
    closePairDialog(true);
    if (context.ui.pairScope === 'session') context.toast('Superset created for this workout');
    return;
  }
  const error = context.$('#pair-error');
  error.textContent = 'Choose two different, unpaired exercises.';
  error.hidden = false;
}
/* ---------- plans ----------
   A plan is a routine marked one-off, optionally for a calendar day. Saving
   the session started from it removes it: the workout already copied its
   prescription, so History is where it lives on. The day is a local calendar
   date string, never a timestamp, so time zones cannot move it. */
const isPlan = r => !!r && r.plan === true;
/* The words on screen: a one-off plan, or a template. The data says routine. */
const routineNoun = r => isPlan(r) ? 'plan' : 'template';
const stableRoutines = () => context.state.routines.filter(r => !isPlan(r));
function localDay(ts = Date.now()){
  const d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function validPlanDay(v){
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number), date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}
/* Stable routines carry no plan fields at all, so their exports stay as before. */
function normalizePlanFields(r){
  if (r.plan === true) r.plannedFor = validPlanDay(r.plannedFor) ? r.plannedFor : null;
  else { delete r.plan; delete r.plannedFor; }
  return r;
}
function planDay(r){
  if (!r.plannedFor) return { rank:2, label:'Anytime', overdue:false };
  const [y, m, d] = r.plannedFor.split('-').map(Number);
  const when = context.fmtDate(new Date(y, m - 1, d).getTime()), today = localDay();
  if (r.plannedFor < today) return { rank:0, label:'Overdue · ' + when, when, overdue:true };
  if (r.plannedFor === today) return { rank:1, label:'Today', overdue:false };
  return { rank:3, label:when, overdue:false };
}
/* Overdue (oldest first), today, anytime, then later days in order. */
function sortedPlans(){
  return context.state.routines.filter(isPlan).map(r => ({ r, day:planDay(r) }))
    .sort((a, b) => a.day.rank - b.day.rank || String(a.r.plannedFor || '').localeCompare(String(b.r.plannedFor || '')) ||
      a.r.name.localeCompare(b.r.name));
}
/* A plan is known by its name on its day, so "Day B" can be a routine and
   next week's plan at once; a stable routine by its name alone. */
const routineKey = r => isPlan(r)
  ? 'plan|' + context.normalizedExerciseName(r.name) + '|' + (validPlanDay(r.plannedFor) ? r.plannedFor : '')
  : context.normalizedExerciseName(r.name);
function defaultRoutineId(){
  const first = sortedPlans()[0];
  return first ? first.r.id : (stableRoutines()[0] || {}).id || null;
}
function newRoutineDraft(r){
  return r ? context.deepCopy(r) : { id:null, name:'', items:[] };
}
/* The stable routine stays as it is; the copy is that one day's version. */
function newPlanDraft(r){
  const draft = context.deepCopy(r);
  draft.id = null; draft.plan = true; draft.plannedFor = localDay();
  draft.items.forEach(it => { it.id = context.uid(); });
  return draft;
}
function saveRoutineDraft(){
  const d = context.ui.routineDraft; if (!d) return;
  if (!d.name.trim()){ context.ui.routineError = 'Give the ' + routineNoun(d) + ' a name.'; context.render(); return; }
  if (d.items.length === 0){ context.ui.routineError = 'Add at least one exercise.'; context.render(); return; }
  d.items.forEach(normalizeRoutineItem);
  cleanRoutinePairs(d.items);
  keepRoutinePairsAdjacent(d.items);
  if (d.plan && d.plannedFor && !validPlanDay(d.plannedFor)){ context.ui.routineError = 'Choose a valid day, or leave it empty for anytime.'; context.render(); return; }
  const routine = normalizeKeptSupersets(normalizePlanFields({ id:d.id || context.uid(), name:d.name.trim(), items:d.items,
    plan:d.plan === true, plannedFor:d.plannedFor || null, keptSupersets:d.keptSupersets }));
  const i = d.id ? context.state.routines.findIndex(r => r.id === d.id) : -1;
  if (i !== -1) context.state.routines[i] = routine;
  else context.state.routines.push(routine);
  context.ui.routineDraft = null; context.ui.routineError = '';
  context.save(); context.render(); context.toast(isPlan(routine) ? 'Plan saved for ' + planDay(routine).label : 'Template saved');
}
/* A name no template has yet: the name itself, else "(copy)", "(copy 2)"… */
const templateNamed = name => stableRoutines().some(r => context.normalizedExerciseName(r.name) === context.normalizedExerciseName(name));
function freeTemplateName(name){
  if (!templateNamed(name)) return name;
  for (let n = 1; ; n++){
    const next = name + (n === 1 ? ' (copy)' : ' (copy ' + n + ')');
    if (!templateNamed(next)) return next;
  }
}
/* The plan stays as it is, for its day; the copy is the template. */
function keepPlanAsTemplate(id){
  const r = context.routineById(id); if (!isPlan(r)) return;
  const copy = context.deepCopy(r);
  delete copy.plan; delete copy.plannedFor;
  copy.id = context.uid(); copy.name = freeTemplateName(r.name);
  copy.items.forEach(it => { it.id = context.uid(); });
  context.state.routines.push(copy);
  if (context.ui.detail && context.ui.detail.kind === 'routine' && context.ui.detail.id === id) context.ui.detail = { kind:'routine', id:copy.id };
  context.save(); context.render(); context.toast('Saved template “' + copy.name + '”');
}
/* What was done, as a template: the exercises with completed working sets, in
   order, with their set counts, targets and pairings. Loads are left out, so a
   workout starts from the latest results; warm-ups go with them, since a
   warm-up is a load. Sets that had their own target or role keep them as a set
   plan. An exercise with no target gets the range that was done. */
function templateDraftFrom(w){
  let missing = 0;
  const items = [];
  w.exercises.forEach(ex => {
    const work = ex.skipped ? [] : ex.sets.filter(s => s.completed && !context.isWarmup(s)).slice(0, context.ITEM_LIMITS.sets[1]);
    if (!work.length) return;
    const exerciseId = context.canonicalExerciseId(ex.exerciseId);
    if (!context.exerciseById(exerciseId)){ missing++; return; }
    const done = work.map(s => context.toNum(ex.unit === 'time' ? s.durationSeconds : s.reps)).filter(v => v != null);
    const targets = work.map(s => {
      const t = setTarget(ex, s), low = context.toNum(t.targetRepsMin), high = context.toNum(t.targetRepsMax);
      const none = low == null && high == null && done.length;
      return { repsMin:none ? Math.min(...done) : low != null ? low : high, repsMax:none ? Math.max(...done) : high != null ? high : low, targetRir:t.targetRir };
    });
    const varied = work.some(s => s.role) || targets.some(t => JSON.stringify(t) !== JSON.stringify(targets[0]));
    items.push(normalizeRoutineItem({ id:context.uid(), exerciseId, sets:work.length, ...targets[0], weight:null,
      ...(varied ? { setPlan:work.map((s, i) => ({ type:s.role || 'working', ...targets[i] })) } : {}),
      ...(ex.implementCount > 1 ? { implementCount:ex.implementCount } : {}),
      ...(ex.eitherOf ? { eitherOf:ex.eitherOf } : {}), ...(ex.supersetOf ? { supersetOf:ex.supersetOf } : {}) }));
  });
  cleanRoutinePairs(items);
  keepRoutinePairsAdjacent(items);
  return { items, missing };
}
/* A dialog over the session's sheet, so it also works while another workout
   is running and the Workout tab shows that. */
function openSaveAsTemplate(w){
  if (!w) return;
  const { items, missing } = templateDraftFrom(w);
  if (!items.length) return;
  const named = w.routineId || (w.routineName && w.routineName !== 'Quick session');
  const dlg = document.createElement('dialog'); dlg.className = 'numeric-editor'; dlg.setAttribute('aria-label', 'Save as template');
  dlg.innerHTML = '<form novalidate><h2>Save as template</h2>' +
    '<label class="field"><span class="cap">Template name</span><input type="text" id="template-name" autocomplete="off" placeholder="e.g. Upper Power" value="' +
      context.esc(named && w.routineName ? freeTemplateName(w.routineName) : '') + '"></label>' +
    '<p class="error-text" id="template-name-error" role="alert" hidden></p>' +
    '<p class="desc mb-4">' + routineSummary(items) + '. Loads and warm-ups are left out, so each workout starts from your latest results.' +
      (missing ? ' ' + context.plural(missing, 'exercise') + ' no longer in your library ' + (missing === 1 ? 'is' : 'are') + ' left out too.' : '') + '</p>' +
    '<div class="editor-actions"><div class="editor-pair"><button type="button" class="btn" value="cancel">Cancel</button>' +
    context.saveIconBtn('Save template', 'type="submit"') + '</div></div></form>';
  const input = dlg.querySelector('input'), error = dlg.querySelector('.error-text');
  let name = null;
  dlg.querySelector('[value="cancel"]').addEventListener('click', () => dlg.close());
  dlg.querySelector('form').addEventListener('submit', e => {
    e.preventDefault(); e.stopPropagation();
    const text = input.value.trim();
    error.textContent = !text ? 'Give the template a name.' : templateNamed(text) ? 'Another template has this name.' : '';
    error.hidden = !error.textContent;
    if (error.textContent){ input.setAttribute('aria-invalid', 'true'); input.setAttribute('aria-describedby', 'template-name-error'); input.focus(); return; }
    name = text; dlg.close();
  });
  dlg.addEventListener('close', () => {
    dlg.remove();
    if (name != null){
      context.state.routines.push({ id:context.uid(), name, items });
      context.ui.focus = 'detail-template';
      context.save(); context.render(); context.toast('Saved template “' + name + '”');
    } else { const back = document.getElementById('detail-template'); if (back) back.focus(); }
  }, { once:true });
  document.body.append(dlg); dlg.showModal(); input.focus(); input.select();
}
function duplicateRoutine(id){
  const r = context.routineById(id); if (!r) return;
  const copy = context.deepCopy(r);
  copy.id = context.uid(); copy.name = r.name + ' (copy)';
  delete copy.keptSupersets; /* a kept warning belongs to its own routine */
  copy.items.forEach(it => it.id = context.uid());
  context.state.routines.push(copy);
  /* from its sheet, the copy is what you want to look at (and edit) next */
  if (context.ui.detail && context.ui.detail.kind === 'routine' && context.ui.detail.id === id) context.ui.detail = { kind:'routine', id:copy.id };
  context.save(); context.render(); context.toast('Duplicated “' + r.name + '”');
}
function deleteRoutine(id){
  const r = context.routineById(id); if (!r) return;
  context.confirmDlg('Delete ' + routineNoun(r) + '?','“' + r.name + '” will be removed. Past workouts in History are not affected.','Delete ' + routineNoun(r),true)
    .then(ok => {
      if (!ok) return;
      context.state.routines = context.state.routines.filter(x => x.id !== id);
      if (context.ui.routineDraft && context.ui.routineDraft.id === id) context.ui.routineDraft = null;
      context.save(); context.render(); context.toast(isPlan(r) ? 'Plan deleted' : 'Template deleted');
    });
}
function routineStep(idx, dir){
  const d = context.ui.routineDraft; if (!d) return;
  const groups = routineGroups(d.items);
  const groupIndex = groups.findIndex(group => group.includes(d.items[idx]));
  const next = groupIndex + dir;
  if (groupIndex < 0 || next < 0 || next >= groups.length) return;
  const target = groups[next];
  const row = dir < 0 ? d.items.indexOf(target[0]) : d.items.indexOf(target[target.length - 1]);
  const offset = groups[groupIndex].indexOf(d.items[idx]);
  const landed = (dir < 0 ? d.items.indexOf(target[0]) : d.items.indexOf(groups[groupIndex][0]) + target.length) + offset;
  /* focus stays on the moved row's handle, so a held arrow key keeps moving it */
  context.SORTABLES['routine-items'].drop(idx, row, 'ri-grip-' + landed);
}
function removeRoutineItem(idx){
  const d = context.ui.routineDraft; if (!d) return;
  d.items.splice(idx,1);
  cleanRoutinePairs(d.items);
  /* the row that takes its place, or Add exercise when none is left */
  context.ui.focus = d.items.length ? 'ri-more-' + Math.min(idx, d.items.length - 1) : 'routine-add-open';
  context.render();
}
function addRoutineItem(exId){
  const d = context.ui.routineDraft; if (!d || !exId) return;
  d.items.push(context.newRoutineItem(exId));
  context.render();
}
    return {routineNoun,templateDraftFrom,openSaveAsTemplate,keepPlanAsTemplate,SET_PLAN_TYPES,normalizeSetPlan,workEntries,setTarget,cleanRoutinePairs,routineGroups,groupPlannedSets,keepRoutinePairsAdjacent,routineSummary,normalizeRoutineItem,normalizeWorkoutTargets,repRangeState,paintRepRange,parseRepRange,targetRangeLabel,pairRoutineItems,unpairRoutineItems,keptSupersetKey,normalizeKeptSupersets,flaggedSupersets,keepSuperset,pairScope,pairCandidates,refreshSecondPairPicker,renderPairWarning,splitSuperset,openPairDialog,closePairDialog,addPair,isPlan,stableRoutines,localDay,validPlanDay,normalizePlanFields,planDay,sortedPlans,routineKey,defaultRoutineId,newRoutineDraft,newPlanDraft,saveRoutineDraft,duplicateRoutine,deleteRoutine,routineStep,removeRoutineItem,addRoutineItem};
  }
};
