// Encrypted backups: the file format, the recovery key, the switch per app, and what the sync
// engine does with encrypted and plain cloud copies. With the switch on, nothing plain is uploaded.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto,createHash}=require('node:crypto');
const {seal,unseal,keyId,keyText,KEY,OTHER}=require('./encrypted-backup.cjs');
const root=path.resolve(__dirname,'../..');
const KEY_RECORD='wellbeing.recovery-key.v1',PAUSE='checkin.v1.remote-paused';
const cfg={endpoint:'https://storage.test',region:'test',bucket:'apps',pathStyle:true,accessKeyId:'fake',secretAccessKey:'synthetic',syncMode:'conditional',objectKey:'checkin-backup.json'};
const plain=value=>JSON.parse(JSON.stringify(value));
function device(map=new Map()){
  const puts=[],d={lists:0,damage:null},tag=text=>'"'+createHash('md5').update(text).digest('hex')+'"',calls=[],toasts=[],dialogs=[],objects=new Map();
  const ctx={console,URL,TextEncoder,TextDecoder,AbortController,CompressionStream,DecompressionStream,atob,btoa,Response,crypto:webcrypto,navigator:{onLine:true},location:{protocol:'https:',hostname:'apps.test'},
    localStorage:{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)},setTimeout:()=>1,clearTimeout:()=>{},toasts,dialogs,
    fetch:async(url,options)=>{
      calls.push(options.method);
      const prefix=new URL(url).searchParams.get('prefix');
      if(prefix){d.lists++;return new Response('<ListBucketResult>'+[...objects.keys()].filter(name=>name.startsWith(prefix)).map(name=>'<Contents><Key>'+name+'</Key></Contents>').join('')+'</ListBucketResult>');}
      const key=decodeURIComponent(new URL(url).pathname).slice('/apps/'.length);
      if(options.method==='PUT'){
        if(options.headers['if-match']?options.headers['if-match']!==tag(objects.get(key)??''):objects.has(key))return new Response('',{status:412});
        objects.set(key,options.body);puts.push([key,options.body]);return new Response('');
      }
      if(d.damage&&puts.some(([name])=>name===key))return new Response(d.damage(objects.get(key)),{headers:{etag:tag(objects.get(key))}});
      return objects.has(key)?new Response(objects.get(key),{headers:{etag:tag(objects.get(key))}}):new Response('<Error><Code>NoSuchKey</Code></Error>',{status:404});
    }};
  ctx.window=ctx;vm.createContext(ctx);
  for(const file of ['packages/storage-engine/local.js','packages/storage-engine/encryption.js','packages/storage-engine/remote.js','apps/checkin/checkin-core.js','apps/checkin/storage-adapter.js'])
    vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx);
  const store=vm.runInContext(`CheckinStorage.create({toast:text=>toasts.push(text),confirm:async(title,body)=>{dialogs.push(title+' '+body);return true;},onLocalStatus:()=>{},onRemoteStatus:()=>{},onBusy:()=>{},onRefresh:()=>{},onRestore:()=>{}})`,ctx);
  const data=(at,note)=>{const value=plain(store.backup());value.updatedAt=at;value.entries=[{id:'e1',day:'2026-01-01',at:1767268800000,values:{},readings:{},note}];return value;};
  return Object.assign(d,{ctx,map,store,puts,remote:store.remote,encryption:ctx.WorkoutStorage.encryption,objects,calls,toasts,dialogs,data,
    uploads:()=>calls.filter(method=>method==='PUT').length,pause:()=>JSON.parse(map.get(PAUSE)||'null')?.code??null,
    addKey:key=>ctx.WorkoutStorage.encryption.save(keyText(key))});
}

test('a recovery key reads back in any case and spacing; mistakes are refused',async()=>{
  const {encryption}=device(),text=keyText(KEY);
  // A fixed key and its text: a change here would lock people out of their backups.
  assert.equal(text,'000G-40R4-0M30-E209-185G-R38E-1W81-24GK-2GAH-C5RR-34D1-P70X-3RFW-Q0J4');
  assert.equal(keyId(KEY),'4ba84a512382fbb8');
  for(const typed of [text,text.toLowerCase(),text.replaceAll('-',' '),text.replaceAll('0','O').replaceAll('1','l')]){
    const parsed=await encryption.parseKey(typed);assert.equal(parsed.text,text);assert.equal(parsed.id,keyId(KEY));assert.deepEqual([...parsed.key],[...KEY]);
  }
  for(let index=0;index<text.length;index++)if(text[index]!=='-')
    await assert.rejects(encryption.parseKey(text.slice(0,index)+(text[index]==='Z'?'Y':'Z')+text.slice(index+1)),/typing mistake/);
  await assert.rejects(encryption.parseKey(text.slice(1)),/56 letters and digits; this one has 55/);
  await assert.rejects(encryption.parseKey('U'+text.slice(1)),/without U/);
});

test('an encrypted file opens only unchanged, with its own key and in its own app',async()=>{
  const d=device(),{encryption}=d,content={app:'checkin',note:'sömn 😴'},file=seal(content,'checkin',KEY),reject=(value,hold,message)=>assert.rejects(encryption.open(value,'checkin'),error=>{assert.equal(error.hold,hold);assert.match(error.message,message);return true;});
  await reject(file,'recovery-key',/Add its recovery key/);
  await d.addKey(OTHER);await reject(file,'recovery-key',new RegExp(keyId(KEY)));
  await d.addKey(KEY);assert.deepEqual(plain(await encryption.open(file,'checkin')),content);
  const flip=text=>{const bytes=Buffer.from(text,'base64');bytes[0]^=1;return bytes.toString('base64');};
  await reject({...file,ciphertext:flip(file.ciphertext)},'encrypted-unreadable',/damaged or was changed/);
  await reject({...file,nonce:flip(file.nonce)},'encrypted-unreadable',/damaged or was changed/);
  await reject({...seal(content,'tabata',KEY),app:'checkin'},'encrypted-unreadable',/damaged or was changed/);
  await reject(seal(content,'tabata',KEY),'encrypted-unreadable',/different app/);
  await reject({...file,format:3},'encrypted-unreadable',/newer app version/);
  for(const part of [{format:0},{keyId:'x'},{nonce:'AAAA'},{nonce:null},{ciphertext:'%'},{ciphertext:'AAAA'}])await reject({...file,...part},'encrypted-unreadable',/damaged/);
  d.map.set(KEY_RECORD,JSON.stringify({version:1,id:keyId(KEY),key:'broken'}));await reject(file,'recovery-key',/Enter it again/);
});

test('conditional sync restores a newer encrypted copy, then pauses until the person chooses',async()=>{
  const d=device();await d.addKey(KEY);
  const sealed=JSON.stringify(seal(d.data(100,'from cloud'),'checkin',KEY));d.objects.set(cfg.objectKey,sealed);
  d.remote.saveRemoteConfig({...cfg});await d.remote.remoteStartupSync();
  assert.equal(d.store.state.entries[0].note,'from cloud');assert.equal(d.pause(),null);
  d.store.state.entries[0].note='local edit';d.store.save();await d.remote.autoRemoteBackup();
  assert.equal(d.pause(),'encrypted');assert.equal(d.uploads(),0);assert.equal(d.objects.get(cfg.objectKey),sealed);
  // An explicit choice may save a plain copy; the dialog says so and the encrypted one is kept.
  await d.remote.remotePublishLocal();assert.match(d.dialogs.at(-1),/will not be encrypted/);
  const kept=[...d.objects].find(([name])=>name.includes('.snapshots/encrypted-'));assert.equal(kept[1],sealed);
  assert.equal(JSON.parse(d.objects.get(cfg.objectKey)).entries[0].note,'local edit');assert.equal(d.pause(),null);
});

test('without the right key nothing is restored or uploaded, and local data stays',async()=>{
  for(const key of [null,OTHER]){
    const d=device();if(key)await d.addKey(key);
    const sealed=JSON.stringify(seal(d.data(9e14,'from cloud'),'checkin',KEY));d.objects.set(cfg.objectKey,sealed);
    d.store.state.entries=d.data(1,'mine').entries;d.store.save(false);
    await d.remote.configure({...cfg});await d.remote.queue;await new Promise(done=>setImmediate(done));
    assert.equal(d.remote.loadRemoteConfig().bucket,'apps','the connection is saved');
    assert.equal(d.pause(),'recovery-key');await d.remote.autoRemoteBackup();await d.remote.remotePublishLocal();
    assert.equal(d.uploads(),0);assert.equal(d.objects.get(cfg.objectKey),sealed);assert.equal(d.store.state.entries[0].note,'mine');
    assert.equal(d.remote.diagnosticsPayload().lastError.category,'recovery-key');
    if(key)assert.ok(!JSON.stringify([d.remote.diagnosticsPayload(),d.remote.configPayload(true),d.store.backup()]).includes(keyText(key)),'no export holds the key');
  }
});

test('separate files: an encrypted backup restores, keeps a recovery copy and leaves uploads paused',async()=>{
  const d=device(),key='checkin-backup.json.snapshots/2026-01-01.json';
  d.store.state.entries=d.data(1,'mine').entries;d.store.save(false);
  d.objects.set(key,JSON.stringify(seal(d.data(100,'from cloud'),'checkin',KEY)));d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});
  await assert.rejects(d.remote.remoteRestoreSnapshot(key),/Add its recovery key/);
  assert.equal(d.pause(),'recovery-key');assert.equal(d.store.state.entries[0].note,'mine');
  await d.addKey(KEY);assert.equal((await d.remote.remotePreviewSnapshot(key)).encrypted,true);
  assert.equal(await d.remote.remoteRestoreSnapshot(key,{resume:true,latestAt:1}),true);
  assert.equal(d.store.state.entries[0].note,'from cloud');assert.equal(JSON.parse(d.map.get('checkin.v1.before-remote-restore')).entries[0].note,'mine');
  assert.equal(d.pause(),'encrypted');assert.equal(d.uploads(),0);
  await d.remote.remoteResumeSync();
  assert.match(d.dialogs.at(-1),/not encrypted/,'resuming says new files are plain');assert.equal(d.uploads(),1);
});

test('size limits: a full-size encrypted backup downloads; plain content stays at 8 MiB',async()=>{
  const d=device();await d.addKey(KEY);d.remote.saveRemoteConfig({...cfg});
  const max=8*1024*1024,padded=extra=>{const text=JSON.stringify(d.data(100,'x'));return text+' '.repeat(max+extra-Buffer.byteLength(text));};
  d.objects.set(cfg.objectKey,JSON.stringify(seal(padded(0),'checkin',KEY)));assert.equal((await d.remote.readRemoteBackup(d.remote.loadRemoteConfig())).encrypted,true);
  d.objects.set(cfg.objectKey,JSON.stringify(seal(padded(1),'checkin',KEY)));await assert.rejects(d.remote.readRemoteBackup(d.remote.loadRemoteConfig()),/8 MiB/);
  d.objects.set(cfg.objectKey,padded(1));await assert.rejects(d.remote.readRemoteBackup(d.remote.loadRemoteConfig()),/8 MiB/);
});

const isSealed=text=>JSON.parse(text).kind==='encrypted-backup';
const edit=(d,note)=>{d.store.state.entries=d.data(1,note).entries;d.store.save();};

test('a created key is random, reads back and is not saved until confirmed',async()=>{
  const d=device(),first=await d.encryption.create(),second=await d.encryption.create();
  assert.notEqual(first.text,second.text);assert.equal(first.text,keyText(Buffer.from(first.key)));assert.equal(first.id,keyId(Buffer.from(first.key)));
  assert.equal(d.map.has(KEY_RECORD),false);await assert.rejects(d.remote.setEncryption(true),/recovery key/);assert.equal(d.remote.encryptBackups(),false);
});

test('separate files: turning encryption on saves an encrypted copy at once, and only encrypted files after',async()=>{
  const d=device();d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(d,'privat 😴');await d.remote.autoRemoteBackup();
  assert.equal(d.puts.length,1);assert.equal(isSealed(d.puts[0][1]),false);
  await d.addKey(KEY);await d.remote.setEncryption(true);assert.equal(d.remote.readRemoteWork().pending,true,'unchanged data still needs an encrypted copy');
  await d.remote.autoRemoteBackup();await d.remote.autoRemoteBackup();
  assert.equal(d.puts.length,2,'one encrypted copy, then nothing until a change');
  edit(d,'next');await d.remote.autoRemoteBackup();
  for(const [name,body] of d.puts.slice(1)){assert.match(name,/\.snapshots\/encrypted-/);assert.ok(!body.includes('entries'));assert.equal(unseal(body,'checkin',KEY).app,'checkin');}
  assert.equal(unseal(d.puts[1][1],'checkin',KEY).entries[0].note,'privat 😴');
  assert.notEqual(JSON.parse(d.puts[1][1]).nonce,JSON.parse(d.puts[2][1]).nonce);
  assert.equal(isSealed(d.objects.get(d.puts[0][0])),false,'the earlier plain file is untouched');
  assert.equal(d.remote.readRemoteWork().pending,false);assert.equal(d.pause(),null);
  // The last guard refuses a plain body whatever called it.
  await assert.rejects(d.remote.s3Request(d.remote.loadRemoteConfig(),'PUT','{"app":"checkin"}',{headers:{'if-none-match':'*'}}),/Unencrypted upload blocked/);
  await d.remote.remoteRestoreSnapshot(d.puts[1][0],{resume:true,latestAt:1});
  assert.equal(d.store.state.entries[0].note,'privat 😴');assert.equal(d.pause(),null,'with encryption on, a restore resumes backups');
});

test('conditional sync: the plain cloud copy is replaced by a verified encrypted one and kept only encrypted',async()=>{
  const d=device();d.remote.saveRemoteConfig({...cfg});edit(d,'mine');await d.remote.autoRemoteBackup();
  assert.equal(isSealed(d.objects.get(cfg.objectKey)),false);
  await d.addKey(KEY);await d.remote.setEncryption(true);await d.remote.autoRemoteBackup();
  assert.equal(unseal(d.objects.get(cfg.objectKey),'checkin',KEY).entries[0].note,'mine');
  assert.ok(d.puts.slice(1).every(([,body])=>isSealed(body)),'no plain copy was written on the way');
  const count=d.puts.length;await d.remote.autoRemoteBackup();await d.remote.remoteStartupSync();assert.equal(d.puts.length,count);
  edit(d,'second');await d.remote.remotePublishLocal();assert.equal(unseal(d.objects.get(cfg.objectKey),'checkin',KEY).entries[0].note,'second');
  // A plain copy where this app left an encrypted one is never adopted without a choice.
  const planted=JSON.stringify(d.data(9e14,'planted'));d.objects.set(cfg.objectKey,planted);await d.remote.remoteStartupSync();
  assert.equal(d.pause(),'plain-copy');assert.equal(d.store.state.entries[0].note,'second');assert.equal(d.objects.get(cfg.objectKey),planted);
});

test('an encrypted upload that does not read back is not reported as saved',async()=>{
  for(const syncMode of ['immutable','conditional']){
    const d=device();d.remote.saveRemoteConfig({...cfg,syncMode});edit(d,'mine');await d.addKey(KEY);await d.remote.setEncryption(true);
    d.damage=text=>{const file=JSON.parse(text);file.ciphertext='AAAA'+file.ciphertext.slice(4);return JSON.stringify(file);};
    await d.remote.autoRemoteBackup();
    assert.equal(d.pause(),'encrypted-unreadable',syncMode);assert.ok(!d.remote.loadRemoteConfig().lastBackupAt);assert.equal(d.store.state.entries[0].note,'mine');
  }
});

test('with encryption on and no key, nothing is uploaded; forgetting the connection keeps the switch',async()=>{
  for(const syncMode of ['immutable','conditional']){
    const d=device();await d.addKey(KEY);await d.remote.setEncryption(true);d.encryption.forget();d.remote.saveRemoteConfig({...cfg,syncMode});edit(d,'mine');
    await d.remote.autoRemoteBackup();assert.equal(d.pause(),'recovery-key');await d.remote.remotePublishLocal();assert.equal(d.uploads(),0,syncMode);assert.equal(d.pause(),'recovery-key');
    d.remote.clearRemoteConfig();assert.equal(d.remote.encryptBackups(),true);
    await d.addKey(KEY);d.remote.saveRemoteConfig({...cfg,syncMode});await d.remote.remotePublishLocal();
    assert.equal(d.pause(),null);assert.ok(isSealed(d.puts.at(-1)[1]),syncMode);
  }
});

test('a device with the switch off pauses when another device encrypts, and remembers the choice',async()=>{
  const d=device(),name='checkin-backup.json.snapshots/encrypted-2026-01-01.json';d.objects.set(name,JSON.stringify(seal(d.data(1,'other'),'checkin',KEY)));
  d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(d,'mine');await d.remote.autoRemoteBackup();
  assert.equal(d.pause(),'encrypted');assert.equal(d.uploads(),0);
  await d.remote.remotePublishLocal();assert.match(d.dialogs.at(-1),/not encrypted/);assert.equal(d.uploads(),1);assert.equal(d.pause(),null);
  edit(d,'again');await d.remote.autoRemoteBackup();assert.equal(d.uploads(),2);assert.equal(d.lists,1,'an accepted choice is not checked again');
  // Turning encryption on, then off, saves plain files again without a pause.
  await d.addKey(KEY);await d.remote.setEncryption(true);await d.remote.autoRemoteBackup();await d.remote.setEncryption(false);
  edit(d,'plain');await d.remote.autoRemoteBackup();assert.equal(isSealed(d.puts.at(-1)[1]),false);assert.equal(d.pause(),null);
});

test('a full-size backup seals within the limit',async()=>{
  const d=device();await d.addKey(KEY);
  const fits=JSON.stringify({x:'ä'.repeat(4*1024*1024-4)});assert.equal(Buffer.byteLength(fits),8*1024*1024);
  const sealed=await d.encryption.seal(fits,'checkin');assert.ok(sealed.length<=d.encryption.FILE_BYTES);assert.equal(unseal(sealed,'checkin',KEY).x.length,4*1024*1024-4);
});

test('backups are compressed before encryption; earlier uncompressed files still open',async()=>{
  const d=device();await d.addKey(KEY);
  const content={app:'checkin',entries:Array.from({length:2000},(_,index)=>({id:'e'+index,note:'sömn 😴'}))},text=JSON.stringify(content);
  const sealed=await d.encryption.seal(text,'checkin'),file=JSON.parse(sealed);
  assert.equal(file.format,2);assert.ok(sealed.length<text.length/5);assert.deepEqual(unseal(sealed,'checkin',KEY),content);
  for(const format of [1,2])assert.deepEqual(plain(await d.encryption.open(seal(content,'checkin',KEY,format),'checkin')),content);
  // The format is authenticated, so a file cannot be relabelled.
  await assert.rejects(d.encryption.open({...file,format:1},'checkin'),/damaged or was changed/);
  assert.equal(JSON.parse(await d.encryption.seal('{}','checkin')).format,1,'text that gzip does not shrink stays uncompressed');
});

test('a browser without gzip writes format 1 and says why it cannot open format 2',async()=>{
  const d=device();await d.addKey(KEY);const text=JSON.stringify({note:'x'.repeat(5000)});
  d.ctx.CompressionStream=d.ctx.DecompressionStream=undefined;
  assert.equal(JSON.parse(await d.encryption.seal(text,'checkin')).format,1);
  await assert.rejects(d.encryption.open(seal(text,'checkin',KEY,2),'checkin'),error=>error.hold==='encrypted-unreadable'&&/Update the browser/.test(error.message));
});

test('a compressed file cannot expand past 8 MiB',async()=>{
  const d=device();await d.addKey(KEY);const text=size=>'"'+'x'.repeat(size-2)+'"',max=8*1024*1024;
  assert.equal((await d.encryption.open(seal(text(max),'checkin',KEY,2),'checkin')).length,max-2);
  await assert.rejects(d.encryption.open(seal(text(max+1),'checkin',KEY,2),'checkin'),/8 MiB/);
});

// The server keeps the upload, and the response never reaches this device.
function loseResponse(d,match){
  const send=d.ctx.fetch;let lost=0;
  d.ctx.fetch=async(url,options)=>{const response=await send(url,options);if(options.method==='PUT'&&match(url)&&!lost++)throw new TypeError('network');return response;};
}
const later=()=>new Promise(done=>setTimeout(done,3));

test('conditional sync: a lost upload response is not mistaken for another device',async()=>{
  for(const encrypted of [false,true]){
    const d=device();if(encrypted){await d.addKey(KEY);await d.remote.setEncryption(true);}
    d.remote.saveRemoteConfig({...cfg});edit(d,'one');await d.remote.autoRemoteBackup();await later();
    loseResponse(d,url=>!url.includes('.snapshots/'));edit(d,'two');await d.remote.autoRemoteBackup();
    assert.equal(d.remote.readRemoteWork().pending,true);await later();
    edit(d,'three');await d.remote.autoRemoteBackup();
    assert.equal(d.pause(),null);const text=d.objects.get(cfg.objectKey);
    assert.equal((encrypted?unseal(text,'checkin',KEY):JSON.parse(text)).entries[0].note,'three');
    assert.equal(d.remote.loadRemoteConfig().unconfirmed,undefined);
  }
});

test('conditional sync: a change from another device after a lost response still pauses',async()=>{
  const d=device();d.remote.saveRemoteConfig({...cfg});edit(d,'one');await d.remote.autoRemoteBackup();await later();
  loseResponse(d,url=>!url.includes('.snapshots/'));edit(d,'two');await d.remote.autoRemoteBackup();
  const other=JSON.stringify(d.data(9e14,'other device'));d.objects.set(cfg.objectKey,other);
  edit(d,'three');await d.remote.autoRemoteBackup();
  assert.equal(d.pause(),'conflict');assert.equal(d.objects.get(cfg.objectKey),other);
});

test('separate files: a lost response leaves one file, and an edit since then makes the second',async()=>{
  for(const encrypted of [false,true]){
    const d=device();if(encrypted){await d.addKey(KEY);await d.remote.setEncryption(true);}
    d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(d,'one');loseResponse(d,()=>true);
    await d.remote.autoRemoteBackup();await d.remote.autoRemoteBackup();
    assert.equal(d.uploads(),1);assert.equal(d.remote.readRemoteWork().pending,false);assert.ok(d.remote.loadRemoteConfig().lastBackupAt);
    edit(d,'two');loseResponse(d,()=>true);await d.remote.autoRemoteBackup();edit(d,'three');await d.remote.autoRemoteBackup();
    assert.equal(d.objects.size,3);assert.equal(d.pause(),null);
  }
});
test('separate files: an upload that never arrived is sent again',async()=>{
  const d=device();d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(d,'one');
  const send=d.ctx.fetch;d.ctx.fetch=async(url,options)=>{if(options.method==='PUT')throw new TypeError('network');return send(url,options);};
  await d.remote.autoRemoteBackup();await d.remote.autoRemoteBackup();assert.equal(d.objects.size,0);
  d.ctx.fetch=send;await d.remote.autoRemoteBackup();assert.equal(d.objects.size,1);assert.equal(d.remote.readRemoteWork().pending,false);
});
test('separate files: a file that keeps failing its check pauses backups instead of adding files',async()=>{
  for(const damage of [text=>text.replace('mine','changed'),()=>'{broken']){
    const d=device();d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(d,'mine');d.damage=damage;
    for(let attempt=0;attempt<4;attempt++)await d.remote.autoRemoteBackup();
    assert.equal(d.uploads(),1);assert.equal(d.pause(),'read-back');assert.ok(!d.remote.loadRemoteConfig().lastBackupAt);
    d.damage=null;await d.remote.remotePublishLocal();assert.equal(d.uploads(),2);assert.equal(d.pause(),null);
  }
});
test('separate files work without an exposed ETag',async()=>{
  const d=device(),send=d.ctx.fetch;d.ctx.fetch=async(url,options)=>{const response=await send(url,options);response.headers.delete('etag');return response;};
  d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(d,'one');for(let attempt=0;attempt<3;attempt++)await d.remote.autoRemoteBackup();
  assert.equal(d.uploads(),1);assert.equal(d.remote.readRemoteWork().pending,false);
  assert.equal(await d.remote.remoteRestoreSnapshot(d.puts[0][0]),true);
});
test('two backups queued together write one file',async()=>{
  const d=device();d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(d,'one');
  await Promise.all([d.remote.autoRemoteBackup(),d.remote.remoteBackup()]);assert.equal(d.uploads(),1);
});

test('rejected credentials pause backups until a working connection is saved',async()=>{
  for(const syncMode of ['immutable','conditional']){
    const d=device(),connection={...cfg,syncMode};d.remote.saveRemoteConfig(connection);edit(d,'one');
    const send=d.ctx.fetch;let calls=0;d.ctx.fetch=async()=>{calls++;return new Response('<Error><Code>InvalidAccessKeyId</Code></Error>',{status:403});};
    await d.remote.autoRemoteBackup();assert.equal(d.pause(),'credentials');const count=calls;
    edit(d,'two');await d.remote.autoRemoteBackup();await d.remote.remoteStartupSync();assert.equal(calls,count,'no request while paused');assert.equal(d.pause(),'credentials');
    assert.ok(!d.map.get(PAUSE).includes('synthetic'),'the pause record holds no secret');
    await assert.rejects(d.remote.configure({...connection}));assert.equal(d.pause(),'credentials','a failed save keeps the pause');
    // The same key, accepted again by the server, resumes when the connection is saved.
    d.ctx.fetch=send;await d.remote.configure({...connection});await d.remote.queue;assert.equal(d.pause(),null);
    await d.remote.autoRemoteBackup();assert.equal(d.uploads(),1);
  }
});
test('a connection fixed in another app ends this app’s credentials pause, and no other pause',async()=>{
  for(const [code,after] of [['credentials',null],['import','import']]){
    const d=device();d.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(d,'one');
    const send=d.ctx.fetch;d.ctx.fetch=async()=>new Response('<Error><Code>SignatureDoesNotMatch</Code></Error>',{status:403});
    if(code==='credentials')await d.remote.autoRemoteBackup();else d.remote.pauseRemoteSync('import',{code});
    assert.equal(d.pause(),code);d.ctx.fetch=send;
    const shared=JSON.parse(d.map.get('wellbeing.connection.v1'));d.map.set('wellbeing.connection.v1',JSON.stringify({...shared,secretAccessKey:'corrected'}));
    await d.remote.remoteStartupSync();assert.equal(d.pause(),after);
  }
});

test('conditional sync: retries keep the replaced cloud copy once, also when it is sealed first',async()=>{
  for(const encrypted of [false,true]){
    const d=device();d.remote.saveRemoteConfig({...cfg});edit(d,'one');await d.remote.autoRemoteBackup();await later();
    const first=d.objects.get(cfg.objectKey),kept=()=>[...d.objects].filter(([name])=>name.includes('.snapshots/'));
    if(encrypted){await d.addKey(KEY);await d.remote.setEncryption(true);}
    // The main upload fails, and so does the first response for the kept copy.
    const send=d.ctx.fetch;d.ctx.fetch=async(url,options)=>{if(options.method==='PUT'&&!url.includes('.snapshots/'))throw new TypeError('network');return send(url,options);};
    loseResponse(d,url=>url.includes('.snapshots/'));edit(d,'two');
    for(let attempt=0;attempt<5;attempt++)await d.remote.autoRemoteBackup();
    assert.equal(kept().length,1);const [name,body]=kept()[0];assert.equal(isSealed(body),encrypted);assert.equal(name.includes('/encrypted-'),encrypted);
    assert.deepEqual(encrypted?unseal(body,'checkin',KEY):JSON.parse(body),JSON.parse(first));
    d.ctx.fetch=send;await d.remote.autoRemoteBackup();assert.equal(kept().length,1);assert.equal(d.remote.readRemoteWork().pending,false);
    // The next version is a different copy and gets its own file.
    await later();edit(d,'three');await d.remote.autoRemoteBackup();assert.equal(kept().length,2);assert.equal(d.pause(),null);
  }
});
test('conditional sync: a kept copy that cannot be saved still blocks the replacement',async()=>{
  const d=device();d.remote.saveRemoteConfig({...cfg});edit(d,'one');await d.remote.autoRemoteBackup();await later();
  const first=d.objects.get(cfg.objectKey),send=d.ctx.fetch;
  d.ctx.fetch=async(url,options)=>options.method==='PUT'&&url.includes('.snapshots/')?new Response('<Error><Code>AccessDenied</Code></Error>',{status:403}):send(url,options);
  edit(d,'two');await d.remote.autoRemoteBackup();assert.equal(d.objects.get(cfg.objectKey),first);assert.equal(d.remote.readRemoteWork().pending,true);
});

// Two tabs of one app: the same saved data, bucket and (when given) browser lock.
function tabs(locks){
  const first=device(),share=d=>{d.ctx.fetch=first.ctx.fetch;if(locks)d.ctx.navigator.locks=locks;return d;};
  return {first:share(first),second:()=>share(device(first.map))};
}
function browserLock(){
  let last=Promise.resolve();const names=new Set();
  return {names,request(name,run){names.add(name);const job=last.then(run);last=job.catch(()=>{});return job;}};
}
test('two tabs upload one change once',async()=>{
  for(const syncMode of ['immutable','conditional']){
    const locks=browserLock(),{first,second}=tabs(locks);first.remote.saveRemoteConfig({...cfg,syncMode});edit(first,'one');first.store.local.flush();
    const other=second();await Promise.all([first.remote.autoRemoteBackup(),other.remote.autoRemoteBackup(),first.remote.remoteBackup()]);
    assert.equal(first.uploads(),1,syncMode);assert.deepEqual([...locks.names],['checkin.v1.upload']);assert.equal(first.remote.readRemoteWork().pending,false);
  }
  // A browser that refuses the lock still backs up, and an upload error is not mistaken for a refusal.
  const refused=tabs({request:async()=>{throw new Error('SecurityError');}}).first;refused.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(refused,'one');
  await refused.remote.autoRemoteBackup();assert.equal(refused.uploads(),1);
  const failing=tabs(browserLock()).first;failing.remote.saveRemoteConfig({...cfg,syncMode:'immutable'});edit(failing,'one');
  let puts=0;failing.ctx.fetch=async(url,options)=>{if(options.method==='PUT')puts++;return new Response('',{status:500});};await failing.remote.autoRemoteBackup();
  assert.equal(puts,1);assert.equal(failing.remote.readRemoteWork().attempts,1);
});
test('a tab with older data than the saved copy does not back it up',async()=>{
  for(const syncMode of ['immutable','conditional']){
    const {first,second}=tabs(browserLock());first.remote.saveRemoteConfig({...cfg,syncMode});edit(first,'one');first.store.local.flush();
    const older=second();await later();edit(first,'two');await first.remote.autoRemoteBackup();assert.equal(first.uploads(),1);
    assert.equal(older.store.local.stale,true);assert.equal(first.store.local.stale,false);
    if(syncMode==='immutable')await older.remote.remoteStartupSync();
    await older.remote.autoRemoteBackup();await older.remote.remoteBackup();
    assert.equal(first.uploads(),1);assert.match(older.toasts.at(-1),/newer data. Reload/);
    assert.equal(JSON.parse(first.puts[0][1]).entries[0].note,'two');assert.equal(first.pause(),null);
    assert.equal(first.remote.readRemoteWork().pending,false,'the older tab leaves no upload waiting');
  }
});
test('an edit keeps the wait after a failed upload; opening the app or a new connection does not',async()=>{
  for(const syncMode of ['immutable','conditional']){
    const d=device();d.remote.saveRemoteConfig({...cfg,syncMode});edit(d,'one');
    const send=d.ctx.fetch;d.ctx.fetch=async()=>new Response('<Error><Code>AccessDenied</Code></Error>',{status:403});
    const work=()=>d.remote.readRemoteWork(),wait=()=>Math.round((work().nextAt-Date.now())/1000);
    await d.remote.autoRemoteBackup();const since=work().failedSince;assert.ok(Date.now()-since<1000);
    for(let attempt=0;attempt<8;attempt++)await d.remote.autoRemoteBackup();
    assert.equal(d.pause(),null);assert.equal(wait(),300);edit(d,'two');assert.equal(wait(),300);assert.equal(work().failedSince,since,'the first failure is remembered');
    d.remote.scheduleRemoteBackup(0);assert.equal(wait(),0,'an explicit time is kept');
    // A clock set back leaves a wait that is too long.
    d.map.set('checkin.v1.remote-work',JSON.stringify({...work(),nextAt:Date.now()+9e6}));edit(d,'three');assert.equal(wait(),3);
    await d.remote.autoRemoteBackup();assert.equal(wait(),300);
    d.ctx.fetch=send;await d.remote.remoteStartupSync();assert.equal(wait(),3);
    await d.remote.autoRemoteBackup();assert.equal(d.uploads(),1);assert.equal(work().failedSince,undefined);edit(d,'four');assert.equal(wait(),3);
  }
});
