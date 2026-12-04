import {createLightingLanguage} from "./lighting-language.js";
/** Optional developer inspector. Nothing is mounted until explicitly opened. */
export function createHiddenLightingUI({rig,host=document.body}={}) {
  if(!rig?.snapshot||!rig?.configure)throw new TypeError('灯光面板需要灯光控制器');
  let panel=null,disposed=false,previousFocus=null,unsubscribe=null,localError='',soloId=null,soloEnabled=null;
  let status,warning,lightsRoot,fileInput;
  const controls=[],cards=new Map();
  const language=createLightingLanguage(), {t,bind}=language;
  const kindLabels={hemisphere:'半球柔光',directional:'平行光',reflection:'反射灯箱'};
  const el=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)bind(node,text);return node;};
  function button(text,action,className=''){const node=el('button',className,text);node.type='button';node.addEventListener('click',action);return node;}
  function current(){return rig.snapshot();}
  function apply(patch){try{localError='';rig.configure(patch);sync();}catch(error){localError=error?.message||String(error);sync();}}
  function restoreSolo(){if(!soloEnabled)return;const restore=soloEnabled;soloEnabled=null;soloId=null;rig.configure({lights:restore.map(([id,enabled])=>({id,enabled}))});}
  function solo(id){try{localError='';if(soloId===id){restoreSolo();}else{if(!soloEnabled)soloEnabled=current().settings.lights.map(light=>[light.id,light.enabled]);soloId=id;rig.configure({lights:current().settings.lights.map(light=>({id:light.id,enabled:light.id===id}))});}sync();}catch(error){localError=error.message;sync();}}
  function changeEnabled(id,enabled){try{restoreSolo();apply({lights:[{id,enabled}]});}catch(error){localError=error.message;sync();}}
  function register(input,read){controls.push({input,read});input.addEventListener('blur',()=>sync());return input;}
  function numberField(parent,label,read,write,{min=-20,max=20,range=false}={}){
    const wrap=el('label','hli-field');wrap.append(el('span','hli-field-label',label));
    const line=el('span','hli-input-line');
    if(range){const slider=el('input','hli-range');slider.type='range';slider.min=min;slider.max=max;slider.step='any';bind(slider,label,'aria-label');register(slider,read);slider.addEventListener('input',()=>write(Number(slider.value)));slider.addEventListener('change',()=>rig.flush?.());line.append(slider);}
    const input=el('input','hli-number');input.type='number';input.min=min;input.max=max;input.step='any';bind(input,label,'aria-label');register(input,read);
    input.addEventListener('input',()=>{if(input.value.trim()!==''&&Number.isFinite(input.valueAsNumber))write(input.valueAsNumber);});
    input.addEventListener('change',()=>{rig.flush?.();sync();});line.append(input);wrap.append(line);parent.append(wrap);return input;
  }
  function colorField(parent,label,read,write){
    const wrap=el('label','hli-field hli-color-field');wrap.append(el('span','hli-field-label',label));const input=el('input');input.type='color';bind(input,label,'aria-label');register(input,read);input.addEventListener('input',()=>write(input.value));input.addEventListener('change',()=>rig.flush?.());wrap.append(input);parent.append(wrap);return input;
  }
  function vectorFields(parent,label,read,write,axes=['X','Y','Z'],bounds={}){
    const group=el('fieldset','hli-vector');group.append(el('legend','',label));const row=el('div','hli-vector-row');
    axes.forEach((axis,index)=>numberField(row,axis,state=>read(state)?.[index],value=>{const values=[...read(current())];values[index]=value;write(values);},bounds));group.append(row);parent.append(group);
  }
  function makeLight(light){
    const card=el('section','hli-light');card.dataset.lightId=light.id;
    const heading=el('div','hli-light-heading');const enabledLabel=el('label','hli-enabled');
    const enabled=el('input');enabled.type='checkbox';bind(enabled,()=>t('启用')+t(light.name),'aria-label');register(enabled,state=>state.settings.lights.find(item=>item.id===light.id)?.enabled);
    enabled.addEventListener('change',()=>changeEnabled(light.id,enabled.checked));enabledLabel.append(enabled);
    const nameWrap=el('span');nameWrap.append(el('strong','',light.name),el('small','',kindLabels[light.kind]||light.kind));enabledLabel.append(nameWrap);
    const soloButton=button('单独看',()=>solo(light.id),'hli-solo');soloButton.setAttribute('aria-pressed','false');heading.append(enabledLabel,soloButton);card.append(heading);
    const summary=el('p','hli-light-summary');card.append(summary);
    const body=el('details','hli-light-details');const toggle=el('summary','','调整参数');body.append(toggle);
    const read=state=>state.settings.lights.find(item=>item.id===light.id);
    const patch=value=>apply({lights:[{id:light.id,...value}]});
    numberField(body,'强度',state=>read(state).intensity,value=>patch({intensity:value}),{min:0,max:20,range:true});
    const colors=el('div','hli-colors');colorField(colors,light.kind==='hemisphere'?'天空颜色':'灯光颜色',state=>read(state).color,value=>patch({color:value}));
    if(light.kind==='hemisphere')colorField(colors,'地面颜色',state=>read(state).groundColor,value=>patch({groundColor:value}));body.append(colors);
    if(light.kind!=='hemisphere')vectorFields(body,'位置',state=>read(state).position,value=>patch({position:value}));
    if(light.kind==='reflection')vectorFields(body,'灯箱尺寸',state=>read(state).size,value=>patch({size:value}),['宽','高'],{min:.02,max:20});
    const advanced=el('details','hli-advanced');advanced.append(el('summary','',light.kind==='hemisphere'?'方向':'目标点'));
    vectorFields(advanced,light.kind==='hemisphere'?'半球朝向':'朝向坐标',state=>light.kind==='hemisphere'?read(state).position:read(state).target,value=>patch(light.kind==='hemisphere'?{position:value}:{target:value}));body.append(advanced);
    card.append(body);lightsRoot.append(card);cards.set(light.id,{summary,soloButton,card});
  }
  function sync(state=current()){
    if(!panel)return;
    for(const {input,read} of controls){const value=read(state);if(input.type==='checkbox'){input.checked=!!value;continue;}if(document.activeElement===input)continue;if(value!==undefined)input.value=typeof value==='number'?String(Math.round(value*100000)/100000):value;}
    for(const light of state.settings.lights){const card=cards.get(light.id);if(!card)continue;const p=light.position.map(value=>Number(value.toFixed(2))).join(', ');card.summary.textContent=`${t(light.enabled?'开启':'关闭')} · ${t('强度')} ${Number(light.intensity.toFixed(3))} · ${t(light.kind==='hemisphere'?'方向':'位置')} (${p})`;
      const selected=soloId===light.id;card.soloButton.setAttribute('aria-pressed',String(selected));card.soloButton.textContent=t(selected?'退出单独看':'单独看');card.card.classList.toggle('hli-muted',!light.enabled);}
    const errors=[localError,state.error,state.storageError].filter(Boolean);warning.textContent=errors.map(t).join(' · ');warning.hidden=errors.length===0;
    status.textContent=t(state.error?'反射环境更新失败，画面仍使用上一版本':state.pending?'正在更新反射…':state.persisted?'调整已保存到本机': '调整仅在当前会话生效');
  }
  function exportJSON(){
    try{const settings=current().settings;if(soloEnabled)for(const light of settings.lights)light.enabled=soloEnabled.find(([id])=>id===light.id)?.[1]??light.enabled;
      const blob=new Blob([JSON.stringify(settings,null,2)+'\n'],{type:'application/json'}),url=URL.createObjectURL(blob),link=el('a');link.href=url;link.download='motion-studio-lighting.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }catch(error){localError=t('导出失败：')+t(error.message);sync();}
  }
  async function importJSON(){
    const sourceInput=fileInput,sourcePanel=panel,file=sourceInput.files?.[0];if(!file)return;
    try{if(file.size>128*1024)throw new Error('配置文件不能超过 128 KB');const parsed=JSON.parse(await file.text());if(disposed||panel!==sourcePanel)return;if(!parsed||typeof parsed!=='object'||!Array.isArray(parsed.lights)||parsed.version!==1)throw new Error('请选择 version 1 的灯光配置 JSON');restoreSolo();apply(parsed);rig.flush?.();}
    catch(error){if(!disposed&&panel===sourcePanel){localError=t('导入失败：')+t(error.message);sync();}}finally{sourceInput.value='';}
  }
  function mount(){
    panel=el('aside','hidden-lighting-inspector');panel.setAttribute('role','dialog');bind(panel,'隐藏灯光调试面板','aria-label');panel.tabIndex=-1;
    const header=el('header','hli-header');const title=el('div');title.append(el('small','','STUDIO · LIGHTING'),el('h2','','灯位调整'));const closeButton=button('×',close,'hli-close');bind(closeButton,'关闭灯光面板','aria-label');header.append(title,closeButton);panel.append(header);
    const content=el('div','hli-content');content.append(el('p','hli-note','X 向右 · Y 向上 · Z 朝屏幕正面。可在面板外拖动模型检查反光。灯箱只参与反射，不出现在纯色背景上。'));
    const global=el('section','hli-global');global.append(el('h3','','整体环境'));
    numberField(global,'环境反射总强度',state=>state.settings.environmentIntensity,value=>apply({environmentIntensity:value}),{min:0,max:4,range:true});
    numberField(global,'反射房间底光',state=>state.settings.ambient.intensity,value=>apply({ambient:{intensity:value}}),{min:0,max:8,range:true});
    colorField(global,'反射房间底色',state=>state.settings.ambient.color,value=>apply({ambient:{color:value}}));
    const all=el('div','hli-all-actions');all.append(button('全部开启',()=>{restoreSolo();apply({lights:current().settings.lights.map(light=>({id:light.id,enabled:true}))});}),button('全部关闭',()=>{restoreSolo();apply({lights:current().settings.lights.map(light=>({id:light.id,enabled:false}))});}));global.append(all,el('p','hli-note','“单独看”只隔离以下八个灯位，房间底光仍独立生效。关闭面板会恢复单独查看前的开关状态。'));content.append(global);
    lightsRoot=el('div','hli-lights');content.append(lightsRoot);let group=null;
    for(const light of current().settings.lights){const next=light.kind==='reflection'?'玻璃反射 · 4 个灯箱':'机身照明 · 4 个灯位';if(group!==next){group=next;lightsRoot.append(el('h3','hli-group-title',next),el('p','hli-note',light.kind==='reflection'?'位置与尺寸使用独立的反射环境坐标，原点在环境中心。强度为灯箱辐射值。':'位置与目标以手机中心为原点，按模型包围盒对角线归一化；半球柔光使用方向向量。强度与灯箱辐射值单位不同。'));}makeLight(light);}
    panel.append(content);const footer=el('footer','hli-footer');status=el('p','hli-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');warning=el('p','hli-warning');warning.setAttribute('role','alert');warning.hidden=true;
    const actions=el('div','hli-actions');fileInput=el('input');fileInput.type='file';fileInput.accept='.json,application/json';fileInput.hidden=true;fileInput.addEventListener('change',importJSON);
    actions.append(button('导出配置',exportJSON),button('导入配置',()=>fileInput.click()),button('恢复默认',()=>{try{restoreSolo();localError='';rig.reset();sync();}catch(error){localError=error.message;sync();}}));footer.append(warning,status,actions,fileInput,el('p','hli-shortcut','⌘ / Ctrl + Shift + L 开关 · Esc 关闭'));panel.append(footer);
    // Keep keyboard navigation inside the inspector while allowing pointer use
    // of the scene. This is a non-modal dialog: no backdrop blocks the model.
    panel.addEventListener('keydown',event=>{if(event.key!=='Tab')return;const focusable=[...panel.querySelectorAll('button,input,summary,[tabindex="0"]')].filter(node=>!node.disabled&&!node.hidden&&node.getClientRects().length);if(!focusable.length)return;const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}});
    host.append(panel);language.watch(sync);unsubscribe=rig.subscribe?.(sync);sync();closeButton.focus({preventScroll:true});
  }
  function open(){if(disposed||panel)return;previousFocus=document.activeElement;try{mount();}catch(error){panel?.remove();panel=null;controls.length=0;cards.clear();throw error;}}
  function close(){if(!panel)return;try{restoreSolo();rig.flush?.();}catch(error){console.error('Unable to restore lighting solo state',error);}unsubscribe?.();unsubscribe=null;language.dispose();panel.remove();panel=null;controls.length=0;cards.clear();fileInput=null;const prior=previousFocus;previousFocus=null;if(prior?.isConnected)prior.focus?.({preventScroll:true});}
  function keydown(event){if(event.repeat)return;if((event.metaKey||event.ctrlKey)&&event.shiftKey&&event.code==='KeyL'&&!event.altKey){event.preventDefault();if(panel)close();else open();}else if(event.key==='Escape'&&panel){event.preventDefault();close();}}
  document.addEventListener('keydown',keydown);
  if(new URLSearchParams(globalThis.location?.search||'').get('lighting')==='1')queueMicrotask(()=>{if(!disposed)open();});
  return {open,close,dispose(){if(disposed)return;close();document.removeEventListener('keydown',keydown);disposed=true;}};
}
