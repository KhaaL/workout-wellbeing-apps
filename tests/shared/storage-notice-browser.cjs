// The storage notice outside Settings in every app: a paused backup, uploads that keep failing, browser
// storage running out and cloud files adding up. Also two tabs of an app, which upload one change once.
// npm run build first.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const site=require('./site-server.cjs');
const DAY=86400000,APPS={liftlog:'liftlog.v1','bike-cardio':'bike-cardio.state.v1',tabata:'tabata.state.v1',checkin:'checkin.state.v1'};
(async()=>{
  const server=await site.start(),origin=server.origin;
  const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
  try{
    for(const [app,stateKey] of Object.entries(APPS)){
      const context=await browser.newContext({viewport:{width:320,height:640},serviceWorkers:'block'}),errors=[],objects=new Map();
      let size=10,lists=0,denyList=false;
      await context.route('https://storage.test/**',async route=>{
        const req=route.request(),url=new URL(req.url()),key=decodeURIComponent(url.pathname).split('/').slice(2).join('/');
        const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, PUT, DELETE','Access-Control-Allow-Headers':'*','Access-Control-Expose-Headers':'ETag',ETag:'"1"'};
        if(req.method()==='OPTIONS')return route.fulfill({status:200,headers:cors});
        if(url.searchParams.get('list-type')==='2'){
          if(url.searchParams.get('max-keys')==='1000')lists++; // the count and Browse; a check for encrypted files reads one
          if(denyList)return route.fulfill({status:403,headers:cors,body:'<Error><Code>AccessDenied</Code></Error>'});
          return route.fulfill({status:200,headers:cors,body:'<ListBucketResult><IsTruncated>false</IsTruncated>'+[...objects.keys()].map(name=>`<Contents><Key>${name}</Key><LastModified>2026-01-01T00:00:00Z</LastModified><Size>${size}</Size></Contents>`).join('')+'</ListBucketResult>'});
        }
        // Slow enough that two tabs overlap when nothing keeps them apart.
        if(req.method()==='PUT'){await new Promise(done=>setTimeout(done,400));objects.set(key,req.postData());return route.fulfill({status:200,headers:cors,body:''});}
        return objects.has(key)?route.fulfill({status:200,headers:cors,body:objects.get(key)}):route.fulfill({status:404,headers:cors,body:'<Error><Code>NoSuchKey</Code></Error>'});
      });
      const open=async()=>{const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));await page.goto(origin+'/'+app+'/');return page;};
      const page=await open(),notice=page.getByRole('region',{name:'Storage notice'}),ns=app+'.v1';
      const store=(key,value)=>page.evaluate(([key,value])=>value===null?localStorage.removeItem(key):localStorage.setItem(key,JSON.stringify(value)),[ns+key,value]);
      const record=key=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),ns+key);
      const nav=name=>page.locator('.nav-btn'+(name==='settings'?'[data-view="settings"]':':not([data-view="settings"])')+':visible').first();
      const reload=async()=>{await page.reload();await page.waitForTimeout(150);};
      // Data of the person's own, so the app has something to back up.
      await page.evaluate(([app,key])=>{
        const smallest={tabata:{version:3,history:[]},checkin:{version:3,items:[],entries:[]}}[app],value=JSON.parse(localStorage.getItem(key))||{app,...smallest};
        if(app==='liftlog')value.settings.lastModifiedAt=Date.now();else value.updatedAt=Date.now();
        localStorage.setItem(key,JSON.stringify(value));
      },[app,stateKey]);
      await reload();assert.equal(await notice.count(),0,app+': nothing to say without a connection');

      /* Two tabs find the same waiting change. */
      await page.evaluate(()=>localStorage.setItem('wellbeing.connection.v1',JSON.stringify({endpoint:'https://storage.test',region:'test',bucket:'apps',accessKeyId:'fake',secretAccessKey:'synthetic',pathStyle:true,syncMode:'immutable'})));
      const [second]=await Promise.all([open(),reload()]);
      await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'{}').lastBackupAt,ns+'.remote');await page.waitForTimeout(1500);
      assert.equal(objects.size,1,app+': two tabs upload one change once');
      assert.equal((await record('.cloud-files')).files,1,app+': the upload is followed by one count');
      const counted=lists;await second.close();

      /* A pause shows at once, holds while Later is not pressed, and Review opens Settings on the status card. */
      const width=()=>page.evaluate(()=>document.documentElement.scrollWidth);
      await store('.remote-paused',{reason:'x',code:'conflict',at:Date.now()});await reload();await notice.waitFor();
      assert.match(await notice.getByRole('status').textContent(),/^Cloud backups are paused since .*saved only on this device\.$/);
      assert.deepEqual(await notice.getByRole('button').allTextContents(),['Later','Review']);assert.equal(await width(),320,app+': the notice fits 320 px');
      await notice.getByRole('button',{name:'Review'}).click();await page.locator('#storage-summary').getByText('Cloud backups paused').waitFor();
      assert.equal(await notice.isVisible(),false,app+': Settings shows its status card instead');
      assert.equal(await page.evaluate(()=>!!document.activeElement.closest('#storage-summary')),true,app+': focus moves to the status card');
      await nav('today').click();await notice.waitFor();
      await notice.getByRole('button',{name:'Later'}).click();await notice.waitFor({state:'hidden'});await reload();assert.equal(await notice.count(),0,app+': Later holds after reopening');
      await store('.remote-paused',{reason:'x',code:'recovery-key',at:Date.now()+1});await reload();await notice.waitFor(); // a new pause
      await store('.remote-paused',{reason:'x',code:'manual',at:Date.now()});await reload();assert.equal(await notice.count(),0,app+': a pause the person just chose');
      await store('.remote-paused',{reason:'x',code:'manual',at:Date.now()-8*DAY});await reload();await notice.waitFor();
      await store('.remote-paused',null);await reload();assert.equal(await notice.count(),0);

      /* Uploads that keep failing for a day. Offline, so no attempt clears the record. */
      const work=await record('.remote-work');await context.setOffline(true);
      await store('.remote-work',{...work,pending:true,attempts:9,failedSince:Date.now()-2*DAY});await nav('settings').click();await nav('today').click();
      await notice.getByText(/^Cloud backups have failed since/).waitFor();await context.setOffline(false);await store('.remote-work',work);

      /* Old cloud files: the count, the card and the backup list agree. */
      const files=await record('.cloud-files');assert.equal(files.bytes,10);
      await store('.cloud-files',{...files,at:Date.now()-31*DAY});denyList=true;
      const change=()=>page.evaluate(([app,key,ns])=>{const value=JSON.parse(localStorage.getItem(key)),remote=JSON.parse(localStorage.getItem(ns+'.remote'));
        if(app==='liftlog')value.settings.lastModifiedAt=Date.now();else value.updatedAt=Date.now();
        delete remote.lastUploadedDataHash;localStorage.setItem(key,JSON.stringify(value));localStorage.setItem(ns+'.remote',JSON.stringify(remote));},[app,stateKey,ns]);
      const uploaded=async count=>{for(let i=0;i<100&&objects.size<count;i++)await page.waitForTimeout(100);assert.equal(objects.size,count);await page.waitForTimeout(500);};
      await change();await reload();await uploaded(2);
      assert.equal(lists,counted+1,app+': the monthly count');assert.equal((await record('.cloud-files')).files,undefined);assert.equal(await notice.isVisible(),false,app+': a failed count changes nothing');
      await nav('settings').click();await page.locator('#storage-summary').getByText('Backed up').waitFor();
      denyList=false;size=700*1024**2;await store('.cloud-files',{...files,at:Date.now()-31*DAY});await nav('today').click();await change();await reload();await uploaded(3);
      await notice.getByText(/files are adding up/).waitFor();await notice.getByRole('button',{name:'Review'}).click();
      assert.match(await page.locator('#storage-summary .storage-files').textContent(),/3 backup files in the cloud, 2\.1 GB.*keep the newest/);
      await page.evaluate(()=>{for(const node of document.querySelectorAll('main details'))node.open=true;});await page.locator('#browseSnapshots').click();
      await page.locator('#snapshotTotals').getByText(/never deletes them/).waitFor();
      size=10;await page.locator('#browseSnapshots').click();await page.locator('#snapshotTotals').getByText('3 backup files, 0.0 MB').waitFor();
      await nav('today').click();await page.waitForTimeout(100);assert.equal(await notice.isVisible(),false,app+': listing again clears the warning');

      /* Browser storage almost full. */
      await page.evaluate(()=>{let used=0;for(const key of Object.keys(localStorage))used+=key.length+localStorage.getItem(key).length;localStorage.setItem('filler','x'.repeat(5*1024*1024-used-1000));});
      await reload();await notice.getByText(/storage is almost full/).waitFor();await nav('settings').click();await page.locator('#storage-summary .storage-space').getByText(/almost full/).waitFor();
      await page.evaluate(()=>localStorage.removeItem('filler'));await nav('today').click();

      /* Nothing during a workout. */
      const start={liftlog:'[data-action="start-empty"]',tabata:'#start'}[app];
      if(start){
        await store('.remote-paused',{reason:'x',code:'conflict',at:Date.now()+2});await reload();await notice.waitFor();
        await page.locator(start).first().click();await notice.waitFor({state:'hidden'});
      }
      assert.deepEqual(errors,[],app+': no page errors');await context.close();
      console.log('PASS '+app+': notices for pauses, failing uploads, cloud files and browser storage; Later and Review; two tabs upload once');
    }
  }finally{await browser.close();await server.close();}
})().catch(error=>{console.error(error);process.exit(1);});
