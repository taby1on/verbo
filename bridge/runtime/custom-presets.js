import * as THREE from 'three';

export const CUSTOM_PRESET_SCHEMA_VERSION = 1;
export const CUSTOM_PRESET_STORAGE_KEY = 'motion-editor.custom-shots.v1';
export const CUSTOM_PRESET_BUNDLE_TYPE = 'motion-editor-custom-shots';
export const MAX_PRESET_BUNDLE_BYTES = 64 * 1024 * 1024;
export const CUSTOM_LOOK_DEFAULTS = Object.freeze({exposure:1.15,contrast:1,saturation:1,warmth:0});

const DATABASE_NAME = 'motion-editor-custom-shots';
const STORE_NAME = 'presets';
const BACKGROUNDS = new Set(['black','white','gray','green']);
const ID_PATTERN = /^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_THUMBNAIL_BYTES = 250 * 1024;
const clone = value => JSON.parse(JSON.stringify(value));
const own = (object,key) => Object.prototype.hasOwnProperty.call(object,key);

function fail(message) {throw new TypeError(message);}
function object(value,label) {
  if(!value||typeof value!=='object'||Array.isArray(value))fail(`${label}格式不正确`);
  return value;
}
function number(value,min,max,label) {
  if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)fail(`${label}必须介于 ${min} 和 ${max} 之间`);
  return value;
}
function vector(value,label,max=1000) {
  if(!Array.isArray(value)||value.length!==3)fail(`${label}需要三个坐标`);
  return value.map(n=>number(n,-max,max,label));
}
function date(value,fallback,label) {
  if(value===undefined||value===null)return fallback;
  if(typeof value!=='string'||value.length>40||!Number.isFinite(Date.parse(value)))fail(`${label}不正确`);
  return new Date(value).toISOString();
}
function makeId() {
  if(typeof globalThis.crypto?.randomUUID==='function')return 'custom-'+globalThis.crypto.randomUUID();
  const values=new Uint8Array(16);
  if(typeof globalThis.crypto?.getRandomValues==='function')globalThis.crypto.getRandomValues(values);
  else for(let i=0;i<16;i++)values[i]=Math.floor(Math.random()*256);
  values[6]=(values[6]&15)|64;values[8]=(values[8]&63)|128;
  const hex=[...values].map(n=>n.toString(16).padStart(2,'0')).join('');
  return `custom-${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
function thumbnail(value) {
  if(value===undefined||value===null||value==='')return null;
  if(typeof value!=='string')fail('缩略图格式不正确');
  const match=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match||match[2].length%4!==0)fail('缩略图必须是 PNG 或 JPEG 图片');
  const data=match[2],padding=data.endsWith('==')?2:data.endsWith('=')?1:0;
  if(data.length/4*3-padding>MAX_THUMBNAIL_BYTES)fail('缩略图超过 250 KB，请重新生成较小的预览');
  // Only raster data URLs are stored. SVG/HTML and external resource URLs are
  // excluded from portable presets, including when the data came from JSON.
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes=[];
  for(let offset=0;offset<Math.min(16,data.length);offset+=4){
    const a=alphabet.indexOf(data[offset]),b=alphabet.indexOf(data[offset+1]);
    const c=alphabet.indexOf(data[offset+2]),d=alphabet.indexOf(data[offset+3]);
    bytes.push((a<<2)|(b>>4));if(c>=0)bytes.push(((b&15)<<4)|(c>>2));if(d>=0)bytes.push(((c&3)<<6)|d);
  }
  const valid=match[1]==='png'
    ? [137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)
    : bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
  if(!valid)fail('缩略图图片内容不正确');
  return value;
}

export function validateCustomCamera(input) {
  const value=object(input,'相机预设');
  const position=vector(value.position,'相机位置'),target=vector(value.target,'相机目标');
  const up=vector(value.up,'画面朝向',2);
  const distance=Math.hypot(...position.map((n,i)=>n-target[i]));
  const upLength=Math.hypot(...up);
  if(distance<1e-6||distance>2000)fail('相机位置与目标距离不正确');
  if(upLength<1e-6)fail('画面朝向不能为空');
  const direction=position.map((n,i)=>(n-target[i])/distance);
  const upNormalized=up.map(n=>n/upLength);
  if(Math.abs(direction.reduce((sum,n,i)=>sum+n*upNormalized[i],0))>.999999)fail('画面朝向不能平行于相机视线');
  return {
    position,target,up:upNormalized,
    fov:number(value.fov,5,120,'镜头视角'),
    zoom:number(value.zoom??1,.05,20,'镜头缩放'),
    aspect:number(value.aspect??1,.05,50,'画面比例'),
  };
}

/** Return a fresh, whitelisted JSON record; never retain caller-owned arrays. */
export function validateCustomPreset(input,{generateId=false,now=new Date().toISOString()}={}) {
  const value=object(input,'自定义分镜');
  if(value.schemaVersion!==undefined&&value.schemaVersion!==1)fail('暂不支持这个预设版本');
  const id=value.id??(generateId?makeId():null);
  if(typeof id!=='string'||!ID_PATTERN.test(id))fail('自定义分镜编号不正确');
  if(typeof value.name!=='string')fail('请为分镜命名');
  const name=value.name.trim();
  if(!name||Array.from(name).length>80||/[\u0000-\u001f\u007f]/.test(name))fail('分镜名称需要 1–80 个字符');
  const look=value.look===undefined?{}:object(value.look,'画面效果');
  const background=value.background??'gray';
  if(!BACKGROUNDS.has(background))fail('摄影棚背景不正确');
  const backgroundColor=value.backgroundColor??null;
  if(backgroundColor!==null&&(typeof backgroundColor!=='string'||!/^#[0-9a-f]{6}$/i.test(backgroundColor)))fail('自定义背景颜色不正确');
  const modelId=value.modelId??null;
  if(modelId!==null&&(typeof modelId!=='string'||modelId.length>80||!/^[a-z0-9._-]+$/i.test(modelId)))fail('机型编号不正确');
  const foldProgress=value.foldProgress??null;
  if(foldProgress!==null)number(foldProgress,0,1,'折叠角度');
  const createdAt=date(value.createdAt,now,'创建时间');
  const updatedAt=date(value.updatedAt,createdAt,'修改时间');
  return {
    schemaVersion:1,id:id.toLowerCase(),name,camera:validateCustomCamera(value.camera),
    look:{
      exposure:number(look.exposure??CUSTOM_LOOK_DEFAULTS.exposure,.4,2.5,'曝光'),
      contrast:number(look.contrast??1,.5,1.5,'对比度'),
      saturation:number(look.saturation??1,0,1.6,'饱和度'),
      warmth:number(look.warmth??0,-1,1,'色温'),
    },
    background,backgroundColor:backgroundColor?.toLowerCase()??null,foldProgress,modelId,thumbnail:thumbnail(value.thumbnail),createdAt,updatedAt,
  };
}

function frame({bounds,front,up,right}) {
  if(!bounds?.isBox3||bounds.isEmpty())fail('模型尚未就绪，暂时无法保存分镜');
  const centre=bounds.getCenter(new THREE.Vector3()),scale=bounds.getSize(new THREE.Vector3()).length();
  if(![...centre.toArray(),scale].every(Number.isFinite)||scale<=1e-10)fail('模型尺寸不正确');
  const axis=(value,fallback)=>{
    const result=value?.isVector3?value.clone():Array.isArray(value)?new THREE.Vector3(...value):fallback.clone();
    if(!result.toArray().every(Number.isFinite)||result.lengthSq()<1e-12)fail('模型坐标方向不正确');
    return result.normalize();
  };
  const forward=axis(front,new THREE.Vector3(0,0,1));
  const vertical=axis(up,new THREE.Vector3(0,1,0));
  vertical.addScaledVector(forward,-vertical.dot(forward));
  if(vertical.lengthSq()<1e-12)fail('模型上下方向与屏幕方向不能平行');
  vertical.normalize();
  const horizontal=new THREE.Vector3().crossVectors(vertical,forward).normalize();
  if(right){const expected=axis(right,horizontal);if(horizontal.dot(expected)<0){horizontal.negate();vertical.negate();}}
  return {centre,scale,axes:[horizontal,vertical,forward]};
}

/** Store camera coordinates in the model's orthonormal frame and diagonal units. */
export function captureCustomCamera({camera,controls,bounds,front,up,right}) {
  if(!camera?.isPerspectiveCamera||!controls?.target?.isVector3)fail('相机尚未就绪');
  const reference=frame({bounds,front,up,right});
  const local=point=>reference.axes.map(axis=>point.clone().sub(reference.centre).dot(axis)/reference.scale);
  return validateCustomCamera({
    position:local(camera.position),target:local(controls.target),
    up:reference.axes.map(axis=>camera.up.dot(axis)),
    fov:camera.fov,zoom:camera.zoom,aspect:camera.aspect,
  });
}

/** The caller configures its current safe viewport before restoring a shot. */
export function applyCustomCamera({camera,controls,bounds,front,up,right},storedCamera) {
  if(!camera?.isPerspectiveCamera||!controls?.target?.isVector3)fail('相机尚未就绪');
  const stored=validateCustomCamera(storedCamera),reference=frame({bounds,front,up,right});
  const world=coordinates=>reference.axes.reduce((point,axis,i)=>point.addScaledVector(axis,coordinates[i]*reference.scale),reference.centre.clone());
  const worldUp=reference.axes.reduce((point,axis,i)=>point.addScaledVector(axis,stored.up[i]),new THREE.Vector3()).normalize();
  const damping=controls.enableDamping;
  controls.enableDamping=false;controls.update?.();
  camera.position.copy(world(stored.position));camera.up.copy(worldUp);
  controls.target.copy(world(stored.target));
  camera.fov=stored.fov;camera.zoom=stored.zoom;
  const distance=camera.position.distanceTo(controls.target);
  controls.minDistance=Math.min(reference.scale*.02,distance*.5);
  controls.maxDistance=Math.max(reference.scale*20,distance*2);
  camera.near=Math.max(reference.scale*.0005,distance-reference.scale*1.5);
  camera.far=Math.max(distance+reference.scale*3,reference.scale*4);
  camera.lookAt(controls.target);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
  controls.update?.();controls.enableDamping=damping;
  return {position:camera.position.toArray(),target:controls.target.toArray(),up:camera.up.toArray(),fov:camera.fov,zoom:camera.zoom,referenceScale:reference.scale};
}

function bytes(text) {return new TextEncoder().encode(text).byteLength;}
function bundleSize(text) {
  if(typeof text!=='string')fail('预设备份需要 JSON 文本');
  if(bytes(text)>MAX_PRESET_BUNDLE_BYTES)fail('预设备份超过 64 MB，请分批导入或导出');
}
export function parsePresetBundle(text) {
  bundleSize(text);
  let bundle;
  try{bundle=JSON.parse(text);}catch{fail('无法读取预设备份，请选择有效的 JSON 文件');}
  if(!bundle||bundle.type!==CUSTOM_PRESET_BUNDLE_TYPE||bundle.schemaVersion!==1||!Array.isArray(bundle.presets))fail('这不是受支持的自定义分镜备份');
  const result=bundle.presets.map(record=>validateCustomPreset(record));
  if(new Set(result.map(preset=>preset.id)).size!==result.length)fail('预设备份包含重复编号，请先移除重复项');
  return result;
}
export function stringifyPresetBundle(presets) {
  if(!Array.isArray(presets))fail('需要选择要导出的预设');
  const rows=presets.map(preset=>validateCustomPreset(preset));
  if(new Set(rows.map(preset=>preset.id)).size!==rows.length)fail('预设包含重复编号');
  const text=JSON.stringify({type:CUSTOM_PRESET_BUNDLE_TYPE,schemaVersion:1,exportedAt:new Date().toISOString(),presets:rows},null,2);
  bundleSize(text);return text;
}

function globalValue(key) {try{return globalThis[key];}catch{return undefined;}}
function storageError(error,action) {
  if(error?.name==='QuotaExceededError')return new Error('浏览器存储空间不足，预设未保存。请先导出备份，再删除不需要的预设。');
  return new Error(`${action}失败，浏览器本地存储暂不可用。${error?.name==='SecurityError'?'请检查此页面的存储权限。':'请稍后重试，或先导出备份。'}`,{cause:error});
}
function openDatabase(provider) {
  return new Promise((resolve,reject)=>{
    let settled=false,request;
    const end=(error,result)=>{if(settled){result?.close();return;}settled=true;clearTimeout(timer);if(error)reject(error);else resolve(result);};
    const timer=setTimeout(()=>end(new Error('预设存储打开超时')),6000);
    try{request=provider.open(DATABASE_NAME,1);}catch(error){end(error);return;}
    request.onupgradeneeded=()=>{
      const db=request.result;
      const store=db.objectStoreNames.contains(STORE_NAME)?request.transaction.objectStore(STORE_NAME):db.createObjectStore(STORE_NAME,{keyPath:'id'});
      if(!store.indexNames.contains('updatedAt'))store.createIndex('updatedAt','updatedAt',{unique:false});
    };
    request.onerror=()=>end(request.error||new Error('无法打开预设存储'));
    request.onblocked=()=>end(new Error('另一个页面暂时阻止了预设存储升级'));
    request.onsuccess=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains(STORE_NAME)){db.close();end(new Error('预设存储结构不正确'));return;}
      end(null,db);
    };
  });
}
function requestResult(request) {
  return new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error||new Error('预设存储操作失败'));});
}
function transactionDone(transaction) {
  return new Promise((resolve,reject)=>{transaction.oncomplete=()=>resolve();transaction.onabort=()=>reject(transaction.error||new Error('预设存储写入已取消'));transaction.onerror=()=>{};});
}
function ordered(rows,{search='',offset=0,limit=Infinity}={}) {
  if(typeof search!=='string')fail('分镜搜索文字不正确');
  if(!Number.isInteger(offset)||offset<0)fail('分镜分页位置不正确');
  if(limit!==Infinity&&(!Number.isInteger(limit)||limit<0))fail('分镜分页数量不正确');
  const query=search.trim().toLocaleLowerCase();
  return rows.filter(row=>!query||row.name.toLocaleLowerCase().includes(query))
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)||a.id.localeCompare(b.id))
    .slice(offset,limit===Infinity?undefined:offset+limit).map(clone);
}

/**
 * No preset-count cap: IndexedDB stores each record independently. A fallback is
 * chosen only while opening storage; an established database's write failures
 * never silently switch the user into a different, inconsistent library.
 */
export async function createCustomPresetStore(options={}) {
  const provider=own(options,'indexedDB')?options.indexedDB:globalValue('indexedDB');
  const fallback=own(options,'fallbackStorage')?options.fallbackStorage:globalValue('localStorage');
  let db=null,closed=false,warning=null;
  if(provider?.open){try{db=await openDatabase(provider);}catch(error){warning=`IndexedDB 无法打开，已使用备用本地存储。${error?.message||''}`;}}
  else warning='当前浏览器不提供 IndexedDB，已使用备用本地存储。';
  if(!db&&(!fallback||typeof fallback.getItem!=='function'||typeof fallback.setItem!=='function'))throw storageError(null,'打开分镜库');
  const ensure=()=>{if(closed)throw new Error('分镜存储已关闭，请重新载入页面。');};
  if(db)db.onversionchange=()=>{closed=true;db.close();};

  function readFallback() {
    try{
      const text=fallback.getItem(CUSTOM_PRESET_STORAGE_KEY);
      if(text===null)return [];
      return parsePresetBundle(text);
    }catch(error){throw storageError(error,'读取分镜库');}
  }
  async function list(query={}) {
    ensure();
    if(!db)return ordered(readFallback(),query);
    let complete;
    try{
      const tx=db.transaction(STORE_NAME,'readonly');complete=transactionDone(tx);
      const rows=await requestResult(tx.objectStore(STORE_NAME).getAll());await complete;
      return ordered(rows.map(row=>validateCustomPreset(row)),query);
    }catch(error){await complete?.catch(()=>{});throw storageError(error,'读取分镜库');}
  }
  async function save(input) {
    ensure();
    const now=new Date().toISOString();
    const record=validateCustomPreset(input,{generateId:true,now});
    if(!db){
      const rows=readFallback(),index=rows.findIndex(row=>row.id===record.id),previous=index<0?null:rows[index];
      record.createdAt=previous?.createdAt||record.createdAt;record.updatedAt=now;
      if(index<0)rows.push(record);else rows[index]=record;
      try{fallback.setItem(CUSTOM_PRESET_STORAGE_KEY,stringifyPresetBundle(rows));}catch(error){throw storageError(error,'保存分镜');}
      return clone(record);
    }
    let tx,complete;
    try{
      tx=db.transaction(STORE_NAME,'readwrite');complete=transactionDone(tx);const store=tx.objectStore(STORE_NAME);
      const previous=await requestResult(store.get(record.id));
      record.createdAt=previous?.createdAt||record.createdAt;record.updatedAt=now;
      await requestResult(store.put(record));await complete;return clone(record);
    }catch(error){try{tx?.abort();}catch{}await complete?.catch(()=>{});throw storageError(error,'保存分镜');}
  }
  async function remove(id) {
    ensure();
    if(typeof id!=='string'||!ID_PATTERN.test(id))fail('自定义分镜编号不正确');
    const key=id.toLowerCase();
    if(!db){
      const rows=readFallback(),next=rows.filter(row=>row.id!==key);
      if(next.length===rows.length)return false;
      try{fallback.setItem(CUSTOM_PRESET_STORAGE_KEY,stringifyPresetBundle(next));}catch(error){throw storageError(error,'删除分镜');}
      return true;
    }
    let tx,complete;
    try{
      tx=db.transaction(STORE_NAME,'readwrite');complete=transactionDone(tx);const store=tx.objectStore(STORE_NAME);
      const previous=await requestResult(store.get(key));
      if(previous)await requestResult(store.delete(key));
      await complete;return !!previous;
    }catch(error){try{tx?.abort();}catch{}await complete?.catch(()=>{});throw storageError(error,'删除分镜');}
  }
  return {mode:db?'indexeddb':'localStorage',warning,list,save,remove,
    close(){if(closed)return;closed=true;db?.close();},
  };
}
