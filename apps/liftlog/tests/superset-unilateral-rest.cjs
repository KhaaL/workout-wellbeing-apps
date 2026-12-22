// A superset with a unilateral member: the rest bar holds one clock per member in the routine's order, whichever member is on screen. Each names the set and side it counts down to, or "now" when that member can start; the member on screen is outlined and the bar's buttons act on its clock. node apps/liftlog/tests/superset-unilateral-rest.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'', ...extra });
const lib = [def('rdl', 'SL RDL', { unilateral:true, restSeconds:75, movementFamily:'hinge' }), def('row', 'Seated Row', { category:'Pull', movementFamily:'horizontal_pull' })];
const item = (id, exerciseId) => ({ id, exerciseId, sets:2, repsMin:8, repsMax:10, weight:40, supersetOf:'s' });

/* Each step, after one tap on Done (40 s apart): the exercise on screen, then the bar's clocks in order.
   * marks the outlined clock (the member on screen); m:ss stands for a running time. The rests are 75 s and 90 s. */
const unilateralFirst = [
  ['SL RDL', '*SL RDL: set 1 (L) now', 'Seated Row: set 1 now'],
  ['SL RDL', '*SL RDL: set 2 (L) in m:ss', 'Seated Row: set 1 now'],
  ['Seated Row', 'SL RDL: set 2 (L) in m:ss', '*Seated Row: set 1 now'],
  ['SL RDL', '*SL RDL: set 2 (L) now', 'Seated Row: set 2 in m:ss'],
  ['SL RDL', '*SL RDL: set 2 (R) now', 'Seated Row: set 2 in m:ss'],
  ['Seated Row', 'SL RDL: done', '*Seated Row: set 2 in m:ss'],
];
const unilateralSecond = [
  ['Seated Row', '*Seated Row: set 1 now', 'SL RDL: set 1 (L) now'],
  ['SL RDL', 'Seated Row: set 2 in m:ss', '*SL RDL: set 1 (L) now'],
  ['SL RDL', 'Seated Row: set 2 in m:ss', '*SL RDL: set 2 (L) in m:ss'],
  ['Seated Row', '*Seated Row: set 2 in m:ss', 'SL RDL: set 2 (L) in m:ss'],
  ['SL RDL', 'Seated Row: done', '*SL RDL: set 2 (L) now'],
  ['SL RDL', 'Seated Row: done', '*SL RDL: set 2 (R) now'],
];

(async () => {
  const browser = await launchBrowser();
  let checks = 0;
  try {
    for (const [name, items, want] of [['unilateral first', [item('i0', 'rdl'), item('i1', 'row')], unilateralFirst],
      ['unilateral second', [item('i0', 'row'), item('i1', 'rdl')], unilateralSecond]]) {
      const page = await browser.newPage({ viewport:{ width:390, height:844 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('https://liftlog.test/**', r => r.fulfill({ contentType:'text/html',
        body:appWithTestAPI(`{ navigate, startRoutine, currentMemberIndex, restKey, tickTimer, get timer(){return timer}, get restTimers(){return restTimers}, get state(){return state} }`) }));
      await page.goto('https://liftlog.test/');
      await page.evaluate(({ lib, items }) => { const t = window.testAPI; t.state.exercises = lib;
        Object.assign(t.state.settings, { autoRest:true, defaultRest:90, unilateralStart:'left', effortMetric:'none' });
        t.state.routines = [{ id:'r', name:'Legs', items }]; t.startRoutine('r'); t.navigate('today'); }, { lib, items });
      const look = () => page.evaluate(() => {
        const t = window.testAPI, w = t.state.activeWorkout, cur = t.currentMemberIndex(w);
        const shown = el => { const c = el.cloneNode(true); c.querySelectorAll('.sr-only').forEach(n => n.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
        const slots = [...document.querySelectorAll('#timer-slots .ab-slot')].map(el => (el.classList.contains('is-current') ? '*' : '') +
          shown(el.querySelector('.ab-slot-name')) + ': ' + shown(el.querySelector('.ab-slot-next')).replace(/\d+:\d\d$/, 'm:ss'));
        return { row:[w.exercises[cur].name, ...slots], buttonsActOnScreen:t.timer.key === t.restKey(w, cur),
          bigClockHidden:getComputedStyle(document.querySelector('#timer-time')).display === 'none',
          spoken:[...document.querySelectorAll('#timer-slots .ab-slot')].every(el => !/\((L|R)\)/.test(el.querySelector('.ab-slot-next').textContent) || /(left|right) side/.test(el.textContent)) };
      });
      for (let step = 0; step < want.length; step++) {
        if (step){
          await page.evaluate(() => { const t = window.testAPI; for (const c of [t.timer, ...t.restTimers.values()]) if (c.running) c.endsAt -= 40000; t.tickTimer(); });
          await page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();
        }
        assert.deepEqual(await look(), { row:want[step], buttonsActOnScreen:true, bigClockHidden:true, spoken:true }, name + ', after ' + step + ' taps');
        checks++;
      }
      /* Tapping the other member's clock switches to that member. */
      await page.locator('#timer-slots button.ab-slot').first().click();
      assert.equal((await look()).row[0], want[0][1].replace(/^\*?([^:]+):.*/, '$1'), name + ': a clock switches to its member');
      checks++;
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('superset-unilateral-rest: ' + checks + ' checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
