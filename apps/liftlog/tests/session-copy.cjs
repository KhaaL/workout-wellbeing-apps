// Copy to clipboard on a finished session: the note, then JSON with self-describing names and every logged detail. node apps/liftlog/tests/session-copy.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Other', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'other', archived:false, notes:'', url:'', ...extra });
const lib = [
  def('db-press', 'Dumbbell Press', { category:'Push', movementFamily:'horizontal_push', notes:'Bench at notch 3', restSeconds:120 }),
  def('bss', 'Split Squat', { category:'Legs', movementFamily:'squat', unilateral:true }),
  def('row', 'Seated Row', { category:'Pull', movementFamily:'horizontal_pull' }),
  def('dip', 'Dip', { unit:'bw', loadMode:'bodyweight_added', movementFamily:'vertical_push' }),
  def('plank', 'Plank', { unit:'time', loadMode:'duration', movementFamily:'core' })
];
const T = Date.parse('2026-03-02T17:00:00+01:00'), m = n => T + n * 60000;
const set = (id, extra) => ({ id, completed:true, unit:'kg', ...extra });
const previous = { id:'w-old', routineId:'r', routineName:'Upper', startedAt:T - 3 * 86400000, finishedAt:T - 3 * 86400000 + 3600000, notes:'',
  exercises:[{ exerciseId:'db-press', name:'Dumbbell Press', unit:'kg', loadMode:'total', implementCount:2, sets:[
    set('o1', { weight:40, reps:10, rir:2, completedAt:T - 3 * 86400000 + 60000 })] }] };
const session = { id:'w-now', routineId:'r', routineName:'Upper', startedAt:T, finishedAt:m(40), notes:'Felt strong',
  exercises:[
    { exerciseId:'db-press', name:'Dumbbell Press', category:'Push', unit:'kg', loadMode:'total', movementFamily:'horizontal_push', implementCount:2,
      plannedSets:2, targetRepsMin:8, targetRepsMax:10, targetRir:2, targetWeight:44, sets:[
      set('a0', { weight:20, reps:8, countForVolume:false, countForPR:false, completedAt:m(2) }),
      set('a1', { weight:44, reps:9, rir:2, completedAt:m(5) }),
      set('a2', { weight:44, reps:7, rir:1, completedAt:m(9) })] },
    { exerciseId:'row', name:'Seated Row', category:'Pull', unit:'kg', loadMode:'total', movementFamily:'horizontal_pull', targetRepsMin:10, targetRepsMax:12, sets:[
      set('r1', { weight:50, reps:13, completedAt:m(7) }), set('r2', { weight:50, reps:12, completedAt:m(11) })] },
    { exerciseId:'bss', name:'Split Squat', category:'Legs', unit:'kg', loadMode:'total', movementFamily:'squat', targetRepsMin:8, targetRepsMax:10,
      excludeFromProgression:{ reason:'injury', note:'Knee' }, sets:[
      set('b1', { weight:30, reps:8, firstSide:'left', firstSideAt:m(14), completedAt:m(15) })] },
    { exerciseId:'dip', name:'Dip', category:'Push', unit:'bw', loadMode:'bodyweight_added', movementFamily:'vertical_push', sets:[
      set('d1', { unit:'bw', weight:null, addedWeight:10, addedWeightUnit:'kg', reps:6, completedAt:m(20) })] },
    { exerciseId:'plank', name:'Plank', category:'Core', unit:'time', loadMode:'duration', movementFamily:'core', targetRepsMin:45, targetRepsMax:60, sets:[
      set('p1', { unit:'time', durationSeconds:40, completedAt:m(25) })] }
  ] };

(async () => {
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport:{ width:390, height:844 }, timezoneId:'Europe/Stockholm' });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin:'https://liftlog.test' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, openDetail, sessionCopy, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(({ lib, previous, session, T }) => {
      const t = window.testAPI;
      t.state.exercises = lib; t.state.activeWorkout = null; t.state.settings.unit = 'kg'; t.state.settings.effortMetric = 'rir'; t.state.settings.defaultRest = 90;
      t.state.bodyweights = [{ id:'bw1', loggedAt:T - 86400000, weight:80, unit:'kg' }];
      t.state.workouts = [session, previous];
      t.navigate('history'); t.openDetail('workout', 'w-now');
    }, { lib, previous, session, T });

    /* 1. The button sits on the session sheet and copies the note plus JSON. */
    await page.getByRole('button', { name:'Copy to clipboard' }).click();
    await page.waitForFunction(() => /Session copied to clipboard/.test(document.querySelector('#toast-region').textContent));
    const text = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(text, /^Lift Log session from 2026-03-02, copied for a coach\./);
    assert.match(text, /reps in reserve \(RIR\): 0 means no rep was left/);
    assert.match(text, /includes the set itself and any exercise done in between/);
    const data = JSON.parse(text.slice(text.indexOf('```json') + 7, text.lastIndexOf('```')));

    /* 2. Session level: local times with offsets, totals and bodyweight. */
    assert.deepEqual({ ...data.session }, { id:'w-now', routineId:'r', routineName:'Upper', startedAt:'2026-03-02T17:00:00+01:00', finishedAt:'2026-03-02T17:40:00+01:00',
      durationMinutes:40, notes:'Felt strong', workingSetsCompleted:7, warmupSetsCompleted:1, volumeKg:data.session.volumeKg, bodyweightKg:80 });
    assert.equal(data.settings.effortScale, 'RIR'); assert.equal(data.settings.weightUnit, 'kg'); assert.equal(data.timeZone, 'Europe/Stockholm');
    assert.deepEqual(data.exercises.map(e => e.name), ['Dumbbell Press', 'Seated Row', 'Split Squat', 'Dip', 'Plank'], 'in the order trained');

    /* 3. Weighted sets: per implement, targets, e1RM and the time between sets. */
    const press = data.exercises[0];
    assert.equal(press.libraryExerciseId, 'db-press'); assert.equal(press.implements, 2); assert.equal(press.setupNotes, 'Bench at notch 3');
    assert.equal(press.restBetweenSetsSeconds, 120); assert.equal(press.restBetweenSetsIsExerciseOwn, true);
    assert.deepEqual(press.planned, { sets:2, repsMin:8, repsMax:10, targetRir:2, targetLoadKg:44 });
    assert.deepEqual(press.alternatedWith, ['Seated Row'], 'interleaved set times show the superset');
    assert.deepEqual(press.sets[0], { setNumber:1, kind:'warm-up', isWarmup:true, completed:true, totalLoadKg:20, loadPerImplementKg:10, reps:8,
      loggedAt:'2026-03-02T17:02:00+01:00', secondsSinceSessionStart:120, secondsSincePreviousSetOfThisExercise:null, countsTowardVolume:false, countsTowardRecords:false });
    assert.equal(press.sets[2].repsVersusTarget, 'below'); assert.equal(press.sets[1].repsVersusTarget, 'within');
    assert.equal(press.sets[2].secondsSincePreviousSetOfThisExercise, 240); assert.equal(press.sets[1].estimatedOneRepMaxKg, 57.2);
    assert.deepEqual(press.previousSession, { date:'2026-02-27T17:00:00+01:00', daysBefore:3, sets:[{ kind:'working', totalLoadKg:40, loadPerImplementKg:20, reps:10, rir:2 }] });
    assert.deepEqual(press.progressionAsOfThisSession, { readyForMoreLoad:false, sessionsWithoutGain:0, stalled:false });
    assert.equal(data.exercises[1].sets[0].repsVersusTarget, 'above');

    /* 4. One side at a time, bodyweight and timed work, and an exclusion. */
    const bss = data.exercises[2];
    assert.equal(bss.unilateral, true); assert.equal(press.unilateral, false);
    assert.equal(bss.sets[0].firstSide, 'left'); assert.equal(bss.sets[0].firstSideLoggedAt, '2026-03-02T17:14:00+01:00');
    assert.equal(bss.sets[0].secondsFromFirstSideToSecondSide, 60);
    assert.deepEqual(bss.leftOutOfProgression, { reason:'Injury', note:'Knee' }); assert.equal(bss.progressionAsOfThisSession, null);
    const dip = data.exercises[3].sets[0];
    assert.equal(dip.addedLoadKg, 10); assert.equal(dip.bodyweightPlusAddedLoadKg, 90); assert.equal(dip.estimatedOneRepMaxKg, 108);
    const plank = data.exercises[4];
    assert.equal(plank.measuredAs, 'seconds'); assert.equal(plank.sets[0].seconds, 40); assert.equal(plank.sets[0].secondsVersusTarget, 'below');
    assert.equal('totalLoadKg' in plank.sets[0], false, 'no load field on timed work without a load');

    /* 5. A blocked clipboard opens a dialog with the text selected. */
    await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('blocked')); });
    await page.getByRole('button', { name:'Copy to clipboard' }).click();
    const area = page.getByRole('textbox', { name:'Session text' });
    await area.waitFor();
    assert.equal(await area.evaluate(a => a.value === document.activeElement.value && a.selectionEnd - a.selectionStart === a.value.length), true);
    assert.match(await area.inputValue(), /"format": "liftlog-session-for-coach"/);
    await page.getByRole('button', { name:'Close', exact:true }).click();

    /* 6. The sheet's buttons fit a 320 px phone. */
    await page.setViewportSize({ width:320, height:640 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

    assert.deepEqual(errors, []);
    console.log('session-copy: 6 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
