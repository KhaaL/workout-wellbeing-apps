// Writes and opens encrypted backups from the format in STORAGE.md with Node's own crypto,
// so the shipped code is checked against a separate implementation.
const crypto=require('node:crypto');
const zlib=require('node:zlib');
const ALPHABET='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const digest=(label,key)=>crypto.createHash('sha256').update(label+'\n').update(key).digest();
const keyId=key=>digest('wellbeing-recovery-key-id',key).subarray(0,8).toString('hex');
function keyText(key){
  const bits=[...key,...digest('wellbeing-recovery-key-check',key).subarray(0,3)].map(byte=>byte.toString(2).padStart(8,'0')).join('');
  return bits.match(/.{5}/g).map(part=>ALPHABET[parseInt(part,2)]).join('').match(/.{4}/g).join('-');
}
function seal(content,app,key,format=1){
  const nonce=crypto.randomBytes(12);
  const id=keyId(key),cipher=crypto.createCipheriv('aes-256-gcm',key,nonce);
  cipher.setAAD(Buffer.from(['encrypted-backup',format,app,id].join('\n')));
  const text=typeof content==='string'?content:JSON.stringify(content);
  const plain=format===2?zlib.gzipSync(text):Buffer.from(text);
  const body=Buffer.concat([cipher.update(plain),cipher.final(),cipher.getAuthTag()]);
  return {kind:'encrypted-backup',format,app,keyId:id,nonce:nonce.toString('base64'),ciphertext:body.toString('base64')};
}
function unseal(text,app,key){
  const file=JSON.parse(text),body=Buffer.from(file.ciphertext,'base64'),decipher=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(file.nonce,'base64'));
  decipher.setAAD(Buffer.from(['encrypted-backup',file.format,app,keyId(key)].join('\n')));decipher.setAuthTag(body.subarray(-16));
  const plain=Buffer.concat([decipher.update(body.subarray(0,-16)),decipher.final()]);
  return JSON.parse((file.format===2?zlib.gunzipSync(plain):plain).toString());
}
// Synthetic keys.
const KEY=Buffer.from(Array.from({length:32},(_,index)=>index)),OTHER=Buffer.alloc(32,7);
module.exports={seal,unseal,keyId,keyText,KEY,OTHER};
