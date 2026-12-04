import {createCustomPresetStore,parsePresetBundle,stringifyPresetBundle,MAX_PRESET_BUNDLE_BYTES} from './custom-presets.js?v=e1dc302ac941';
import {DEFAULT_LOOK,LOOK_FIELDS} from './look-controls.js?v=342a676a6df4';

const $=id=>document.getElementById(id);
const PAGE_SIZE=40;

// The library owns UI and persistence. Three.js state stays in the viewer.
export function createCustomShotUI({builtins,builtinThumbnail,isReady,capture,apply,applyBuiltin,onBeginEdit,onCameraInput,onLookInput,onDirty,onRender,closeDrawer}={}) {
  let records=[],store=null,selected=null,scope='all',query='',limit=PAGE_SIZE;
  let editing=null,original=null,originalSelection=null,dirty=false,busy=false,deleted=null,disposed=false;
  let loadError='';
  let editorGeneration=0;

  const find=id=>records.find(record=>record.id===id)||null;
  const currentEntry=()=>find(selected)||builtins.find(preset=>preset.id===selected)||null;
  function notice(message,error=false){$('custom-notice').textContent=message;$('custom-notice').dataset.tone=error?'error':'normal';}
  function setBusy(value){busy=value;for(const button of $('custom-editor').querySelectorAll('button'))button.disabled=value;$('custom-save-new').disabled=value||!store||!isReady();$('custom-save-update').disabled=value||!store||!editing;}
  function setSelection(id){
    selected=id;
    for(const button of $('shot-grid').querySelectorAll('[data-shot]')){const active=button.dataset.shot===id;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
    const entry=currentEntry(),custom=!!find(id);
    $('custom-selection-actions').hidden=!custom;
    if(entry){$('shot-label').textContent=custom?entry.name:`${String(entry.order).padStart(2,'0')} · ${entry.label}`;$('shot-description').textContent=custom?'应用到当前机型 · 已保存镜头、背景和画面风格。':entry.description;}
  }
  function setStatus(message){$('custom-editor-status').textContent=message;}
  function markDirty(){
    if(disposed||busy)return;
    if(!$('custom-editor').hidden){dirty=true;setStatus('已调整，保存后可再次使用。');}
    if(find(selected)){selected=null;$('custom-selection-actions').hidden=true;for(const button of $('shot-grid').querySelectorAll('.active')){button.classList.remove('active');button.setAttribute('aria-pressed','false');}onDirty?.();}
  }
  function render(){
    if(disposed)return;
    const total=builtins.length+records.length;
    $('shot-library-count').textContent=String(total)+' SHOTS';
    $('shot-panel-toggle-label').textContent='分镜 · '+total;
    $('custom-scope-count').textContent=String(records.length);
    const q=query.trim().toLocaleLowerCase();
    const matches=entry=>!q||[entry.label,entry.name,entry.description].filter(Boolean).join(' ').toLocaleLowerCase().includes(q);
    const entries=[...(scope==='custom'?[]:builtins.filter(matches).map(data=>({kind:'builtin',data}))),...(scope==='builtin'?[]:records.filter(matches).map(data=>({kind:'custom',data})))];
    const grid=$('shot-grid');grid.replaceChildren();
    for(const {kind,data} of entries.slice(0,limit)){
      const button=document.createElement('button');button.type='button';button.className='shot-tile';button.dataset.shot=data.id;button.disabled=!isReady();
      const label=kind==='custom'?data.name:`${String(data.order).padStart(2,'0')} · ${data.label}`;
      button.title=kind==='custom'?label:label+' — '+data.description;button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed',String(selected===data.id));button.classList.toggle('active',selected===data.id);
      const image=document.createElement('img');image.alt='';image.draggable=false;image.loading='lazy';image.src=kind==='custom'?(data.thumbnail||builtinThumbnail(builtins[1])):builtinThumbnail(data);
      const badge=document.createElement('span');badge.className=kind==='custom'?'shot-custom-name':'shot-number';badge.textContent=kind==='custom'?data.name:String(data.order).padStart(2,'0');badge.setAttribute('aria-hidden','true');button.append(image,badge);
      button.addEventListener('click',()=>{closeEditor(false);closeDrawer?.();if(kind==='custom')apply(data,{animate:true});else applyBuiltin(data.id);setSelection(data.id);});grid.append(button);
    }
    const add=document.createElement('button');add.id='add-custom-shot';add.type='button';add.className='shot-tile shot-add';add.disabled=!isReady();add.setAttribute('aria-label','新建 Custom 分镜');
    const plus=document.createElement('span');plus.className='custom-plus';plus.textContent='＋';const label=document.createElement('span');label.textContent='Custom';add.append(plus,label);add.addEventListener('click',()=>beginEdit());grid.append(add);
    $('shot-results').textContent=entries.length?`${Math.min(entries.length,limit)} / ${entries.length}`:'没有匹配的分镜';
    $('shot-load-more').hidden=entries.length<=limit;
    for(const button of document.querySelectorAll('[data-shot-scope]')){const active=button.dataset.shotScope===scope;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active));}
    $('custom-export').disabled=!store||records.length===0;$('custom-import').disabled=!store;
    onRender?.();
  }
  function syncFields(){
    if(!isReady())return;
    const state=capture({thumbnail:false});
    $('custom-fov').value=String(state.camera.fov);$('custom-fov-value').textContent=Number(state.camera.fov).toFixed(1)+'°';
    const roll=Number(state.roll)||0;$('custom-roll').value=String(roll);$('custom-roll-value').textContent=roll.toFixed(0)+'°';
    for(const field of LOOK_FIELDS){const value=state.look[field.key]??DEFAULT_LOOK[field.key];$('custom-'+field.key).value=String(value);$('custom-'+field.key+'-value').textContent=Number(value).toFixed(2);}
  }
  function beginEdit(record=null){
    if(!isReady()||busy)return;
    onBeginEdit?.();
    original=capture({thumbnail:false});originalSelection=selected;editing=record?.id||null;dirty=false;editorGeneration++;
    $('custom-editor').hidden=false;$('shot-library').open=false;
    $('custom-editor-title').textContent=record?'编辑 Custom':'新建 Custom';
    $('custom-name').value=record?.name||`Custom ${String(records.length+1).padStart(2,'0')}`;
    $('custom-save-update').hidden=!editing;$('custom-save-new').textContent=editing?'另存为新预设':'保存预设';
    syncFields();setBusy(false);setStatus(loadError||'拖动手机调整视角，也可修改下方参数。');
    $('custom-editor').scrollIntoView({block:'nearest',behavior:'instant'});$('custom-name').focus({preventScroll:true});
  }
  function closeEditor(restore=false){
    if(busy)return;
    if(restore&&original&&isReady()){apply(original,{draft:true});setSelection(originalSelection);}
    editing=null;original=null;originalSelection=null;dirty=false;$('custom-editor').hidden=true;$('shot-library').open=true;
  }
  async function reload(){if(!store)return;records=await store.list();render();}
  async function save(asNew){
    if(!store||busy||!isReady())return;
    const name=$('custom-name').value.trim();if(!name){setStatus('请先给预设命名。');$('custom-name').focus();return;}
    const generation=editorGeneration;setBusy(true);setStatus('正在保存…');
    try{
      onBeginEdit?.();const snapshot=capture({thumbnail:true});
      const previous=asNew?null:find(editing);
      const saved=await store.save({...previous,...snapshot,id:previous?.id,name});
      scope='custom';query='';limit=PAGE_SIZE;$('shot-search').value='';
      await reload();setBusy(false);closeEditor(false);if(generation===editorGeneration&&isReady()){apply(saved,{immediate:true});setSelection(saved.id);}
      notice(`已保存「${saved.name}」 · 当前浏览器`);
      $('shot-grid').querySelector('[data-shot="'+saved.id+'"]')?.scrollIntoView({block:'nearest',behavior:'instant'});
    }catch(error){setBusy(false);setStatus('保存失败：'+error.message);}
  }
  async function removeSelected(){
    const record=find(selected);if(!record||!store||busy)return;
    try{await store.remove(record.id);deleted=record;selected=null;closeEditor(false);await reload();onDirty?.();$('custom-selection-actions').hidden=true;notice(`已删除「${record.name}」`);$('custom-undo').hidden=false;}catch(error){notice('删除失败：'+error.message,true);}
  }
  async function exportLibrary(){
    try{
      const text=stringifyPresetBundle(await store.list()),blob=new Blob([text],{type:'application/json'}),url=URL.createObjectURL(blob);
      const link=document.createElement('a');link.href=url;link.download='motion-studio-custom-shots.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);notice('已导出 Custom 预设库。');
    }catch(error){notice('导出失败：'+error.message,true);}
  }
  async function importLibrary(file){
    if(!file||!store)return;let imported=0;
    try{
      if(file.size>MAX_PRESET_BUNDLE_BYTES)throw new Error('文件超过 64 MB，请拆分导入。');
      const parsed=parsePresetBundle(await file.text());
      for(const record of parsed){await store.save(record);imported++;}
      scope='custom';query='';limit=PAGE_SIZE;$('shot-search').value='';
      await reload();notice(`已导入 ${imported} 个 Custom 预设。`);
    }catch(error){await reload().catch(()=>{});notice(`${imported?'已导入 '+imported+' 个；剩余':''}导入失败：${error.message}`,true);}
    finally{$('custom-import-file').value='';}
  }

  $('shot-search').addEventListener('input',()=>{query=$('shot-search').value;limit=PAGE_SIZE;render();});
  for(const button of document.querySelectorAll('[data-shot-scope]'))button.addEventListener('click',()=>{scope=button.dataset.shotScope;limit=PAGE_SIZE;render();});
  $('shot-load-more').addEventListener('click',()=>{limit+=PAGE_SIZE;render();});
  $('custom-edit-selection').addEventListener('click',()=>beginEdit(find(selected)));
  $('custom-delete-selection').addEventListener('click',removeSelected);
  $('custom-save-new').addEventListener('click',()=>save(true));$('custom-save-update').addEventListener('click',()=>save(false));$('custom-cancel').addEventListener('click',()=>closeEditor(true));
  for(const key of ['fov','roll'])$('custom-'+key).addEventListener('input',()=>{onCameraInput({fov:Number($('custom-fov').value),roll:Number($('custom-roll').value)});$('custom-'+key+'-value').textContent=Number($('custom-'+key).value).toFixed(key==='fov'?1:0)+'°';markDirty();});
  for(const field of LOOK_FIELDS)$('custom-'+field.key).addEventListener('input',()=>{const values=Object.fromEntries(LOOK_FIELDS.map(f=>[f.key,Number($('custom-'+f.key).value)]));onLookInput(values);$('custom-'+field.key+'-value').textContent=Number(values[field.key]).toFixed(2);markDirty();});
  $('custom-look-reset').addEventListener('click',()=>{onLookInput({...DEFAULT_LOOK});syncFields();markDirty();});
  $('custom-name').addEventListener('input',()=>{dirty=true;});
  $('custom-name').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();save(!editing);}});
  $('custom-export').addEventListener('click',exportLibrary);$('custom-import').addEventListener('click',()=>$('custom-import-file').click());$('custom-import-file').addEventListener('change',()=>importLibrary($('custom-import-file').files?.[0]));
  $('custom-undo').addEventListener('click',async()=>{if(!deleted||!store)return;try{await store.save(deleted);deleted=null;$('custom-undo').hidden=true;await reload();notice('已恢复删除的预设。');}catch(error){notice('恢复失败：'+error.message,true);}});
  render();
  const ready=createCustomPresetStore().then(async value=>{if(disposed){value.close();return;}store=value;await reload();$('custom-storage-note').textContent='保存在当前浏览器 · 可导出备份';setBusy(false);}).catch(error=>{loadError='预设存储不可用：'+error.message;notice(loadError,true);setBusy(false);});
  return {ready,find,render,setSelection,markDirty,closeEditor,syncFields,
    entries(){return [...builtins.map(p=>({id:p.id,label:String(p.order).padStart(2,'0')+' · '+p.label})),...records.map(p=>({id:p.id,label:p.name}))];},
    cancelForModelChange(){editorGeneration++;editing=null;original=null;originalSelection=null;dirty=false;$('custom-editor').hidden=true;$('shot-library').open=true;},
    snapshot(){return {count:records.length,total:builtins.length+records.length,mode:store?.mode||null,selected,editing,dirty,busy,scope,query,renderLimit:limit,storageError:loadError};},
    dispose(){disposed=true;store?.close();},
  };
}
