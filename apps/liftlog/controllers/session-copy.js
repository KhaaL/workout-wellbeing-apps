/* liftlog session copy: one finished session as text for an LLM acting as a
   coach. The JSON uses field names that carry their unit and meaning
   (totalLoadKg, isWarmup, loggedAt with its UTC offset), so the short note
   before it only explains what names cannot: the effort scale and what the
   time between sets includes. Context getters always read current app state. */
/* exported LiftlogSessionCopy */
const LiftlogSessionCopy = {
  create(context){
const round = n => n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100;
const seconds = ms => ms == null || !Number.isFinite(ms) ? null : Math.round(ms / 1000);
const pad = n => String(Math.abs(Math.trunc(n))).padStart(2, '0');
/* Local time with its UTC offset: the time of day as lived, and still exact. */
function localTime(ms){
  if (!(ms > 0)) return null;
  const d = new Date(ms), off = -d.getTimezoneOffset();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) +
    (off >= 0 ? '+' : '-') + pad(off / 60) + ':' + pad(off % 60);
}
const MEASURED = { bw:'bodyweight plus added load, times reps', time:'seconds' };
const KIND = { top:'top set', backoff:'back-off set' };
const EFFORT = {
  rir:'Effort is reps in reserve (RIR): 0 means no rep was left, 3 means 3 more reps were possible.',
  rpe:'Effort is RPE on a 1 to 10 scale: 10 means no rep was left, 7 means about 3 more reps were possible.',
  none:'Effort (RIR or RPE) is not logged in this app’s settings, so sets carry none.'
};

function build(w){
  const unit = context.unitLabel(), U = unit === 'lb' ? 'Lb' : 'Kg', key = name => name + U;
  const settings = context.state.settings;
  const effort = ['rir', 'rpe'].includes(settings.effortMetric) ? settings.effortMetric : 'none';
  const bodyweight = round(context.bodyweightAt(w.startedAt));
  const load = s => s.weight == null || context.toNum(s.weight) == null ? null : round(context.setWeight(s));
  const order = context.performedOrder(w);
  const completedTimes = ex => ex.sets.filter(s => s.completed && s.completedAt > 0).map(s => s.completedAt).sort((a, b) => a - b);

  function effortOf(s, into){
    if (s.rir != null) into.rir = s.rir;
    if (s.rpe != null) into.rpe = s.rpe;
    return into;
  }
  /* The load fields one set needs, by how the exercise is measured. */
  function loadFields(ex, s, into){
    if (ex.unit === 'bw'){
      into[key('addedLoad')] = round(context.addedSetWeight(s));
      if (bodyweight != null) into[key('bodyweightPlusAddedLoad')] = round(bodyweight + context.addedSetWeight(s));
    } else {
      const total = load(s);
      if (total != null || ex.unit !== 'time') into[key('totalLoad')] = total;
      const n = context.implementCountOf(ex);
      if (n > 1 && total != null) into[key('loadPerImplement')] = round(total / n);
    }
    if (s.reps != null) into.reps = s.reps;
    if (s.durationSeconds != null) into.seconds = s.durationSeconds;
    return into;
  }
  const kindOf = s => context.isWarmup(s) ? 'warm-up' : KIND[s.role] || 'working';
  function versusTarget(ex, s){
    const v = context.toNum(ex.unit === 'time' ? s.durationSeconds : s.reps), t = context.setTarget(ex, s);
    const low = context.toNum(t.targetRepsMin), high = context.toNum(t.targetRepsMax);
    if (v == null || low == null || context.isWarmup(s)) return null;
    return v < low ? 'below' : high != null && v > high ? 'above' : 'within';
  }
  function setRecord(ex, s, i, times){
    const t = context.setTarget(ex, s), timed = ex.unit === 'time', out = { setNumber:i + 1, kind:kindOf(s), isWarmup:context.isWarmup(s), completed:!!s.completed };
    loadFields(ex, s, out);
    effortOf(s, out);
    if (!context.isWarmup(s)){
      if (t.targetRepsMin != null) out[timed ? 'targetSecondsMin' : 'targetRepsMin'] = t.targetRepsMin;
      if (t.targetRepsMax != null) out[timed ? 'targetSecondsMax' : 'targetRepsMax'] = t.targetRepsMax;
      if (t.targetRir != null) out.targetRir = t.targetRir;
      out[timed ? 'secondsVersusTarget' : 'repsVersusTarget'] = versusTarget(ex, s);
    }
    const total = ex.unit === 'bw' ? out[key('bodyweightPlusAddedLoad')] : out[key('totalLoad')];
    if (s.completed && !context.isWarmup(s) && !timed && total > 0 && s.reps > 0) out[key('estimatedOneRepMax')] = round(context.epley(total, s.reps));
    if (s.completed && s.completedAt > 0){
      out.loggedAt = localTime(s.completedAt);
      out.secondsSinceSessionStart = seconds(s.completedAt - w.startedAt);
      const before = times.filter(x => x < s.completedAt).pop();
      out.secondsSincePreviousSetOfThisExercise = before ? seconds(s.completedAt - before) : null;
    }
    if (s.leftDoneAt > 0){
      out.leftSideLoggedAt = localTime(s.leftDoneAt);
      if (s.completedAt > 0) out.secondsFromLeftSideToRightSide = seconds(s.completedAt - s.leftDoneAt);
    }
    out.countsTowardVolume = s.countForVolume !== false;
    out.countsTowardRecords = s.countForPR !== false;
    return out;
  }
  /* Exercises whose logged sets fall between this one's first and last: a
     superset, or a station shared while waiting. Finished sessions keep no
     superset pairing, so the set times are what shows it. */
  function alternatedWith(ex){
    const mine = completedTimes(ex);
    if (mine.length < 2) return [];
    return w.exercises.filter(other => other !== ex &&
      completedTimes(other).some(t => t > mine[0] && t < mine[mine.length - 1])).map(other => other.name);
  }
  /* The latest earlier session with this movement, as it was logged then. */
  function previousSession(ex){
    const id = context.canonicalExerciseId(ex.exerciseId);
    const before = context.state.workouts.filter(x => x !== w && x.id !== w.id && x.startedAt < w.startedAt)
      .sort((a, b) => b.startedAt - a.startedAt);
    for (const x of before){
      const block = x.exercises.find(b => context.canonicalExerciseId(b.exerciseId) === id && b.sets.some(s => s.completed));
      if (!block) continue;
      return { date:localTime(x.startedAt), daysBefore:Math.round((w.startedAt - x.startedAt) / 86400000),
        sets:block.sets.filter(s => s.completed).map(s => effortOf(s, loadFields(block, s, { kind:kindOf(s) }))) };
    }
    return null;
  }
  function progression(ex){
    if (ex.excludeFromProgression) return null;
    const upTo = context.state.workouts.filter(x => x.startedAt <= w.startedAt);
    const status = context.progressionStatus(context.canonicalExerciseId(ex.exerciseId), upTo);
    return status.latest ? { readyForMoreLoad:status.ready, sessionsWithoutGain:status.streak, stalled:status.flagged } : null;
  }
  function exerciseRecord(ex, n){
    const def = context.exerciseById(context.canonicalExerciseId(ex.exerciseId)) || {};
    const timed = ex.unit === 'time', conflict = context.orderConflict(w, ex, w.finishedAt || Date.now());
    const times = completedTimes(ex), rest = context.restOverride(ex), side = context.sideRestOf(ex);
    const planned = { sets:ex.plannedSets != null ? ex.plannedSets : null };
    if (ex.targetRepsMin != null) planned[timed ? 'secondsMin' : 'repsMin'] = ex.targetRepsMin;
    if (ex.targetRepsMax != null) planned[timed ? 'secondsMax' : 'repsMax'] = ex.targetRepsMax;
    if (ex.targetRir != null) planned.targetRir = ex.targetRir;
    if (ex.targetWeight != null && !timed && ex.unit !== 'bw')
      planned[key('targetLoad')] = round(context.convertWeight(ex.targetWeight, ex.unit === 'lb' ? 'lb' : 'kg', unit));
    const out = {
      orderTrained:n, positionInPlan:w.exercises.indexOf(ex) + 1, name:ex.name,
      exerciseId:ex.exerciseId || null, libraryExerciseId:context.canonicalExerciseId(ex.exerciseId) || null,
      category:ex.category || def.category || null, movementFamily:ex.movementFamily || def.movementFamily || null,
      muscleGroup:context.exerciseGroup(ex), measuredAs:MEASURED[ex.unit] || 'weight times reps',
      loadCounting:context.LOAD_MODE_TEXT[ex.loadMode] || null, implements:context.implementCountOf(ex),
      equipmentKey:ex.equipmentKey || null, setupNotes:def.notes || ex.notes || null,
      restBetweenSetsSeconds:rest != null ? rest : settings.defaultRest, restBetweenSetsIsExerciseOwn:rest != null,
      oneSideAtATime:side != null, restBetweenSidesSeconds:side,
      straightSetsOnly:def.straightSetsOnly === true,
      skipped:!!ex.skipped, planned,
      eitherOfPairedWith:ex.eitherOf ? w.exercises.filter(o => o !== ex && o.eitherOf === ex.eitherOf).map(o => o.name) : [],
      alternatedWith:alternatedWith(ex),
      sameMuscleGroupWarning:conflict ? (conflict.kind === 'overlap' ? 'alternated with ' : 'started under 3:00 after ') + conflict.by.name + ' (' + context.exerciseGroup(ex) + ')' : null,
      leftOutOfProgression:ex.excludeFromProgression ? { reason:context.EXCLUDE_REASONS[ex.excludeFromProgression.reason] || ex.excludeFromProgression.reason,
        note:ex.excludeFromProgression.note || null } : null,
      progressionAsOfThisSession:progression(ex),
      previousSession:previousSession(ex),
      sets:ex.sets.map((s, i) => setRecord(ex, s, i, times))
    };
    return out;
  }
  const all = w.exercises.flatMap(ex => ex.sets.filter(s => s.completed));
  return {
    format:'liftlog-session-for-coach', formatVersion:1, app:'Lift Log', dataSchema:context.EXPORT_SCHEMA,
    copiedAt:localTime(Date.now()), timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    settings:{ weightUnit:unit, effortScale:effort === 'none' ? null : effort.toUpperCase(), defaultRestBetweenSetsSeconds:settings.defaultRest,
      [key('loadStep')]:context.toNum(settings.loadStep) },
    session:{ id:w.id, routineId:w.routineId || null, routineName:w.routineName || null,
      startedAt:localTime(w.startedAt), finishedAt:localTime(w.finishedAt),
      durationMinutes:Number.isFinite(context.workoutDuration(w)) ? Math.round(context.workoutDuration(w) / 60000) : null,
      notes:w.notes || null, workingSetsCompleted:all.filter(s => !context.isWarmup(s)).length, warmupSetsCompleted:all.filter(s => context.isWarmup(s)).length,
      [key('volume')]:round(context.workoutVolume(w)), [key('bodyweight')]:bodyweight },
    exercises:order.map((ex, i) => exerciseRecord(ex, i + 1))
  };
}
/* The note says only what the field names cannot. */
function text(w){
  const data = build(w), effort = data.settings.effortScale ? data.settings.effortScale.toLowerCase() : 'none';
  return [
    'Lift Log session from ' + (data.session.startedAt || 'an unknown date').slice(0, 10) + ', copied for a coach. The JSON below is the full record.',
    '- ' + EFFORT[effort],
    '- secondsSincePreviousSetOfThisExercise runs from one logged set to the next: it includes the set itself and any exercise done in between.',
    '- Times are local, with their UTC offset. Loads are in ' + data.settings.weightUnit + '.',
    '',
    '```json',
    JSON.stringify(data, null, 2),
    '```'
  ].join('\n');
}
/* The clipboard, else a dialog with the text selected for a manual copy:
   some browsers refuse clipboard writes outside a secure context. */
async function copySession(id){
  const w = context.state.workouts.find(x => x.id === id);
  if (!w) return;
  const out = text(w);
  try {
    await navigator.clipboard.writeText(out);
    context.toast('Session copied to clipboard');
  } catch {
    const dialog = document.createElement('dialog');
    dialog.className = 'numeric-editor copy-fallback';
    dialog.setAttribute('aria-label', 'Copy the session');
    const heading = document.createElement('h2'); heading.textContent = 'Copy the session';
    const hint = document.createElement('p'); hint.className = 'hint'; hint.textContent = 'The browser blocked the clipboard. The text is selected: copy it from here.';
    const area = document.createElement('textarea'); area.readOnly = true; area.rows = 10; area.value = out; area.setAttribute('aria-label', 'Session text');
    const close = document.createElement('button'); close.type = 'button'; close.className = 'btn'; close.textContent = 'Close';
    close.addEventListener('click', () => dialog.close());
    dialog.append(heading, hint, area, close);
    dialog.addEventListener('close', () => dialog.remove(), { once:true });
    document.body.append(dialog); dialog.showModal(); area.focus(); area.select();
  }
}
    return {build, text, copySession, localTime};
  }
};
