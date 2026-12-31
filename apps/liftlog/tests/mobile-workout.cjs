// Mobile workout transitions, including four independent clocks.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:360, height:640 }, isMobile:true, hasTouch:true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI('{ navigate, render, startRoutine, finishWorkout, setWarmup, tickTimer, get state(){return state}, get timer(){return timer}, get restTimers(){return restTimers} }');
    await page.route('https://liftlog.test/**', r => r.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    const start = mode => page.evaluate(mode => {
      const t = window.testAPI, s = t.state;
      s.activeWorkout = null;
      s.workouts = [];
      s.exercises = ['Leg Press', 'Row', 'Curl'].map((name, i) => ({
        name, id:'ex' + i, category:'Other', movementFamily:['squat','horizontal_pull','curl'][i],
        unit:'kg', loadMode:'total', restSeconds:i ? 120 : 75, unilateral:mode === 'sides' && i < 2,
        archived:false, notes:'', url:'', equipmentKey:''
      }));
      Object.assign(s.settings, { autoRest:true, effortMetric:'rir', unilateralStart:'right' });
      s.routines = [{ id:'r', name:'Day', items:s.exercises.map((e, i) => ({
        id:'i'+i, exerciseId:e.id, sets:i === 1 ? 1 : 3, repsMin:8, repsMax:12, weight:20, targetRir:2,
        ...(!['plain','warn'].includes(mode) && i < 2 ? { supersetOf:'p' } : {})
      })) }];
      t.startRoutine('r');
      s.activeWorkout.skipRestWarning = mode !== 'warn';
      const [a,b] = s.activeWorkout.exercises;
      if (mode === 'sides') b.sets.push({ ...b.sets[0], id:'second' });
      if (mode === 'plain') b.skipped = true;
      if (mode === 'warm'){
        a.implementCount = 2;
        t.setWarmup(a.sets[0], true);
        a.sets[0].weight = 10;
      }
      t.navigate('today');
    }, mode);
    const tap = action => page.locator('#main [data-action="' + action + '"]').first().tap();
    const done = () => tap('one-set-done');
    const next = page.locator('.next-up');
    const advance = n => page.evaluate(n => {
      const t = window.testAPI;
      for (const c of [t.timer,...t.restTimers.values()]) if (c.running) c.endsAt -= n*1000;
      t.tickTimer();
    }, n);
    const clocks = () => page.evaluate(() => {
      const t = window.testAPI;
      return Object.fromEntries([t.timer,...t.restTimers.values()].map(c =>
        [c.key.slice(9), c.running ? c.endsAt : c.done ? 0 : -c.remaining]));
    });

    await start('plain');
    assert.equal(await page.locator('.one-set').count(), 1);
    assert.equal(await page.locator('.value-picker').count(), 0);
    const heading = await page.locator('.strip-name').evaluate(el => {
      const style = getComputedStyle(el);
      return [style.fontSize, Number(style.fontWeight), el.closest('.session-strip').offsetHeight];
    });
    assert.equal(heading[0], '17px');
    assert.ok(heading[1] >= 700 && heading[2] <= 79);
    assert.equal(await next.count(), 0);
    /* Done is gray while the set it logs is resting, fills as the rest runs, and can still be tapped. */
    const gray = () => page.locator('.one-set-done').evaluate(b => b.classList.contains('is-resting'));
    assert.equal(await gray(), false);
    await done();
    assert.equal(await gray(), true);
    const filled = () => page.locator('.one-set-done').evaluate(b => parseFloat(b.style.getPropertyValue('--rested')));
    assert.ok(await filled() < 10);
    await advance(37);
    assert.ok(await filled() > 45 && await filled() < 60, 'about half of 75 s');
    const control = id => page.locator('#' + id).tap();
    assert.equal(await page.locator('#timer-panel #timer-toggle').count(), 0);
    await control('timer-time');
    await advance(43);
    assert.equal(await gray(), false, 'filled again when the rest ends');
    assert.equal(await page.locator('#rest-readout').textContent(), 'Ready');
    await page.keyboard.press('Escape');
    await page.locator('#rest-dialog').waitFor({ state:'detached' });
    await control('timer-label');
    assert.equal(await page.locator('#timer-toggle').textContent(), 'Start rest');
    await control('timer-add30');
    await control('rest-close');
    assert.match(await page.locator('#timer-time').textContent(), /^0:(29|30)$/);
    await done();
    assert.match(await next.textContent(), /Curl/);
    await next.tap();
    await page.getByRole('button', { name:'Back', exact:true }).last().tap();
    assert.equal(await page.locator('#workout-title').textContent(), 'Leg Press');
    await done();
    assert.equal(await page.locator('#workout-title').textContent(), 'Curl');
    await tap('undo-log');
    assert.match(await next.textContent(), /Curl/);

    /* A tap during the rest asks first; the question can be turned off for this session only. */
    await start('warn');
    const ask = page.getByRole('dialog', { name:'Still resting' });
    const logged = () => page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets.filter(s => s.completed).length);
    const answer = name => ask.getByRole('button', { name, exact:true }).tap();
    await done();
    assert.equal(await ask.isVisible(), false, 'nothing to ask before the first set');
    await done();
    assert.equal(await ask.locator('p').textContent(), 'Log this set anyway?');
    assert.ok(await ask.getByRole('button', { name:'Log, skip warnings this session' }).evaluate(b => b.offsetWidth > 200 && b.offsetHeight <= 48), 'one line across the dialog at 360 px');
    await answer('Cancel');
    assert.equal(await logged(), 1);
    await done(); await page.keyboard.press('Escape');
    assert.equal(await logged(), 1);
    await done(); await answer('Log set');
    assert.equal(await logged(), 2);
    await tap('undo-log');
    await advance(80);
    await done();
    assert.equal(await logged(), 2, 'no question once the rest is over');
    await tap('undo-log');
    await start('warn');
    await done(); await done(); await answer('Log, skip warnings this session');
    assert.equal(await logged(), 2);
    await done();
    assert.equal(await ask.isVisible(), false);
    assert.equal(await logged(), 3, 'later taps log at once');
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.skipRestWarning), true);
    await page.evaluate(() => { const t = window.testAPI; t.finishWorkout(); });
    assert.equal(await page.evaluate(() => 'skipRestWarning' in window.testAPI.state.workouts[0]), false, 'the choice ends with the session');

    await start('warm');
    assert.equal(await next.count(), 0);
    assert.match(await page.locator('.load-change').textContent(), /Working set · 10 kg\/hand \(\+5 kg\)/);
    await done();
    assert.match(await next.textContent(), /B · Row/);
    await done();
    assert.match(await next.textContent(), /A · Leg Press/);
    assert.equal(await gray(), false, 'the partner is ready');
    await done();
    assert.match(await next.textContent(), /Curl/, 'the completed partner is skipped');

    await start('sides');
    assert.match(await next.textContent(), /After both sides/);
    await done();
    assert.match(await next.textContent(), /After this side/);
    assert.equal(await gray(), false, 'the other side is ready while the first rests');
    await advance(30);
    await done();
    const first = await clocks();
    await tap('undo-log');
    assert.equal((await clocks())['ex0|right'], first['ex0|right']);
    assert.equal(await page.locator('#timer-slots .ab-slot-time').count(), 1);
    await done();
    await done();
    await done();
    assert.equal(await page.locator('#timer-slots .ab-slot-time').count(), 4);
    const all = await clocks();
    await page.locator('#timer-slots .is-current .ab-slot-time').first().tap();
    assert.match(await page.locator('#rest-description').textContent(), /both sides/);
    await control('timer-toggle');
    const paused = await clocks();
    await control('timer-add30');
    const longer = await clocks();
    for (const side of ['left','right']){
      const a = 'ex0|' + side, b = 'ex1|' + side;
      assert.ok(paused[a] < 0);
      assert.ok(Math.abs(longer[a] - paused[a] + 30) < 0.01);
      assert.equal(longer[b], all[b]);
    }
    await control('timer-toggle');
    await advance(83);
    const partial = await clocks();
    assert.equal(partial['ex0|right'], 0);
    await control('timer-add30');
    const extended = await clocks();
    assert.equal(extended['ex0|right'], 0, 'a ready side stays ready');
    assert.equal(extended['ex0|left'], partial['ex0|left'] + 30000);
    await control('timer-toggle');
    await control('timer-reset');
    await control('rest-close');
    const reset = await clocks();
    assert.equal(await page.locator('#timer-slots .is-current .ab-slot-time').count(), 0);
    for (const side of ['left','right']) assert.equal(reset['ex1|' + side], partial['ex1|' + side]);
    await page.locator('.slot-control .ab-slot-time').last().tap();
    assert.match(await page.locator('#rest-title').textContent(), /Row/);
    await control('timer-add30');
    const partner = await clocks();
    for (const side of ['left','right']){
      assert.equal(partner['ex1|' + side], reset['ex1|' + side] + 30000);
      assert.equal(partner['ex0|' + side], reset['ex0|' + side]);
    }
    await control('rest-close');
    assert.match(await page.locator('.strip-name').textContent(), /Leg Press/);
    await tap('sets-view');
    await page.reload();
    assert.ok(await page.locator('.set-row').count() > 0);
    assert.deepEqual(errors, []);
    console.log('Mobile workout transitions passed');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
