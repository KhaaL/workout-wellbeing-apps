// A sheet closed with Escape stays closed when the app redraws before the browser reports the close, and one reopened at once stays open. node apps/liftlog/tests/sheet-close.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:appWithTestAPI(`{ render, navigate, startRoutine, get ui(){return ui}, get state(){return state} }`) }));
    await page.goto('https://liftlog.test/');
    /* close() queues the close event, as Escape does; the render runs before it. */
    const run = (id, open, reopen) => page.evaluate(async ([id, open, reopen]) => {
      const t = window.testAPI, dlg = document.querySelector(id);
      const set = on => { if (open === 'detail') t.ui.detail = on ? { kind:'exercise', id:t.state.exercises[0].id } : null; else t.ui.overviewOpen = on; };
      set(true); t.render();
      const shown = dlg.open;
      if (reopen){ set(false); t.render(); set(true); t.render(); }
      else { dlg.close(); t.render(); }
      await new Promise(done => setTimeout(done, 100));
      const result = { shown, open:dlg.open, wanted:open === 'detail' ? !!t.ui.detail : t.ui.overviewOpen, locked:document.documentElement.classList.contains('sheet-open') };
      set(false); t.render(); await new Promise(done => setTimeout(done, 100));
      set(true); t.render(); result.again = dlg.open; set(false); t.render(); await new Promise(done => setTimeout(done, 100));
      return result;
    }, [id, open, reopen]);
    const check = async (id, open) => {
      assert.deepEqual(await run(id, open, false), { shown:true, open:false, wanted:false, locked:false, again:true }, open + ': closed stays closed');
      assert.deepEqual(await run(id, open, true), { shown:true, open:true, wanted:true, locked:true, again:true }, open + ': reopened stays open');
    };
    await page.evaluate(() => window.testAPI.navigate('exercises'));
    await check('#detail-dlg', 'detail');
    await page.evaluate(() => { const t = window.testAPI; t.navigate('workout'); t.startRoutine(t.state.routines[0].id); t.ui.overviewOpen = false; t.render(); });
    await page.waitForTimeout(100);
    await check('#overview-dlg', 'overview');
    assert.deepEqual(errors, []);
    console.log('sheet-close: all checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
