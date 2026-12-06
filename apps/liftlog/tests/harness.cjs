// Shared setup for the browser suites: the app with a test handle, and a browser.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

/* The one line of index.html the suites depend on. Code inserted in its place
   runs inside the app's closure, which is what lets `window.testAPI` reach the
   internals by name; the served copy is the only one that carries it. */
const SEAM = '/* @test-seam */';
/* The built app: source HTML holds empty module markers that only the build
   fills, so suites run `npm run build` (or `npm test`) first. */
const APP = path.join(__dirname, '..', '..', '..', 'dist', 'liftlog', 'index.html');

/* index.html with `window.testAPI = <api>` in place of the seam. `api` is the
   source of an object literal, e.g. '{ save, get state(){ return state } }'.
   A missing or doubled marker throws here, naming the cause, instead of every
   check later failing on an undefined testAPI. */
function appWithTestAPI(api){
  const html = fs.readFileSync(APP, 'utf8');
  const found = html.split(SEAM).length - 1;
  if (found !== 1)
    throw new Error('dist/liftlog/index.html must contain the test seam ' + SEAM + ' exactly once; found ' + found +
      '. Run npm run build, or restore the seam on the line before init(); at the end of apps/liftlog/index.html.');
  /* Suites click Done boxes faster than a hand can, which the double-tap guard
     would swallow; tap-guard.cjs turns it back on through its handle. */
  return html.replace(SEAM, () => 'window.testAPI = ' + api + '; setTapGap = 0;');
}

/* BROWSER_PATH selects an installed Chromium instead of Playwright's own. */
function launchBrowser(){
  return chromium.launch({ headless:true,
    ...(process.env.BROWSER_PATH ? { executablePath:process.env.BROWSER_PATH } : {}) });
}

module.exports = { appWithTestAPI, launchBrowser };
