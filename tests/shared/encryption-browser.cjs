// Encrypted backups in all four apps on one origin under the production CSP: a backup this
// device cannot open pauses, one recovery key saved in Liftlog serves every app, encrypted
// cloud and downloaded files restore, no plain copy is uploaded, and the key can be forgotten.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const site=require('./site-server.cjs');
const {confirmAction}=require('./confirm-dialog.cjs');
const {seal,keyId,keyText,KEY,OTHER}=require('./encrypted-backup.cjs');
const APPS={liftlog:'liftlog.v1','bike-cardio':'bike-cardio.v1',tabata:'tabata.v1',checkin:'checkin.v1'};
(async()=>{
  const server=await site.start(),origin=server.origin;
  const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
  try{
    const context=await browser.newContext({viewport:{width:320,height:800},isMobile:true,hasTouch:true,serviceWorkers:'block',acceptDownloads:true}),errors=[],objects=new Map(),puts=[];
    await context.route('https://storage.test/**',route=>{
      const request=route.request(),url=new URL(request.url()),method=request.method(),key=decodeURIComponent(url.pathname).replace(/^\/apps\/?/,'');
      const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, PUT, DELETE','Access-Control-Allow-Headers':'authorization, content-type, x-amz-content-sha256, x-amz-date, if-match, if-none-match','Access-Control-Expose-Headers':'ETag'};
      if(method==='OPTIONS')return route.fulfill({status:200,headers:cors,body:''});
      if(method==='PUT'){puts.push(key);return route.fulfill({status:200,headers:{...cors,ETag:'"2"'},body:''});}
      if(url.searchParams.get('list-type')==='2'){
        const rows=[...objects].filter(([name])=>name.startsWith(url.searchParams.get('prefix'))).map(([name,body])=>`<Contents><Key>${name}</Key><LastModified>2026-01-01T00:00:00Z</LastModified><Size>${body.length}</Size></Contents>`).join('');
        return route.fulfill({status:200,headers:cors,body:`<ListBucketResult><IsTruncated>false</IsTruncated>${rows}</ListBucketResult>`});
      }
      return objects.has(key)?route.fulfill({status:200,headers:{...cors,ETag:'"1"'},body:objects.get(key)}):route.fulfill({status:404,headers:cors,body:'<Error><Code>NoSuchKey</Code></Error>'});
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(/Content Security Policy|Refused to/i.test(message.text()))errors.push(message.text());});
    const open=async app=>{
      await page.goto(origin+'/'+app+'/');
      await page.evaluate(()=>{const nav=[...document.querySelectorAll('.nav-btn[data-view="settings"]')].find(node=>node.getClientRects().length)||document.querySelector('.nav-btn[data-view="settings"]');nav.click();});
      await page.evaluate(()=>{for(const node of document.querySelectorAll('main details'))node.open=true;});
      await page.locator('#recoveryKey').waitFor();
    };
    const status=()=>page.locator('#storage-summary').textContent();
    const files={};
    // Each app's own backup, sealed, becomes its only cloud backup.
    for(const [app,ns] of Object.entries(APPS)){
      await open(app);const wait=page.waitForEvent('download');await page.locator('#exportBackup').click();
      const chunks=[];for await(const chunk of await (await wait).createReadStream())chunks.push(chunk);
      const backup=JSON.parse(Buffer.concat(chunks).toString());assert.ok(backup.kind==='backup'||app==='liftlog',app+' exports a plain backup');
      files[app]=JSON.stringify(seal(backup,app,KEY));objects.set(app+'-backup.json.snapshots/2026-01-01.json',files[app]);
      await page.evaluate(ns=>localStorage.setItem(ns+'.remote-paused',JSON.stringify({reason:'test',code:'manual',at:1})),ns);
    }
    await page.evaluate(()=>localStorage.setItem('wellbeing.connection.v1',JSON.stringify({endpoint:'https://storage.test',region:'test',bucket:'apps',accessKeyId:'fake',secretAccessKey:'synthetic',pathStyle:true,syncMode:'immutable'})));
    const restoreCloud=async()=>{await page.locator('#browseSnapshots').click();await page.locator('#snapshotRestore0').click();};
    for(const [app,ns] of Object.entries(APPS)){
      await open(app);await restoreCloud();
      await page.waitForFunction(ns=>JSON.parse(localStorage.getItem(ns+'.remote-paused')).code==='recovery-key',ns);
      await page.waitForFunction(()=>/does not have its recovery key/.test(document.getElementById('storage-summary').textContent));
      assert.equal(await page.evaluate(ns=>localStorage.getItem(ns+'.before-remote-restore'),ns),null,app+' restored nothing');
    }
    console.log('PASS every app pauses and restores nothing without the recovery key');

    await open('liftlog');
    await page.fill('#recoveryKey',keyText(KEY).replace('40R4','40R5'));await page.click('#saveRecoveryKey');
    await page.waitForFunction(()=>/typing mistake/.test(document.getElementById('recoveryKeyStatus').textContent));
    assert.equal(await page.isVisible('#forgetRecoveryKey'),false);
    await page.fill('#recoveryKey',keyText(KEY).toLowerCase());await page.click('#saveRecoveryKey');
    await page.waitForFunction(()=>/Recovery key saved\. Cloud backups stay paused/.test(document.getElementById('recoveryKeyStatus').textContent));
    assert.equal(await page.inputValue('#recoveryKey'),'','the typed key leaves the page');
    for(const [app,ns] of Object.entries(APPS)){
      await open(app);assert.match(await page.locator('#recoveryKeySection summary').textContent(),new RegExp('ID '+keyId(KEY)),app+' uses the shared key');
      await confirmAction(page,restoreCloud);
      await page.waitForFunction(ns=>JSON.parse(localStorage.getItem(ns+'.remote-paused')).code==='encrypted',ns);
      assert.ok(await page.evaluate(ns=>localStorage.getItem(ns+'.before-remote-restore'),ns),app+' kept a recovery copy');
      await open(app);assert.match(await status(),/this version saves only plain backups/,app);
      await page.evaluate(ns=>localStorage.removeItem(ns+'.before-remote-restore'),ns);
      await confirmAction(page,()=>page.setInputFiles('#importBackup',{name:'encrypted.json',mimeType:'application/json',buffer:Buffer.from(files[app])}));
      await page.waitForFunction(ns=>localStorage.getItem(ns+'.before-remote-restore'),ns);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),app+' fits 320 px');
      console.log('PASS '+app+': encrypted cloud and downloaded backups restore with the shared key');
    }
    assert.deepEqual(puts,[],'no app uploaded a plain copy');

    await open('checkin');await page.fill('#recoveryKey',keyText(OTHER));
    await confirmAction(page,()=>page.click('#saveRecoveryKey'),false);
    assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('wellbeing.recovery-key.v1')).id),keyId(KEY),'cancel keeps the saved key');
    await confirmAction(page,()=>page.click('#forgetRecoveryKey'));
    assert.equal(await page.evaluate(()=>localStorage.getItem('wellbeing.recovery-key.v1')),null);
    assert.equal(await page.isVisible('#forgetRecoveryKey'),false);
    console.log('PASS replacing and forgetting the key confirm first');
    await page.locator('#recoveryKeySection').scrollIntoViewIfNeeded();await page.screenshot({path:'/tmp/wellbeing-recovery-key.png'});
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
