// Reading encrypted backups: the file format, the recovery key, and what the sync engine
// does with an encrypted cloud copy. This version must never replace one with a plain copy.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
const {seal,keyId,keyText,KEY,OTHER}=require('./encrypted-backup.cjs');
const root=path.resolve(__dirname,'../..');
const KEY_RECORD='wellbeing.recovery-key.v1',PAUSE='checkin.v1.remote-paused';
const cfg={endpoint:'https://storage.test',region:'test',bucket:'apps',pathStyle:true,accessKeyId:'fake',secretAccessKey:'synthetic',syncMode:'conditional',objectKey:'checkin-backup.json'};
const plain=value=>JSON.parse(JSON.stringify(value));
function device(map=new Map()){
  const calls=[],toasts=[],dialogs=[],objects=new Map();
  const ctx={console,URL,TextEncoder,TextDecoder,AbortController,atob,Response,crypto:webcrypto,navigator:{onLine:true},location:{protocol:'https:',hostname:'apps.test'},
    localStorage:{getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)},setTimeout:()=>1,clearTimeout:()=>{},toasts,dialogs,
    fetch:async(url,options)=>{
      calls.push(options.method);const key=decodeURIComponent(new URL(url).pathname).slice('/apps/'.length);
      if(options.method==='PUT'){objects.set(key,options.body);return new Response('',{headers:{etag:'"2"'}});}
      return objects.has(key)?new Response(objects.get(key),{headers:{etag:'"1"'}}):new Response('<Error><Code>NoSuchKey</Code></Error>',{status:404});
    }};
  ctx.window=ctx;vm.createContext(ctx);
  for(const file of ['packages/storage-engine/local.js','packages/storage-engine/encryption.js','packages/storage-engine/remote.js','apps/checkin/checkin-core.js','apps/checkin/storage-adapter.js'])
    vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),ctx);
  const store=vm.runInContext(`CheckinStorage.create({toast:text=>toasts.push(text),confirm:async(title,body)=>{dialogs.push(title+' '+body);return true;},onLocalStatus:()=>{},onRemoteStatus:()=>{},onBusy:()=>{},onRefresh:()=>{},onRestore:()=>{}})`,ctx);
  const data=(at,note)=>{const value=plain(store.backup());value.updatedAt=at;value.entries=[{id:'e1',day:'2026-01-01',at:1767268800000,values:{},readings:{},note}];return value;};
  return {ctx,map,store,remote:store.remote,encryption:ctx.WorkoutStorage.encryption,objects,calls,toasts,dialogs,data,
    uploads:()=>calls.filter(method=>method==='PUT').length,pause:()=>JSON.parse(map.get(PAUSE)||'null')?.code??null,
    addKey:key=>ctx.WorkoutStorage.encryption.save(keyText(key))};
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
  await reject({...file,format:2},'encrypted-unreadable',/newer app version/);
  for(const part of [{format:0},{keyId:'x'},{nonce:'AAAA'},{nonce:null},{ciphertext:'%'},{ciphertext:'AAAA'}])await reject({...file,...part},'encrypted-unreadable',/damaged/);
  d.map.set(KEY_RECORD,JSON.stringify({version:1,id:keyId(KEY),key:'broken'}));await reject(file,'recovery-key',/Enter it again/);
});

test('conditional sync restores a newer encrypted copy, then pauses instead of replacing it',async()=>{
  const d=device();await d.addKey(KEY);
  const sealed=JSON.stringify(seal(d.data(100,'from cloud'),'checkin',KEY));d.objects.set(cfg.objectKey,sealed);
  d.remote.saveRemoteConfig({...cfg});await d.remote.remoteStartupSync();
  assert.equal(d.store.state.entries[0].note,'from cloud');assert.equal(d.pause(),null);
  d.store.state.entries[0].note='local edit';d.store.save();await d.remote.autoRemoteBackup();
  assert.equal(d.pause(),'encrypted');assert.equal(d.uploads(),0);assert.equal(d.objects.get(cfg.objectKey),sealed);
  for(const action of ['remotePublishLocal','remoteResumeSync'])await d.remote[action]();
  assert.equal(d.uploads(),0,'choosing the local copy cannot replace the encrypted one');assert.equal(d.pause(),'encrypted');
  assert.equal(d.store.state.entries[0].note,'local edit');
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
