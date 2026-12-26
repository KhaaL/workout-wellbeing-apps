// Settings parity across the four apps on one origin: section order, the status
// card, one theme control, and one shared Backups & cloud storage panel with the
// same parts, fields and cloud buttons for each backup mode and pause state.
// Shared components use one class vocabulary, and the App updates status line
// has the same colour and size in every app.
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const site=require('./site-server.cjs');
const SHARED='wellbeing.connection.v1';
const APPS={
  liftlog:{ns:'liftlog.v1',order:['Storage','Rest timer','Appearance','Backups & cloud storage','Transfer templates & history','App updates','Advanced & destructive actions']},
  'bike-cardio':{ns:'bike-cardio.v1',order:['Storage','Default targets & durations','Appearance','Backups & cloud storage','App updates']},
  tabata:{ns:'tabata.v1',order:['Storage','Quick presets','Appearance','Backups & cloud storage','App updates']},
  checkin:{ns:'checkin.v1',order:['Storage','Tracked items','Check-in timing','Appearance','Backups & cloud storage','App updates','Advanced & destructive actions']}
};
const FIELDS=['Backup mode','Endpoint URL','Region','Bucket','Backup path · this app','Access key ID','Secret access key'];
const EXPECTED={
  immutable:{running:['Back up now','Pause cloud backups'],paused:['Resume backups…']},
  conditional:{running:['Sync now','Pause cloud sync','Use cloud copy…'],paused:['Keep local copy & update cloud…','Resume automatic sync…','Use cloud copy…']}
};
(async()=>{
  const server=await site.start(),origin=server.origin;
  const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
  try{
    const context=await browser.newContext({viewport:{width:1280,height:900},serviceWorkers:'block'}),errors=[];
    await context.route('https://storage.test/**',route=>{
      const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, PUT, DELETE','Access-Control-Allow-Headers':'*','Access-Control-Expose-Headers':'ETag'};
      if(route.request().method()==='PUT')return route.fulfill({status:200,headers:{...cors,ETag:'"1"'},body:''});
      return route.fulfill({status:404,headers:cors,body:'<Error><Code>NoSuchKey</Code></Error>'});
    });
    const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
    const connect=mode=>page.evaluate(([key,mode])=>{localStorage.setItem(key,JSON.stringify({endpoint:'https://storage.test',region:'test',bucket:'apps',accessKeyId:'fake',secretAccessKey:'synthetic',pathStyle:true,syncMode:mode}));},[SHARED,mode]);
    const open=async app=>{
      await page.goto(origin+'/'+app+'/');await page.locator('.nav-btn[data-view="settings"]').first().click();
      await page.evaluate(()=>{for(const node of document.querySelectorAll('main details'))node.open=true;});
    };
    // Visible cloud buttons in DOM order.
    const cloudButtons=()=>page.evaluate(()=>[...document.querySelectorAll('#cloudActions button')].filter(node=>!node.hidden&&node.getClientRects().length).map(node=>node.textContent.trim()));
    const pause=()=>page.locator('#cloudPause').click();
    const expectButtons=async(app,labels)=>{
      try{await page.waitForFunction(labels=>JSON.stringify([...document.querySelectorAll('#cloudActions button')].filter(node=>!node.hidden&&node.getClientRects().length).map(node=>node.textContent.trim()))===JSON.stringify(labels),labels,{timeout:10000});}
      catch(error){assert.deepEqual(await cloudButtons(),labels,app);}
    };
    await page.goto(origin+'/');
    const modes=[],themes=[],panels=[],updates=[];
    for(const [app,spec] of Object.entries(APPS)){
      await connect('immutable');await page.evaluate(ns=>localStorage.removeItem(ns+'.remote-paused'),spec.ns);
      await open(app);
      const view=await page.evaluate(()=>{
        const main=document.querySelector('main'),visible=node=>node.getClientRects().length>0;
        const titles=[...main.querySelectorAll('h1,h2,h3,summary')].filter(visible).map(node=>(node.matches('summary')?(node.querySelector('.settings-summary')?.firstChild||node).textContent:node.textContent).trim());
        const labels=[...main.querySelectorAll('#cloudForm .cap')].map(node=>node.textContent.trim());
        // The panel's parts and controls, which must match in every app.
        const panel=main.querySelector('.storage-panel'),shape=[...panel.querySelectorAll('h3,summary,button[id],input[id],select[id],label')].map(node=>node.tagName+'#'+node.id+':'+(node.matches('summary')?node.firstChild.firstChild.textContent:node.matches('h3,label')?node.textContent.trim():''));
        return {titles,labels,shape,status:document.querySelectorAll('#storage-summary h2').length===1,primary:document.querySelectorAll('#storage-summary .btn-primary').length,h1:[...main.querySelectorAll('h1')].filter(visible).map(node=>node.textContent.trim()),text:main.textContent,
          modes:[...main.querySelectorAll('#cloudMode option')].map(node=>[node.value,node.textContent]),
          themes:[...document.querySelectorAll('#themeChoice option')].map(node=>node.value),
          // The update status line and the classes shared components emit.
          update:(()=>{const node=document.querySelector('.app-updates .desc'),style=node&&getComputedStyle(node);return style&&{color:style.color,size:style.fontSize};})(),
          vocabulary:[...document.querySelectorAll('.storage-panel button,.storage-panel .sp-file,.app-updates button')].map(node=>node.className.split(' ').filter(name=>name.startsWith('btn')||['secondary','primary','small','stack','card'].includes(name)).join(' ')),
          toolBlocks:[...document.querySelectorAll('.storage-panel .remote-tools p,.storage-panel .remote-tools div:not(#snapshotList)')].map(node=>node.className)};
      });
      assert.deepEqual(view.h1,['Settings'],app+' has one visible h1');assert.equal(view.status,true,app+' shows the storage status card');assert.equal(view.primary,0,app+' highlights no storage button in a normal state');
      let at=-1;
      for(const title of spec.order){const next=view.titles.findIndex((text,index)=>index>at&&(text===title||text.startsWith(title+': ')));assert.ok(next>at,app+': "'+title+'" follows the earlier sections in '+JSON.stringify(view.titles));at=next;}
      assert.deepEqual(view.labels.filter(label=>FIELDS.includes(label)),FIELDS,app+' connection fields');
      for(const text of ['Path-style addressing','Check & save connection','Forget connection…','Download full backup','Restore from file'])assert.ok(view.text.includes(text),app+' shows '+text);
      assert.doesNotMatch(view.text,/legacy/i,app+' offers no legacy restore');
      modes.push(view.modes);themes.push(view.themes);panels.push(view.shape);updates.push(view.update);
      assert.ok(view.vocabulary.length>10,app+' shared buttons found');
      for(const name of view.vocabulary)assert.match(name,/^btn( btn-(primary|danger))?$/,app+' shared buttons use the btn classes: '+JSON.stringify(view.vocabulary));
      for(const name of view.toolBlocks)assert.ok(['hint','form-actions'].includes(name),app+' troubleshooting and earlier backups use hint and form-actions: '+JSON.stringify(view.toolBlocks));
      await expectButtons(app,EXPECTED.immutable.running);await pause();await expectButtons(app,EXPECTED.immutable.paused);
      await connect('conditional');await page.evaluate(ns=>localStorage.removeItem(ns+'.remote-paused'),spec.ns);await open(app);
      await expectButtons(app,EXPECTED.conditional.running);await pause();await expectButtons(app,EXPECTED.conditional.paused);
      console.log('PASS '+app+': section order, connection vocabulary and cloud buttons for both modes');
    }
    for(const list of modes)assert.deepEqual(list,[['immutable','Separate backup files (recommended)'],['conditional','Conditional sync (one shared file)']]);
    for(const list of themes)assert.deepEqual(list,themes[0]);assert.equal(themes[0].length,14);
    for(const [index,shape] of panels.entries())assert.deepEqual(shape,panels[0],Object.keys(APPS)[index]+' panel matches Liftlog\'s');
    assert.ok(updates[0]?.color&&updates[0]?.size,'the App updates status line is rendered');
    for(const [index,update] of updates.entries())assert.deepEqual(update,updates[0],Object.keys(APPS)[index]+' App updates status line matches Liftlog\'s colour and size');
    assert.ok(panels[0].length>30,'the panel shape covers its controls');
    // The phone title row is the same shell in every app: the menu (three lines, named "Menu") first, the app name beside it.
    const phone=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),small=await phone.newPage();small.on('pageerror',error=>errors.push(error.message));
    for(const app of Object.keys(APPS)){
      await small.goto(origin+'/'+app+'/');
      const row=await small.evaluate(()=>{const t=document.querySelector('.shell-title'),kids=[...t.children];
        return {order:kids.map(k=>k.className.split(' ').pop()),label:t.querySelector('.shell-menu-button').getAttribute('aria-label'),icon:!!t.querySelector('.shell-menu-button svg'),
          shown:getComputedStyle(t).display};});
      assert.equal(JSON.stringify(row),JSON.stringify({order:['shell-menu-button',''],label:'Menu',icon:true,shown:'flex'}),app+' title row: '+JSON.stringify(row));
    }
    // Storage running out, shared by all apps on the site: the status card says so in the same words, and only then.
    const notes=[];
    for(const [app,key] of Object.entries({liftlog:'liftlog.v1','bike-cardio':'bike-cardio.state.v1',tabata:'tabata.state.v1',checkin:'checkin.state.v1'})){
      if(app==='checkin')await small.evaluate(()=>localStorage.setItem('checkin.state.v1',JSON.stringify({app:'checkin',version:4,updatedAt:1,settings:{},items:[],entries:[]})));
      await small.goto(origin+'/'+app+'/');if(app==='tabata')await small.reload();
      assert.ok(await small.evaluate(key=>localStorage.getItem(key)?.length>50,key),app+' has saved data');
      const settings=small.locator('.nav-btn[data-view="settings"]:visible').first(),note=small.locator('#storage-summary .storage-space');
      await settings.click();await small.locator('#storage-summary h2').waitFor();assert.equal(await note.count(),0,app+': no storage warning with room to spare');
      await small.evaluate(()=>{let used=0;for(const key of Object.keys(localStorage))used+=key.length+localStorage.getItem(key).length;localStorage.setItem('filler','x'.repeat(5*1024*1024-used-60));});
      await small.locator('.nav-btn:not([data-view="settings"]):visible').first().click();await settings.click();await note.waitFor();
      notes.push(await note.textContent());await small.evaluate(()=>localStorage.removeItem('filler'));
    }
    assert.equal(new Set(notes).size,1);assert.match(notes[0],/may not fit/);
    await phone.close();
    console.log('PASS every app warns in the same words when browser storage runs low');
    console.log('PASS every app has the same phone title row: menu first, name beside it');
    assert.deepEqual(errors,[]);
    console.log('PASS every app offers the same backup modes, theme list and storage panel');
  }finally{await browser.close();await server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
