// Encrypted backups in all four apps on one origin under the production CSP: a backup this
// device cannot open pauses, one recovery key saved in Liftlog serves every app, encrypted
// cloud and downloaded files restore, and the key can be forgotten. Then a new key is created in
// one app after its copy is entered back, and each app's own switch encrypts that app's uploads.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const site=require('./site-server.cjs');
const {confirmAction}=require('./confirm-dialog.cjs');
const {seal,unseal,keyId,keyText,KEY,OTHER}=require('./encrypted-backup.cjs');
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
      if(method==='PUT'){puts.push(key);objects.set(key,request.postData());return route.fulfill({status:200,headers:{...cors,ETag:'"2"'},body:''});}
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
      await open(app);assert.match(await status(),/Encrypt cloud backups is off in this app/,app);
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

    // Create: the key is saved only once its copy has been entered back.
    const saved=name=>page.evaluate(name=>localStorage.getItem(name),name);
    await page.evaluate(names=>{for(const ns of names)localStorage.removeItem(ns+'.remote-paused');},Object.values(APPS));objects.clear();
    await open('checkin');assert.equal(await page.isChecked('#encryptBackups'),false,'off by default');
    await page.click('#encryptBackups');await page.click('#dlg-actions button >> nth=0');await page.locator('#dlg').waitFor({state:'hidden'});
    assert.equal(await page.isChecked('#encryptBackups'),false,'cancel leaves it off');
    await page.click('#encryptBackups');await page.click('#createNewKey');await page.locator('#newKeyForm').waitFor();
    const text=(await page.textContent('#recoveryKeyText')).trim();assert.match(text,/^([0-9A-HJKMNP-TV-Z]{4}-){13}[0-9A-HJKMNP-TV-Z]{4}$/);
    assert.equal(await page.isVisible('#recoveryKeyForm'),false);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'the key fits 320 px');
    await page.locator('#recoveryKeySection').scrollIntoViewIfNeeded();await page.screenshot({path:'/tmp/wellbeing-new-recovery-key.png'});
    await page.fill('#confirmRecoveryKey',keyText(OTHER));await page.click('#confirmNewKey');
    await page.waitForFunction(()=>/different recovery key/.test(document.getElementById('newKeyStatus').textContent));
    assert.equal(await saved('wellbeing.recovery-key.v1'),null);assert.equal(await saved('checkin.v1.encrypt-backups'),null);
    const wait=page.waitForEvent('download');await page.click('#downloadRecoveryKey');const file=await wait,parts=[];
    for await(const chunk of await file.createReadStream())parts.push(chunk);
    assert.ok(Buffer.concat(parts).toString().includes(text));
    await page.fill('#confirmRecoveryKey',text.toLowerCase());await page.click('#confirmNewKey');
    await page.waitForFunction(()=>localStorage.getItem('checkin.v1.encrypt-backups')&&document.getElementById('encryptBackups').checked);
    assert.equal(await page.isVisible('#recoveryKeyText'),false,'the key is hidden once saved');
    await page.click('#showRecoveryKey');assert.equal((await page.textContent('#recoveryKeyText')).trim(),text);await page.click('#showRecoveryKey');
    assert.equal(await page.isVisible('#recoveryKeyText'),false);
    const id=JSON.parse(await saved('wellbeing.recovery-key.v1')).id;
    // The key's bytes, read back with the test's own decoder.
    const bits=[...text.replaceAll('-','')].map(char=>'0123456789ABCDEFGHJKMNPQRSTVWXYZ'.indexOf(char).toString(2).padStart(5,'0')).join(''),key=Buffer.from(bits.slice(0,256).match(/.{8}/g).map(byte=>parseInt(byte,2)));
    assert.equal(keyId(key),id);console.log('PASS a new key is saved only after its copy is entered back');
    for(const [app,ns] of Object.entries(APPS)){
      await open(app);
      if(app!=='checkin'){
        assert.equal(await page.isChecked('#encryptBackups'),false,app+' has its own switch');
        await page.click('#encryptBackups');await page.waitForFunction(ns=>localStorage.getItem(ns+'.encrypt-backups'),ns);
      }
      await page.waitForFunction(()=>!document.getElementById('cloudBackup').disabled);
      puts.length=0;await page.click('#cloudBackup');
      await page.waitForFunction(ns=>JSON.parse(localStorage.getItem(ns+'.remote'))?.lastBackupEncrypted===true,ns);
      const name=[...objects.keys()].filter(name=>name.startsWith(app+'-backup.json.snapshots/')).pop();
      assert.match(name,/snapshots\/encrypted-/);unseal(objects.get(name),app,key);
      for(const [other,body] of objects)assert.equal(JSON.parse(body).kind,'encrypted-backup',other);
      assert.match(await page.textContent('#encryptStatus'),new RegExp('encrypted with key '+id));
      await page.click('#browseSnapshots');await page.locator('#snapshotList .setting-block').first().waitFor();
      assert.match(await page.textContent('#snapshotList'),/ · encrypted/);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),app+' fits 320 px');
      if(app==='checkin'){await page.locator('#encryptBackups').scrollIntoViewIfNeeded();await page.screenshot({path:'/tmp/wellbeing-encrypt-switch.png'});}
      console.log('PASS '+app+': its own switch encrypts its cloud backups with the shared key');
    }
    await confirmAction(page,()=>page.click('#encryptBackups'),false);assert.equal(await page.isChecked('#encryptBackups'),true,'cancel keeps it on');
    await confirmAction(page,()=>page.click('#encryptBackups'));await page.waitForFunction(()=>!document.getElementById('encryptBackups').checked);
    assert.equal(await saved('tabata.v1.encrypt-backups'),'1','other apps keep their switch');
    // Second device: the key from the first one, entered through the switch.
    await page.evaluate(()=>localStorage.removeItem('wellbeing.recovery-key.v1'));await open('checkin');
    await page.click('#encryptBackups');await page.click('#enterExistingKey');await page.fill('#recoveryKey',text);await page.click('#saveRecoveryKey');
    await page.waitForFunction(()=>document.getElementById('encryptBackups').checked);
    console.log('PASS turning off confirms, and an existing key turns encryption on');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();await server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
