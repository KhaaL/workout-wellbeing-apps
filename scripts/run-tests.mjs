/* Runs test files side by side and reports every failure.
   node scripts/run-tests.mjs <folder or file>… [--skip name]…
   A folder means each .cjs file in it, except shared *harness.cjs setup, so a
   new suite runs without being listed anywhere. */
import {readdirSync,statSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {availableParallelism} from 'node:os';
import {basename,join} from 'node:path';

const LIMIT_MS=180000,targets=[],skip=new Set(),args=process.argv.slice(2);
while(args.length){const arg=args.shift();if(arg==='--skip')skip.add(args.shift());else targets.push(arg);}
const files=targets.flatMap(target=>statSync(target).isDirectory()
  ?readdirSync(target).filter(name=>name.endsWith('.cjs')&&!name.endsWith('harness.cjs')).sort().map(name=>join(target,name)):[target])
  .filter(file=>!skip.has(basename(file)));
if(!files.length){console.error('No test files found');process.exit(1);}

const run=file=>new Promise(done=>{
  const started=Date.now(),child=spawn(process.execPath,[file],{stdio:['ignore','pipe','pipe']});let output='',late=false;
  const timer=setTimeout(()=>{late=true;child.kill('SIGKILL');},LIMIT_MS);
  for(const stream of [child.stdout,child.stderr])stream.on('data',data=>{output+=data;});
  child.on('error',error=>{output+=error.stack;});
  child.on('close',code=>{clearTimeout(timer);done({file,ok:code===0&&!late,output:late?output+'\nStopped after '+LIMIT_MS/1000+' s':output,seconds:((Date.now()-started)/1000).toFixed(1)});});
});
const failed=[],queue=[...files];
await Promise.all(Array.from({length:Math.min(4,availableParallelism(),files.length)},async()=>{
  while(queue.length){
    const result=await run(queue.shift());
    console.log(`${result.ok?'ok  ':'FAIL'} ${result.file} (${result.seconds} s)`);
    if(!result.ok)failed.push(result);
  }
}));
for(const {file,output} of failed)console.error(`\n===== ${file}\n${output.trim()}`);
console.log(`\n${files.length-failed.length} of ${files.length} test files passed`);
if(failed.length){console.error('Failed: '+failed.map(({file})=>file).join(', '));process.exit(1);}
