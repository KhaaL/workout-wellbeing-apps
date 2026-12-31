// The shared import dialog in both apps with plans: same steps, same words, same rules. The other two apps have no plans to import.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..','..');
const ride=JSON.parse(fs.readFileSync(path.join(root,'examples','bike-plan-sprint.json'),'utf8'));
const lift={exercises:[{id:'x-squat',name:'Test Squat',unit:'kg'}],routines:[{id:'day-a',name:'Day A',items:[{exerciseId:'x-squat',sets:3,repsMin:5,repsMax:8}]}]};
const APPS=[
  {app:'liftlog',other:'Bike Cardio',title:'Import templates and plans',open:'#main [data-action="import-routines"]',file:lift,otherFile:ride,count:'1 template',
    saved:()=>JSON.parse(localStorage.getItem('liftlog.v1')).routines.filter(r=>/^Day A/.test(r.name)).map(r=>[r.id,r.name,r.items[0].sets]),
    set:(f,n)=>{f.routines[0].items[0].sets=n;},drop:f=>{delete f.routines[0].id;},first:3,name:'Day A',
    bad:f=>{f.routines[0].items[0].sets=99;},error:'“Day A”, exercise 1: sets must be a whole number from 1 to 12.'},
  {app:'bike-cardio',other:'Liftlog',title:'Import planned sessions',open:'#importPlan',file:{...ride,id:'day-a',name:'Day A'},otherFile:lift,count:'1 planned session',
    saved:()=>JSON.parse(localStorage.getItem('bike-cardio.state.v1')).plans.map(p=>[p.id,p.name,p.steps[0].seconds]),
    set:(f,n)=>{f.steps[0].seconds=n;},drop:f=>{delete f.id;},first:480,name:'Day A',
    bad:f=>{f.steps[0].seconds=0;},error:'Step 1 seconds must be a whole number from 1 to 10800.'}
];
(async()=>{
 const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
 try{
  for(const {app,other,title,open,file,otherFile,count,saved,set,drop,first,name,bad,error} of APPS){
    const context=await browser.newContext({viewport:{width:320,height:640},isMobile:true,hasTouch:true,serviceWorkers:'block'}),page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const html=fs.readFileSync(path.join(root,'dist',app,'index.html'),'utf8');
    await page.route('https://import.test/**',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto('https://import.test/');
    const dlg=page.getByRole('dialog',{name:title}),status=dlg.getByRole('status').first(),save=dlg.getByRole('button',{name:'Import',exact:true});
    const start=async()=>{await page.locator(open).first().click();await dlg.waitFor();};
    const cancel=async()=>{await dlg.getByRole('button',{name:'Cancel'}).click();await dlg.waitFor({state:'detached'});};
    const said=async()=>{await page.waitForFunction(()=>document.querySelector('.plan-import .save-status').textContent);return status.textContent();};
    const paste=async object=>{await page.fill('#planImportText',typeof object==='string'?object:JSON.stringify(object));return said();};
    const press=async()=>{await save.click();await dlg.waitFor({state:'detached'});};
    const stored=async()=>{await page.waitForTimeout(400);return page.evaluate(saved);};

    // One layout: the text box is ready, Import waits for a valid plan, everything fits a 320 px screen.
    await start();
    assert.equal(await page.evaluate(()=>document.activeElement.id),'planImportText',app);
    assert.deepEqual(await dlg.getByRole('button').allTextContents(),['Choose file','Copy plan format','Cancel','Import'],app);
    assert.equal(await save.isDisabled(),true);

    // Refusals: not JSON, the other app's file, an invalid field. None of them saves anything.
    assert.match(await paste('{"name": '),/^This is not valid JSON\./);
    assert.equal(await page.getAttribute('#planImportText','aria-invalid'),'true');
    assert.equal(await paste(otherFile),`This is a ${other} file. Open ${other} and import it there.`);
    const wrong=structuredClone(file);bad(wrong);
    assert.equal(await paste(wrong),error);assert.equal(await save.isDisabled(),true);
    assert.equal(await dlg.locator('.plan-preview').count(),0);

    // A valid plan is checked without a button and previewed; editing the text withdraws the approval at once.
    assert.equal(await paste(file),count+' ready to import.');
    assert.equal(await page.getAttribute('#planImportText','aria-invalid'),null);
    assert.equal(await dlg.locator('.plan-preview h3').textContent(),name);assert.ok(await dlg.locator('.plan-preview tbody tr').count()>0);
    assert.equal(await dlg.evaluate(d=>d.scrollWidth<=d.clientWidth),true,app+': the dialog fits 320 px');
    assert.equal(await dlg.evaluate(d=>{const b=d.querySelector('.shared-actions .btn-primary').getBoundingClientRect(),r=d.getBoundingClientRect();return b.top>=r.top&&b.bottom<=r.bottom;}),true,app+': Import stays in view above a long preview');
    assert.equal(await page.evaluate(()=>{const t=document.getElementById('planImportText');t.value+=' x';t.dispatchEvent(new Event('input',{bubbles:true}));return document.querySelector('.plan-import .shared-actions .btn-primary').disabled;}),true);
    await paste(file);await press();
    assert.deepEqual(await stored(),[['day-a',name,first]]);
    assert.equal(await page.evaluate(selector=>document.activeElement===document.querySelector(selector),open),true,app+': the focus returns to the import button');

    // The same plan again: nothing to do. A file goes through the same check and says its name.
    await start();assert.equal(await paste(file),'Already saved and unchanged. There is nothing to import.');assert.equal(await save.isDisabled(),true);
    await page.locator('#planImportFile').setInputFiles({name:'plans.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(wrong))});
    assert.equal(await said(),'plans.json: '+error);assert.equal(await page.inputValue('#planImportText'),'','a chosen file replaces the pasted text');
    await cancel();

    // The same id replaces by default, in one tap; the same name and day keeps both by default.
    const next=structuredClone(file);set(next,first+1);
    await start();await paste(next);
    assert.equal(await dlg.getByRole('group',{name:`“${name}” is already saved.`}).getByRole('radio',{name:'Replace'}).isChecked(),true);
    await press();assert.deepEqual(await stored(),[['day-a',name,first+1]]);
    drop(next);set(next,first+2);
    await start();await paste(next);assert.equal(await dlg.getByRole('radio',{name:'Keep both'}).isChecked(),true);
    await press();const both=await stored();
    assert.deepEqual(both.map(row=>row.slice(1)),[[name,first+1],[name+' (copy)',first+2]]);assert.notEqual(both[1][0],'day-a');
    set(next,first+3);
    await start();await paste(next);await dlg.getByRole('radio',{name:'Replace'}).check();await press();
    assert.deepEqual((await stored()).find(row=>row[0]==='day-a'),['day-a',name,first+3],app+': a replaced plan keeps its id');
    // Keep both can be chosen for the same id too.
    set(file,first+4);await start();await paste(file);await dlg.getByRole('radio',{name:'Keep both'}).check();await press();
    assert.equal((await stored()).length,3);

    // The format text is there to read, and to copy where the clipboard is blocked.
    await start();await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:()=>Promise.reject(new Error('blocked'))}}));
    await dlg.getByRole('button',{name:'Copy plan format'}).click();assert.match(await said(),/Copying is blocked here/);
    assert.equal(await dlg.locator('.plan-format').isVisible(),true);assert.match(await dlg.locator('.plan-format').textContent(),/Reply with one JSON object/);
    await page.keyboard.press('Escape');await dlg.waitFor({state:'detached'});
    assert.deepEqual(errors,[]);await context.close();
    console.log('PASS '+app+': paste, file, check, preview, replace, keep both');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
