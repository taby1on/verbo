// One editable inventory for the model's direct lighting and glass reflections.
const defaults={
  version:1,environmentIntensity:1.05,
  ambient:{color:'#171717',intensity:1},
  lights:[
    {id:'ambient',name:'环境柔光',kind:'hemisphere',enabled:true,color:'#ffffff',groundColor:'#9198a1',intensity:.65,position:[0,1,0],target:[0,0,0]},
    {id:'keyLight',name:'机身主光',kind:'directional',enabled:true,color:'#ffffff',intensity:2.6,position:[-1.7,2.1,2.6],target:[0,0,0]},
    {id:'fillLight',name:'机身补光',kind:'directional',enabled:true,color:'#ffffff',intensity:1,position:[2,.45,1.8],target:[0,0,0]},
    {id:'rimLight',name:'机身轮廓光',kind:'directional',enabled:true,color:'#ffffff',intensity:3,position:[1.5,1.4,-2.2],target:[0,0,0]},
    {id:'key',name:'玻璃长条主反光',kind:'reflection',enabled:true,color:'#ffffff',intensity:5.5,position:[-1.6,1,5.5],target:[0,0,0],size:[.72,7.4]},
    {id:'edge',name:'玻璃细条边缘反光',kind:'reflection',enabled:true,color:'#ffffff',intensity:4.2,position:[2,-.4,5],target:[0,0,0],size:[.24,5.2]},
    {id:'top',name:'玻璃顶部柔光箱',kind:'reflection',enabled:true,color:'#ffffff',intensity:2.3,position:[0,4.5,4],target:[0,0,0],size:[5.2,.95]},
    {id:'rear',name:'玻璃后侧反光条',kind:'reflection',enabled:true,color:'#ffffff',intensity:3.1,position:[-2.4,1.1,-5.2],target:[0,0,0],size:[.45,7]},
  ],
};
function freeze(value){if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;}
export const DEFAULT_LIGHTING=freeze(defaults);
export const copyLighting=value=>JSON.parse(JSON.stringify(value));
function number(value,fallback,min,max){if(value==null||value===''||typeof value==='boolean')return fallback;const n=Number(value);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback;}
function color(value,fallback){return typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value)?value.toLowerCase():fallback;}
function vector(value,fallback,min,max){return fallback.map((n,i)=>number(Array.isArray(value)?value[i]:undefined,n,min,max));}

/** Merge known fields only. Imports are settings data, never scene objects. */
export function normalizeLighting(patch={},base=DEFAULT_LIGHTING){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw new TypeError('灯光配置需要 JSON 对象');
  if(patch.version!==undefined&&patch.version!==1)throw new RangeError('不支持这个灯光配置版本');
  const reference=base||DEFAULT_LIGHTING;
  const incoming=Array.isArray(patch.lights)?patch.lights:[];
  const lights=DEFAULT_LIGHTING.lights.map(definition=>{
    const prior=reference.lights?.find(item=>item.id===definition.id)||definition;
    const value=incoming.find(item=>item?.id===definition.id)||{};
    const light={id:definition.id,name:definition.name,kind:definition.kind,
      enabled:typeof value.enabled==='boolean'?value.enabled:prior.enabled,
      color:color(value.color,prior.color),intensity:number(value.intensity,prior.intensity,0,20),
      position:vector(value.position,prior.position,-20,20),target:vector(value.target,prior.target,-20,20)};
    if(definition.kind==='hemisphere')light.groundColor=color(value.groundColor,prior.groundColor);
    if(definition.kind==='reflection')light.size=vector(value.size,prior.size,.02,20);
    return light;
  });
  return {version:1,environmentIntensity:number(patch.environmentIntensity,reference.environmentIntensity,0,4),
    ambient:{color:color(patch.ambient?.color,reference.ambient.color),intensity:number(patch.ambient?.intensity,reference.ambient.intensity,0,8)},lights};
}

export const LIGHTING_STORAGE_KEY='motion-studio-lighting-v1';

/** Shared controller; no DOM or editing controls enter the normal interface. */
export function createLightingController({studio,glass,storage}={}){
  let store=storage,storageError=null,persisted=true,disposed=false;
  if(store===undefined){try{store=globalThis.localStorage;}catch(error){storageError=error.message;persisted=false;}}
  if(!store){persisted=false;storageError=storageError||'此环境无法保存，当前调整仍然生效';}
  let settings=copyLighting(DEFAULT_LIGHTING);
  try{const saved=store?.getItem(LIGHTING_STORAGE_KEY);if(saved)settings=normalizeLighting(JSON.parse(saved));}
  catch(error){storageError='无法读取保存的灯光配置：'+error.message;persisted=false;}
  const listeners=new Set();
  function snapshot(){const reflection=glass?.lightingSnapshot?.()||{};return {available:!disposed,settings:copyLighting(settings),pending:!!reflection.pending,error:reflection.error||null,storageError,persisted,mode:reflection.mode||'existing-environment'};}
  function emit(){if(!disposed)for(const listener of listeners){try{listener(snapshot());}catch(error){console.error('Lighting observer failed',error);}}}
  function apply(){studio?.configureLighting(settings);glass?.configureLighting(settings);}
  function save(){try{if(!store){persisted=false;storageError='此环境无法保存，当前调整仍然生效';return;}store.setItem(LIGHTING_STORAGE_KEY,JSON.stringify(settings));persisted=true;storageError=null;}catch(error){persisted=false;storageError='保存失败，当前调整仍然生效：'+error.message;}}
  function configure(patch){if(disposed)return snapshot();settings=normalizeLighting(patch,settings);apply();save();emit();return snapshot();}
  function reset(){if(disposed)return snapshot();settings=copyLighting(DEFAULT_LIGHTING);apply();save();emit();return snapshot();}
  const unsubscribe=glass?.subscribeLighting?.(emit);
  apply();
  return {snapshot,configure,reset,subscribe(listener){listeners.add(listener);return ()=>listeners.delete(listener);},
    flush(){glass?.flushLighting?.();return snapshot();},
    dispose(){if(disposed)return;unsubscribe?.();listeners.clear();disposed=true;},
  };
}
