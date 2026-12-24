/* Lints the JavaScript inside each built page. `eslint` alone reads the module
   files, so code written inline in an app's index.html was never checked.
   Everything but the scripts becomes blank lines, so a reported line is that
   line in dist/<app>/index.html. Run npm run build first. */
import {readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {ESLint} from 'eslint';
import globals from 'globals';
import {rules} from '../eslint.config.mjs';

const root=resolve(import.meta.dirname,'..');
/* Liftlog's one-line wrappers around a controller, and two entry points, that
   only the browser suites call, by name, through the test seam. */
const wrapper=/^function (\w+)\(\.\.\.args\)\{return \w+(?:\(\))?\.\1\(\.\.\.args\);\}$/;
const testOnly=['importData','testAndSaveRemoteConfig'];

export function scriptsOnly(html){
  const blank=text=>text.replace(/[^\n]/g,'');
  let out='',at=0;
  for(const match of html.matchAll(/<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)){
    const start=match.index+match[0].indexOf('>')+1;
    out+=blank(html.slice(at,start))+match[1]+';';
    at=start+match[1].length;
  }
  return out+blank(html.slice(at));
}

const eslint=new ESLint({cwd:root,overrideConfigFile:true,overrideConfig:{
  languageOptions:{sourceType:'script',globals:{...globals.browser,WorkoutStorage:'readonly',WorkoutUpdates:'readonly',BikeStorage:'readonly'}},rules}});
let problems=0;
for(const app of ['liftlog','bike-cardio','tabata','checkin']){
  const file=join('dist',app,'index.html'),code=scriptsOnly(await readFile(join(root,file),'utf8')),lines=code.split('\n');
  if(code.trim().length<1000)throw new Error(file+': no inline scripts found');
  const [{messages}]=await eslint.lintText(code,{filePath:join(root,'inline-'+app+'.js')});
  for(const m of messages){
    const name=m.ruleId==='no-unused-vars'?m.message.match(/^'([^']+)'/)?.[1]:null;
    if(name&&(wrapper.test(lines[m.line-1])||testOnly.includes(name)))continue;
    problems++;console.error(`${file}:${m.line}:${m.column}  ${m.message}  ${m.ruleId||''}`);
  }
}
if(problems){console.error(problems+' problem'+(problems===1?'':'s')+' in inline scripts');process.exit(1);}
console.log('Inline scripts: no problems in 4 apps');
