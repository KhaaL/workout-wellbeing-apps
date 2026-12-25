/* The app update banner in every app: a waiting service-worker update shows "A new version is ready" with Later and Update,
   Later hides it until the app opens again, Update reopens the new version, and Liftlog hides it during a workout.
   Serves dist/ with a release number swapped in, as updates-browser.cjs does. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..'),apps=['liftlog','bike-cardio','tabata','checkin'],releases=new Map(apps.map(app=>[app,1]));
const server=http.createServer((req,res)=>{
  const parts=new URL(req.url,'http://localhost').pathname.split('/').filter(Boolean),app=parts.shift();
  if(!releases.has(app)){res.writeHead(404).end();return;}
  const file=parts.join('/')||'index.html',full=path.join(root,'dist',app,file);
  if(!full.startsWith(path.join(root,'dist',app)+path.sep)){res.writeHead(400).end();return;}
  try{
    let body=fs.readFileSync(full);const version=releases.get(app),sw=app==='liftlog'?'sw.js':'service-worker.js';
    if(file==='index.html')body=Buffer.from(body.toString().replace(/(<meta name="app-version" content=")[^"]+/,'$1banner-release-'+version));
    if(file===sw)body=Buffer.from(body.toString().replace(/const CACHE = '[^']+';/,`const CACHE = '${app}-shell-banner-test-${version}';`));
    const type=file.endsWith('.js')?'application/javascript':file.endsWith('.html')?'text/html':file.endsWith('.png')?'image/png':file.endsWith('.svg')?'image/svg+xml':file.endsWith('.css')?'text/css':'application/manifest+json';
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(body);
  }catch(error){res.writeHead(404).end();}
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const address='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
  try{
    for(const app of apps){
      releases.set(app,1);
      const context=await browser.newContext({viewport:{width:320,height:640}}),page=await context.newPage(),errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      const url=address+'/'+app+'/';await page.goto(url);await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
      const banner=page.getByRole('region',{name:'App update'});
      assert.equal(await banner.isVisible(),false,app+': no banner without an update');
      const version=()=>page.locator('meta[name="app-version"]').getAttribute('content');

      /* Liftlog: an update found during a workout waits for it to end. */
      if(app==='liftlog'){
        await page.locator('[data-action="start-empty"]').click();
        await page.waitForFunction(()=>!!JSON.parse(localStorage.getItem('liftlog.v1')).activeWorkout);
      }
      releases.set(app,2);
      await page.evaluate(()=>{const now=Date.now;Date.now=()=>now()+61000;document.dispatchEvent(new Event('visibilitychange'));Date.now=now;});
      await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration()).waiting);
      if(app==='liftlog'){
        await page.waitForTimeout(300);
        assert.equal(await banner.isVisible(),false,'liftlog: no banner during a workout');
        await page.locator('#overview-more').click();await page.getByRole('button',{name:'Discard workout…',exact:true}).click();
        await page.getByRole('button',{name:'Discard workout',exact:true}).click();
        await page.waitForFunction(()=>!JSON.parse(localStorage.getItem('liftlog.v1')).activeWorkout);
      }
      await banner.waitFor();
      assert.equal(await banner.getByRole('status').textContent(),'A new version is ready');
      assert.deepEqual(await banner.getByRole('button').allTextContents(),['Later','Update'],app+': Later, then Update');
      const box=await banner.boundingBox();
      assert.ok(box.x>=0&&box.x+box.width<=320,app+': the banner fits 320 px');
      assert.ok(await banner.getByRole('button',{name:'Update'}).evaluate(b=>b.getBoundingClientRect().height>=40),app+': tappable buttons');

      /* Later hides it for this visit; opening the app again offers it again. */
      await banner.getByRole('button',{name:'Later'}).click();
      assert.equal(await banner.isVisible(),false,app+': Later hides the banner');
      await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await page.waitForTimeout(100);
      assert.equal(await banner.isVisible(),false,app+': Later holds until the app opens again');
      await page.reload();await banner.waitFor();
      assert.equal(await version(),'banner-release-1');

      /* Update reopens the app on the new version, with no banner. */
      await banner.getByRole('button',{name:'Update'}).click();
      await page.waitForFunction(()=>document.querySelector('meta[name="app-version"]').content==='banner-release-2');
      await page.waitForTimeout(200);
      assert.equal(await banner.isVisible(),false,app+': no banner on the new version');
      assert.deepEqual(errors,[]);await context.close();
      console.log('PASS '+app+': update banner shows, Later hides it until reopening, Update loads the new version'+(app==='liftlog'?', hidden during a workout':''));
    }
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
