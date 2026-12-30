/* Encrypted backups. A backup is sealed with AES-256-GCM under
   one random 256-bit recovery key, shared by every app on the site. The key is
   random and symmetric, so there is no password to guess and no key exchange
   for a quantum computer to break. STORAGE.md documents the file format. */
WorkoutStorage.encryption = (() => {
  'use strict';
  const STORAGE_KEY='wellbeing.recovery-key.v1',KIND='encrypted-backup',PLAIN=1,GZIP=2;
  const ALPHABET='0123456789ABCDEFGHJKMNPQRSTVWXYZ',KEY_BYTES=32,CHECK_BYTES=3,KEY_CHARS=56;
  // Base64 adds a third to the content; the rest is the envelope around it.
  const FILE_BYTES=Math.ceil((WorkoutStorage.BACKUP_MAX_BYTES+16)/3)*4+1024;
  const utf8=text=>new TextEncoder().encode(text);
  const hex=bytes=>Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  const available=()=>!!globalThis.crypto?.subtle;
  const sha256=async bytes=>new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  /* `hold` marks an error that a retry cannot fix. It is the pause code cloud
     backups take, so nothing is restored, overwritten or uploaded meanwhile. */
  function failure(hold,message){const error=new Error(message);error.hold=hold;return error;}
  async function digest(label,key){
    const prefix=utf8(label+'\n'),input=new Uint8Array(prefix.length+key.length);
    input.set(prefix);input.set(key,prefix.length);return sha256(input);
  }
  // Names a key without revealing it: one-way, over 256 random bits.
  const keyId=async key=>hex((await digest('wellbeing-recovery-key-id',key)).slice(0,8));
  /* 32 key bytes and a 3-byte checksum as 56 Crockford base32 characters. Case,
     spaces and hyphens do not matter; O reads as 0, and I and L as 1. */
  async function parseKey(text){
    if(!available())throw new Error('Encrypted backups need HTTPS and Web Crypto.');
    const chars=String(text??'').toUpperCase().replace(/[\s-]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');
    if(chars.length!==KEY_CHARS)throw new Error('A recovery key has '+KEY_CHARS+' letters and digits; this one has '+chars.length+'.');
    const bytes=new Uint8Array(KEY_BYTES+CHECK_BYTES);let bits=0,count=0,at=0;
    for(const char of chars){
      const value=ALPHABET.indexOf(char);if(value<0)throw new Error('A recovery key has only letters and digits, without U.');
      bits=bits<<5|value;count+=5;
      if(count>=8){count-=8;bytes[at++]=bits>>count;bits&=(1<<count)-1;}
    }
    const key=bytes.slice(0,KEY_BYTES),check=(await digest('wellbeing-recovery-key-check',key)).slice(0,CHECK_BYTES);
    if(check.some((byte,index)=>byte!==bytes[KEY_BYTES+index]))throw new Error('This recovery key has a typing mistake. Check it against your copy.');
    return {key,id:await keyId(key),text:chars.match(/.{4}/g).join('-')};
  }
  // A new random key. It is not saved: the person confirms a copy of it first.
  async function create(){
    if(!available())throw new Error('Encrypted backups need HTTPS and Web Crypto.');
    const key=crypto.getRandomValues(new Uint8Array(KEY_BYTES)),check=await digest('wellbeing-recovery-key-check',key);
    let text='',bits=0,count=0;
    for(const byte of [...key,...check.slice(0,CHECK_BYTES)]){
      bits=bits<<8|byte;count+=8;
      while(count>=5){count-=5;text+=ALPHABET[bits>>count];bits&=(1<<count)-1;}
    }
    return parseKey(text);
  }
  // null when no key is saved. Throws when browser storage cannot be read.
  function saved(){
    const raw=localStorage.getItem(STORAGE_KEY);if(raw==null)return null;
    try{const record=JSON.parse(raw);return typeof record?.key==='string'&&typeof record.id==='string'?{id:record.id,key:record.key}:null;}catch(error){return null;}
  }
  async function save(text){
    const parsed=await parseKey(text);
    localStorage.setItem(STORAGE_KEY,JSON.stringify({version:1,id:parsed.id,key:parsed.text}));
    return parsed.id;
  }
  const forget=()=>localStorage.removeItem(STORAGE_KEY);
  const isEncrypted=value=>!!value&&typeof value==='object'&&value.kind===KIND;
  function decode(text,name){
    try{
      if(typeof text!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(text))throw new Error('base64');
      return Uint8Array.from(atob(text),char=>char.charCodeAt(0));
    }catch(error){throw failure('encrypted-unreadable','This encrypted backup is damaged: invalid '+name+'.');}
  }
  /* Runs bytes through a compression stream and stops above `limit` bytes. */
  async function pipe(bytes,stream,limit){
    const writer=stream.writable.getWriter(),reader=stream.readable.getReader(),parts=[];let size=0;
    // A failed write also fails the read below, which reports it.
    writer.write(bytes).then(()=>writer.close()).catch(()=>{});
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      size+=value.length;if(size>limit){reader.cancel().catch(()=>{});throw failure('encrypted-unreadable','This encrypted backup exceeds the 8 MiB limit.');}
      parts.push(value);
    }
    const all=new Uint8Array(size);let at=0;for(const part of parts){all.set(part,at);at+=part.length;}
    return all;
  }
  /* Returns the backup inside an encrypted file. The app, format and key id are
     authenticated with the content. The object path is not, because sync copies
     a file unchanged to a dated path. */
  async function open(file,app){
    if(!isEncrypted(file))throw new Error('Not an encrypted backup.');
    if(!available())throw new Error('Encrypted backups need HTTPS and Web Crypto.');
    if(![PLAIN,GZIP].includes(file.format)){
      if(Number.isSafeInteger(file.format)&&file.format>GZIP)throw failure('encrypted-unreadable','This encrypted backup is from a newer app version. Update the app, then try again.');
      throw failure('encrypted-unreadable','This encrypted backup is damaged: invalid format.');
    }
    if(file.format===GZIP&&typeof DecompressionStream!=='function')throw failure('encrypted-unreadable','This browser cannot open compressed encrypted backups. Update the browser, then try again.');
    if(file.app!==app)throw failure('encrypted-unreadable','This encrypted backup belongs to a different app.');
    if(typeof file.keyId!=='string'||!/^[0-9a-f]{16}$/.test(file.keyId))throw failure('encrypted-unreadable','This encrypted backup is damaged: invalid key ID.');
    const record=saved();
    if(!record)throw failure('recovery-key','This backup is encrypted. Add its recovery key under Backups & cloud storage → Recovery key.');
    let parsed;
    try{parsed=await parseKey(record.key);}
    catch(error){throw failure('recovery-key','The recovery key saved on this device is damaged. Enter it again under Recovery key.');}
    if(parsed.id!==file.keyId)throw failure('recovery-key','This backup needs the recovery key with ID '+file.keyId+'. This device has '+parsed.id+'.');
    const iv=decode(file.nonce,'nonce'),ciphertext=decode(file.ciphertext,'content');
    if(iv.length!==12||ciphertext.length<=16)throw failure('encrypted-unreadable','This encrypted backup is damaged: invalid length.');
    if(ciphertext.length>WorkoutStorage.BACKUP_MAX_BYTES+16)throw failure('encrypted-unreadable','This encrypted backup exceeds the 8 MiB limit.');
    const additionalData=utf8([KIND,file.format,app,file.keyId].join('\n'));
    try{
      const key=await crypto.subtle.importKey('raw',parsed.key,'AES-GCM',false,['decrypt']);
      let plain=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData,tagLength:128},key,ciphertext));
      if(file.format===GZIP)plain=await pipe(plain,new DecompressionStream('gzip'),WorkoutStorage.BACKUP_MAX_BYTES);
      return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain));
    }catch(error){if(error.hold)throw error;throw failure('encrypted-unreadable','This encrypted backup is damaged or was changed, so it was not opened.');}
  }
  function encode(bytes){
    let text='';for(let at=0;at<bytes.length;at+=32768)text+=String.fromCharCode(...bytes.subarray(at,at+32768));
    return btoa(text);
  }
  /* Seals backup text with the saved key and a new nonce, then opens the result
     as a check. The text is compressed first, because encrypted bytes no longer
     compress. A browser without gzip, or text that gzip does not shrink, gets
     format 1. Never falls back to plain text: without a usable key it throws. */
  async function seal(text,app){
    if(!available())throw new Error('Encrypted backups need HTTPS and Web Crypto.');
    const record=saved();let parsed;
    try{parsed=record&&await parseKey(record.key);}catch(error){parsed=null;}
    if(!parsed)throw failure('recovery-key','Encrypt cloud backups is on, and this device has no usable recovery key. Add it under Backups & cloud storage → Recovery key.');
    const content=utf8(text);
    if(content.length>WorkoutStorage.BACKUP_MAX_BYTES)throw new Error('Backup exceeds 8 MiB limit');
    const packed=typeof CompressionStream==='function'?await pipe(content,new CompressionStream('gzip'),Infinity):content;
    const format=packed.length<content.length?GZIP:PLAIN,body=format===GZIP?packed:content;
    const iv=crypto.getRandomValues(new Uint8Array(12)),additionalData=utf8([KIND,format,app,parsed.id].join('\n'));
    const key=await crypto.subtle.importKey('raw',parsed.key,'AES-GCM',false,['encrypt']);
    const sealed=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData,tagLength:128},key,body));
    const file={kind:KIND,format,app,keyId:parsed.id,nonce:encode(iv),ciphertext:encode(sealed)};
    if(JSON.stringify(await open(file,app))!==JSON.stringify(JSON.parse(text)))throw new Error('The encrypted backup failed its check. Nothing was uploaded.');
    return JSON.stringify(file);
  }
  return {STORAGE_KEY,FILE_BYTES,available,parseKey,create,saved,save,forget,isEncrypted,isEncryptedText:text=>typeof text==='string'&&text.startsWith('{"kind":"'+KIND+'"'),open,seal};
})();
