/* One dialog to import plans, in Liftlog and in Bike Cardio: paste or choose a
   file, an automatic check, a preview, then Import. The app passes data and
   wording: its format, its check and its save. This module owns the markup.

   open({app, title, hint, format, count, check, save, returnFocus, file})
   - app: 'liftlog' or 'bike-cardio'. A file from the other app is refused by name.
   - format(): the text that describes the format to a chat.
   - count(entries): "2 templates and 1 plan".
   - check(object): {entries, questions, advice(answers), notes}, or throws an
     Error whose message names the invalid field.
       entry: {name, meta, notes, markdown, details, columns, rows, match}
       match: {name, same, choice}. same: the saved plan is identical, so there
         is nothing to import. choice: 'replace' or 'copy', the preselected one.
       question: {title, meta, hint, label, value, options:[{value, label, note}]}
   - save({actions, answers}): actions has 'add', 'replace', 'copy' or 'skip' per
     entry. Returns '' or the reason nothing was saved. */
/* exported WorkoutPlanImport */
const WorkoutPlanImport=(()=>{
  const el=(tag,props={},...children)=>{const node=Object.assign(document.createElement(tag),props);node.append(...children.filter(child=>child!=null));return node;};
  const button=(text,cls,run)=>{const node=el('button',{type:'button',className:'btn '+cls,textContent:text});node.addEventListener('click',run);return node;};
  // How a file shows which app it belongs to: its own marker first, then its shape.
  const APPS=[
    {id:'liftlog',name:'Liftlog',shape:o=>Array.isArray(o.routines)||Array.isArray(o.items)},
    {id:'bike-cardio',name:'Bike Cardio',shape:o=>Array.isArray(o.plans)||Array.isArray(o.steps)||Array.isArray(o.plan?.steps)}
  ];
  function sourceApp(object){
    const first=Array.isArray(object)?object[0]:object;
    if(!first||typeof first!=='object')return null;
    return APPS.find(app=>first.app===app.id)||APPS.find(app=>app.shape(first))||null;
  }
  /* JSON as it comes out of a chat: bare, or inside a ``` block with text around it. */
  function read(text,app){
    let object;
    const block=text.match(/```(?:json)?\s*([\s\S]*?)```/);
    try{object=JSON.parse(text);}
    catch{
      try{object=JSON.parse(block[1]);}
      catch{throw new Error('This is not valid JSON. Copy the whole plan, including the outer braces.');}
    }
    const from=sourceApp(object);
    if(from&&from.id!==app)throw new Error('This is a '+from.name+' file. Open '+from.name+' and import it there.');
    return object;
  }
  // "Name", "Name (copy)", "Name (copy 2)": the first one that is free, within the app's length limit.
  function freeName(name,taken,max=Infinity){
    let next=name;
    for(let n=1;taken(next);n++){const suffix=n===1?' (copy)':' (copy '+n+')';next=name.slice(0,max-suffix.length)+suffix;}
    return next;
  }
  /* Which saved plan each imported one belongs to: the same id, else the same
     name and day. A saved plan answers for one imported plan only. */
  function pair(incoming,saved,key){
    const found=incoming.map(()=>null),used=new Set();
    const claim=(by,same)=>incoming.forEach((plan,i)=>{
      if(found[i])return;
      const row=saved.find(row=>!used.has(row)&&same(plan,row));
      if(row){used.add(row);found[i]={row,by};}
    });
    claim('id',(plan,row)=>!!plan.id&&plan.id===row.id);
    claim('name',(plan,row)=>key(plan)===key(row));
    return found;
  }
  function table(columns,rows){
    return el('div',{className:'plan-table'},el('table',{},
      el('thead',{},el('tr',{},...columns.map(text=>el('th',{scope:'col',textContent:text})))),
      el('tbody',{},...rows.map(row=>el('tr',{},...row.map(text=>el('td',{textContent:text})))))));
  }
  // One plan as it will be saved. An app's own details view shows the same block.
  function entryNode(entry,{open=true,choice=null}={}){
    const node=el('section',{className:'plan-preview'},el('h3',{textContent:entry.name}),el('p',{className:'small',textContent:entry.meta}),choice);
    if(entry.markdown)node.append(el('div',{className:'small',innerHTML:WorkoutMarkdown.render(entry.markdown,{links:true})}));
    for(const text of entry.notes||[])node.append(el('p',{className:'small',textContent:text}));
    const rows=table(entry.columns,entry.rows);
    node.append(open?rows:el('details',{},el('summary',{textContent:entry.details}),rows));
    return node;
  }
  let serial=0;
  function open(options){
    document.querySelector('dialog.plan-import')?.remove();
    const opener=document.activeElement,name='plan-import-'+(++serial);
    const dlg=el('dialog',{className:'shared-dialog plan-dialog plan-import'});
    const heading=el('h2',{id:name,textContent:options.title});dlg.setAttribute('aria-labelledby',name);
    const input=el('textarea',{id:'planImportText',rows:6,spellcheck:false,autocapitalize:'off'});
    const file=el('input',{type:'file',id:'planImportFile',accept:'.json,application/json',hidden:true});file.setAttribute('aria-label','Plan file');
    const status=el('p',{className:'save-status',role:'status'}),result=el('div',{className:'plan-import-result'});
    const formatText=options.format();
    const format=el('details',{},el('summary',{textContent:'Plan format'}),el('pre',{className:'plan-format',tabIndex:0,textContent:formatText}));
    let checked=null,actions=[],answers=[],timer=0,turn=0;
    const save=button('Import','btn-primary',()=>{
      if(!checked)return;
      const failed=options.save({actions:actions.slice(),answers:answers.slice()});
      if(failed){status.textContent=failed;return;}
      dlg.close();
    });
    const clear=()=>{checked=null;actions=[];answers=[];save.disabled=true;result.replaceChildren();input.removeAttribute('aria-invalid');};
    function report(){
      const adding=checked.entries.filter((entry,i)=>actions[i]!=='skip'),same=checked.entries.length-adding.length;
      status.textContent=adding.length
        ?options.count(adding)+' ready to import.'+(same?' '+same+' already saved and unchanged.':'')
        :'Already saved and unchanged. There is nothing to import.';
      save.disabled=!adding.length;
    }
    function choiceNode(entry,i){
      if(!entry.match)return null;
      if(entry.match.same)return el('p',{className:'small plan-same',textContent:'Already saved and unchanged.'});
      const set=el('fieldset',{className:'plan-choice'},el('legend',{textContent:'“'+entry.match.name+'” is already saved.'}));
      for(const [value,text] of [['replace','Replace'],['copy','Keep both']]){
        const radio=el('input',{type:'radio',name:name+'-entry-'+i,value,checked:actions[i]===value});
        radio.addEventListener('change',()=>{if(radio.checked)actions[i]=value;});
        set.append(el('label',{},radio,text));
      }
      return set;
    }
    function questionNode(question,i,changed){
      const select=el('select',{id:name+'-question-'+i},...question.options.map(option=>el('option',{value:option.value,textContent:option.label,selected:option.value===question.value})));
      const note=el('p',{className:'small'});
      const paint=()=>{answers[i]=select.value;note.textContent=question.options[select.selectedIndex]?.note||'';note.hidden=!note.textContent;};
      select.addEventListener('change',()=>{paint();changed();});paint();
      return el('div',{className:'plan-question'},el('div',{},el('strong',{textContent:question.title}),el('p',{className:'small',textContent:question.meta}),el('p',{className:'small',textContent:question.hint})),
        el('div',{},el('label',{className:'field',textContent:question.label},select),note));
    }
    function show(){
      actions=checked.entries.map(entry=>!entry.match?'add':entry.match.same?'skip':entry.match.choice);
      answers=(checked.questions||[]).map(question=>question.value);
      const advice=el('div',{className:'plan-advice',role:'status'});
      const advise=()=>{
        const found=checked.advice?.(answers);
        advice.hidden=!found;advice.replaceChildren(...found?[el('strong',{textContent:found.title}),el('ul',{},...found.items.map(text=>el('li',{textContent:text})))]:[]);
      };
      const questions=(checked.questions||[]).map((question,i)=>questionNode(question,i,advise));advise();
      result.replaceChildren(
        ...(checked.notes||[]).map(text=>el('p',{className:'small',textContent:text})),
        ...questions.length?[el('section',{className:'plan-questions'},el('h3',{textContent:checked.questionsTitle}),el('p',{className:'small',textContent:checked.questionsHint}),...questions)]:[],
        advice,
        ...checked.entries.map((entry,i)=>entryNode(entry,{open:checked.entries.length===1,choice:choiceNode(entry,i)})));
      report();
    }
    function check(text,prefix=''){
      clear();
      if(!text.trim()){status.textContent='';return;}
      try{checked=options.check(read(text.replace(/^\ufeff/,''),options.app));}
      catch(error){status.textContent=prefix+error.message;if(!prefix)input.setAttribute('aria-invalid','true');return;}
      show();if(prefix)status.textContent=prefix+status.textContent;
    }
    /* The file stays out of the text box: a long export would freeze a phone there. */
    async function load(chosen){
      const mine=++turn;clearTimeout(timer);clear();input.value='';
      if(chosen.size>WorkoutStorage.FILE_MAX_BYTES){status.textContent='The file is over 32 MiB, the import limit on a phone. Nothing was changed.';return;}
      let text;try{text=await chosen.text();}catch{text=null;}
      if(mine!==turn||!dlg.open)return;
      if(text===null)status.textContent='The file could not be read. Nothing was changed.';
      else if(!text.trim())status.textContent=chosen.name+': the file is empty.';
      else check(text,chosen.name+': ');
    }
    input.addEventListener('input',()=>{turn++;clear();status.textContent='';clearTimeout(timer);timer=setTimeout(()=>check(input.value),250);});
    file.addEventListener('change',()=>{const chosen=file.files?.[0];file.value='';if(chosen)load(chosen);});
    async function copyFormat(){
      try{await navigator.clipboard.writeText(formatText);status.textContent='Plan format copied. Paste it into the chat and ask for the plan in this format.';}
      catch{format.open=true;status.textContent='Copying is blocked here. Select the format text below and copy it.';}
    }
    dlg.append(heading,el('p',{className:'small',textContent:options.hint}),el('label',{className:'field',textContent:'Plan JSON'},input),
      el('div',{className:'plan-import-tools'},button('Choose file','',()=>file.click()),button('Copy plan format','',copyFormat),file),
      status,result,format,el('div',{className:'shared-actions'},button('Cancel','',()=>dlg.close()),save));
    save.disabled=true;
    dlg.addEventListener('close',()=>{
      turn++;clearTimeout(timer);dlg.remove();
      // A save redraws the screen, and the button that opened the dialog with it.
      (opener?.isConnected&&opener!==document.body?opener:options.returnFocus?.())?.focus();
    },{once:true});
    document.body.append(dlg);dlg.showModal();
    if(options.file)load(options.file);else input.focus();
    return dlg;
  }
  return {open,entryNode,freeName,pair,read,sourceApp};
})();
