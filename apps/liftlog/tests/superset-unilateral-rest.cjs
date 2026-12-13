// A superset with a unilateral member: the rest bar names the next set and side of the clock it shows, whichever member is on screen, and the other member's clock sits beside it. node apps/liftlog/tests/superset-unilateral-rest.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'', ...extra });
const lib = [def('rdl', 'SL RDL', { unilateral:true, restSeconds:75, movementFamily:'hinge' }), def('row', 'Seated Row', { category:'Pull', movementFamily:'horizontal_pull' })];
const item = (id, exerciseId) => ({ id, exerciseId, sets:2, repsMin:8, repsMax:10, weight:40, supersetOf:'s' });

/* Each step: the exercise on screen, the bar's "now" line, its label, the side clocks and the clock's aria-label, after one tap on Done (40 s apart).
   The "now" line shows only while the bar counts a partner's rest and the member on screen can start. */
const unilateralFirst = [
  ['SL RDL', '', 'SL RDL rest', '', 'SL RDL rest length'],
  ['SL RDL', '', 'SL RDL set 1 (R) in', '', 'Time until SL RDL set 1, right side'],
  ['Seated Row', 'Seated Row set 1 now', 'SL RDL set 2 (L) in', '', 'Time until SL RDL set 2, left side'],
  ['SL RDL', '', 'SL RDL set 2 (L) in', 'Seated Row set 2', 'Time until SL RDL set 2, left side'],
  ['SL RDL', '', 'SL RDL set 2 (R) in', 'Seated Row set 2', 'Time until SL RDL set 2, right side'],
  ['Seated Row', '', 'Seated Row set 2 in', '', 'Time until Seated Row set 2'],
];
const unilateralSecond = [
  ['Seated Row', '', 'Seated Row rest', '', 'Seated Row rest length'],
  ['SL RDL', 'SL RDL set 1 (L) now', 'Seated Row set 2 in', '', 'Time until Seated Row set 2'],
  ['SL RDL', '', 'SL RDL set 1 (R) in', 'Seated Row set 2', 'Time until SL RDL set 1, right side'],
  ['Seated Row', '', 'Seated Row set 2 in', 'SL RDL set 2 (L)', 'Time until Seated Row set 2'],
  ['SL RDL', '', 'SL RDL set 2 (L) in', '', 'Time until SL RDL set 2, left side'],
  ['SL RDL', '', 'SL RDL set 2 (R) in', '', 'Time until SL RDL set 2, right side'],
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
        body:appWithTestAPI(`{ navigate, startRoutine, currentMemberIndex, get timer(){return timer}, get restTimers(){return restTimers}, get state(){return state} }`) }));
      await page.goto('https://liftlog.test/');
      await page.evaluate(({ lib, items }) => { const t = window.testAPI; t.state.exercises = lib;
        Object.assign(t.state.settings, { autoRest:true, defaultRest:90, unilateralStart:'left', effortMetric:'none' });
        t.state.routines = [{ id:'r', name:'Legs', items }]; t.startRoutine('r'); t.navigate('today'); }, { lib, items });
      const look = () => page.evaluate(() => { const t = window.testAPI, w = t.state.activeWorkout, others = document.querySelector('#timer-others');
        const now = document.querySelector('#timer-now');
        return [w.exercises[t.currentMemberIndex(w)].name, now.hidden ? '' : now.textContent, document.querySelector('#timer-label').textContent,
          others.hidden ? '' : [...others.querySelectorAll('.ab-other-name')].map(n => n.textContent).join(' + '),
          document.querySelector('#timer-time').getAttribute('aria-label')]; });
      for (let step = 0; step < want.length; step++) {
        if (step){
          await page.evaluate(() => { const t = window.testAPI; for (const c of [t.timer, ...t.restTimers.values()]) if (c.running) c.endsAt -= 40000; });
          await page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();
        }
        assert.deepEqual(await look(), want[step], name + ', after ' + step + ' taps');
        checks++;
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    console.log('superset-unilateral-rest: ' + checks + ' checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
