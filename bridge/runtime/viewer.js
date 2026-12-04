import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {createDuoFoldController} from './duo-fold.js?v=ef5a7ad43644';
import {loadLegacyDuo} from './legacy-duo.js?v=29a463d905ce';
import {createDuoOpeningController} from './duo-opening.js?v=c4866adacb4d';
import {SHOT_PRESETS,getShotPreset,applyShotPreset,createShotThumbnail,configureCameraViewport} from './shot-presets.js?v=c192c30fc985';
import {STUDIO_BACKGROUNDS,createStudioBackground} from './studio-background.js?v=a9fc416a07ff';
import {createCustomShotUI} from './custom-shot-ui.js?v=cec324e46a04';
import {captureCustomCamera,applyCustomCamera} from './custom-presets.js?v=24a53521379e';
import {createLookController} from './look-controls.js?v=342a676a6df4';
import {createShotTransition} from './shot-transition.js?v=motion-r1';
import {createTransitionUI} from './transition-ui.js?v=motion-r1';
import {createGlassFinish} from './glass-finish.js?v=motion-r1';
import {createLightingController} from './lighting-settings.js';
import {createHiddenLightingUI} from './hidden-lighting-ui.js';

const $ = id => document.getElementById(id);
const viewport = $('viewport');
const originalButton = $('screen-original');
const gridButton = $('screen-grid');
const fileInput = $('screen-file');
const videoToggle = $('video-toggle');
const status = $('model-status');
let shotButtons = [];
const modelSelect=$('model-select'),screenTargetSelect=$('screen-target');
const originalSlots = [];
const meshInventory = [];
let renderer, controls, camera, scene, model, modelBounds, modelFitBounds, fullSize, currentGLTF, modelExtras, foldController, openingShot, studio, look, shotLibrary, shotTransition, transitionUI, glass, lighting, lightingUI;
let catalog=[],requestedEntry=null,currentAssetId=null,modelLoadVersion=0,modelLoadController=null,screenTarget='all';
const fallbackEntry={id:'iphone17pro',name:'iPhone 17 Pro',model:'./assets/iphone17pro/phone.glb',metadata:'./assets/iphone17pro/phone-asset.json'};
let front = new THREE.Vector3(0, 0, 1), up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3(1, 0, 0);
let activeShot = 'full';
let compactStoryboard=window.innerWidth<=760;
let currentTexture = null, currentVideo = null, currentObjectURL = null, replacementMaterials = [];
let screenMode = 'original';
let screenLoadVersion = 0;
const diagnostics = {phase:'initializing',glbLoaded:false,metadataLoaded:false,renderedFrames:0,lastRenderedAt:null,errors:[],meshCount:0,materialCount:0,triangles:0,modelLoadCount:0,modelLoadAttempts:0,inFlightLoads:0,pendingParses:0,abortedLoads:0,disposedModels:0,disposedGeometries:0,disposedMaterials:0,disposedTextures:0,closedImages:0};

function freezeSnapshot(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeSnapshot(child);
    Object.freeze(value);
  }
  return value;
}

function textureSnapshot(texture) {
  if (!texture) return null;
  const image = texture.image;
  return {channel:texture.channel,flipY:texture.flipY,colorSpace:texture.colorSpace,offset:texture.offset.toArray(),repeat:texture.repeat.toArray(),rotation:texture.rotation,center:texture.center.toArray(),imageSize:[image?.videoWidth||image?.naturalWidth||image?.width||0,image?.videoHeight||image?.naturalHeight||image?.height||0]};
}

function screenSlotSnapshot(slot) {
  const uv = slot.object.geometry.getAttribute('uv');
  const range = {min:[Infinity,Infinity],max:[-Infinity,-Infinity]};
  if (uv) for (let i=0;i<uv.count;i++) {
    const x=uv.getX(i),y=uv.getY(i);
    range.min[0]=Math.min(range.min[0],x);range.min[1]=Math.min(range.min[1],y);
    range.max[0]=Math.max(range.max[0],x);range.max[1]=Math.max(range.max[1],y);
  }
  const material = slot.isArray?slot.object.material[slot.index]:slot.object.material;
  return {group:slot.group,label:slot.label,isTarget:screenTarget==='all'||slot.group===screenTarget,mesh:slot.object.name,material:slot.material.name,materialIndex:slot.index,source:slot.source,sourceMaterialIndex:slot.sourceMaterialIndex,availableUVChannels:['uv','uv1','uv2','uv3'].filter(name=>!!slot.object.geometry.getAttribute(name)),activeUVAttribute:(material.emissiveMap||material.map)?.channel?`uv${(material.emissiveMap||material.map).channel}`:'uv',hasUV:!!uv,uvCount:uv?.count||0,uvRange:uv?range:null,originalMap:textureSnapshot(slot.material.emissiveMap||slot.material.map),activeMap:textureSnapshot(material.emissiveMap||material.map),replacementStrategy:material.userData?.screenReplacement||null,clearcoat:material.clearcoat??null,clearcoatRoughness:material.clearcoatRoughness??null,usesOriginalMaterial:material===slot.material};
}

function projectedModelBounds() {
  if (!camera || !modelBounds || diagnostics.renderedFrames===0) return null;
  const projected = corners(modelBounds).map(point=>point.project(camera));
  const bounds = {min:[Infinity,Infinity,Infinity],max:[-Infinity,-Infinity,-Infinity]};
  for (const point of projected) for (const [index,key] of ['x','y','z'].entries()) {
    bounds.min[index]=Math.min(bounds.min[index],point[key]);bounds.max[index]=Math.max(bounds.max[index],point[key]);
  }
  const finite = [...bounds.min,...bounds.max].every(Number.isFinite);
  return {...bounds,finite,insideViewport:finite&&bounds.min.every(v=>v>=-1)&&bounds.max.every(v=>v<=1)};
}

// Fresh frozen values only: tests cannot obtain or mutate the live camera, model or renderer.
Object.defineProperty(window,'__assetDebug',{configurable:false,enumerable:false,get(){
  return freezeSnapshot({
    ...diagnostics,errors:diagnostics.errors.map(item=>({...item})),activeShot,screenMode,currentAssetId,assetFormat:requestedEntry?.format||'glb',requestedAssetId:requestedEntry?.id||null,modelLoadRequest:modelLoadVersion,screenTarget,screenGroups:screenGroups(),selectedScreenSlotCount:targetSlots().length,catalog:catalog.map(entry=>({id:entry.id,name:entry.name})),
    modelBox:modelBounds?{min:modelBounds.min.toArray(),max:modelBounds.max.toArray(),size:fullSize.toArray()}:null,
    axes:{front:front.toArray(),up:up.toArray(),right:right.toArray()},
    camera:camera?{position:camera.position.toArray(),target:controls?.target.toArray(),up:camera.up.toArray(),fov:camera.fov,aspect:camera.aspect,near:camera.near,far:camera.far,view:camera.view?{...camera.view}:null}:null,
    meshInventory:meshInventory.map(item=>({...item,materials:item.materials.map(material=>({...material})),uvChannels:[...item.uvChannels]})),
    projectedModelBounds:projectedModelBounds(),fold:foldController?.snapshot()||null,opening:openingShot?.snapshot()||null,transition:shotTransition?.snapshot()||null,glass:glass?.snapshot()||null,lighting:lighting?.snapshot()||null,studio:studio?.snapshot()||null,look:look?.snapshot()||null,customLibrary:shotLibrary?.snapshot()||null,shots:SHOT_PRESETS.map(({id,label,description,order})=>({id,label,description,order})),screenSlotCount:originalSlots.length,screens:originalSlots.map(screenSlotSnapshot),
    viewport:{width:viewport.clientWidth,height:viewport.clientHeight,panelOffset:offsetForPanel(),pixelRatio:renderer?.getPixelRatio()||null},
    renderInfo:renderer?{outputColorSpace:renderer.outputColorSpace,toneMapping:renderer.toneMapping,exposure:renderer.toneMappingExposure,calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,textures:renderer.info.memory.textures,geometries:renderer.info.memory.geometries}:null,
    video:currentVideo?{paused:currentVideo.paused,currentTime:currentVideo.currentTime,readyState:currentVideo.readyState,dimensions:[currentVideo.videoWidth,currentVideo.videoHeight]}:null,
  });
}});

function showError(message, detail = '') {
  diagnostics.phase='error';diagnostics.errors.push({message,detail});
  $('loading').hidden = true;
  $('error-message').textContent = message;
  $('error-detail').textContent = detail;
  $('error').hidden = false;
  status.textContent = '模型未载入';
}

function vector(value, fallback) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite) && new THREE.Vector3(...value).lengthSq() > 1e-10
    ? new THREE.Vector3(...value).normalize() : fallback.clone();
}

function corners(box) {
  const points = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) points.push(new THREE.Vector3(x, y, z));
  return points;
}

function offsetForPanel() {
  // Keep the model in the unobstructed part of the canvas, without changing its pose.
  return window.innerWidth <= 600 ? 168 : window.innerWidth <= 900 ? 225 : 270;
}

function shotViewport() {
  const width=viewport.clientWidth,height=viewport.clientHeight;
  if(document.documentElement.hasAttribute('data-phone-stage'))return {width,height,leftInset:0,rightInset:0,topInset:0,bottomInset:0};
  const inspector=document.querySelector('.panel').getBoundingClientRect();
  const dock=$('storyboard-panel'),dockRect=dock.getBoundingClientRect();
  const dockInset=window.innerWidth>760&&!dock.hidden?width-dockRect.left+20:18;
  const bottomRect=document.querySelector('.bottom').getBoundingClientRect();
  return {width,height,leftInset:Math.min(inspector.right+24,width*.44),rightInset:Math.min(dockInset,width*.35),topInset:window.innerWidth>900?84:68,bottomInset:Math.min(height-bottomRect.top+20,height*.46)};
}

function resize() {
  if (!renderer) return;
  const compact=window.innerWidth<=760;
  if(compact!==compactStoryboard){$('storyboard-panel').hidden=compact;$('shot-panel-toggle').setAttribute('aria-expanded',String(!compact));compactStoryboard=compact;}
  const width = Math.max(1, viewport.clientWidth), height = Math.max(1, viewport.clientHeight);
  // Oversample small non-Retina previews too. Bound the preview framebuffer
  // independently from export resolution and from the CSS layout.
  const desiredRatio = Math.max(1.5, Math.min(window.devicePixelRatio || 1, 2));
  const previewRatio = Math.max(1, Math.min(desiredRatio, Math.sqrt(3686400 / (width * height))));
  renderer.setDrawingBufferSize(width, height, previewRatio);
  configureCameraViewport(camera,shotViewport());
  if (modelBounds && shotTransition?.snapshot().active) {
    shotTransition.refit();
  } else if (modelBounds && openingShot?.snapshot().active) {
    prepareOpeningCamera();openingShot.refit();
  } else if (modelBounds && activeShot) setShot(activeShot);
}

function regionalBounds(which) {
  const box = (modelFitBounds||modelBounds).clone();
  if (which !== 'top-half' && which !== 'bottom-half') return box;
  const dominant = ['x', 'y', 'z'].reduce((axis, candidate) => Math.abs(up[candidate]) > Math.abs(up[axis]) ? candidate : axis, 'y');
  const middle = (box.min[dominant] + box.max[dominant]) / 2;
  const keepPositive = (which === 'top-half') === (up[dominant] > 0);
  if (keepPositive) box.min[dominant] = middle; else box.max[dominant] = middle;
  return box;
}

function updateCameraFrustum() {
  if (!camera || !modelBounds || !fullSize) return;
  const fitBounds=modelFitBounds||modelBounds;
  const diagonal = fitBounds.getSize(new THREE.Vector3()).length();
  const distance = camera.position.distanceTo(fitBounds.getCenter(new THREE.Vector3()));
  const near = Math.max(diagonal * 0.001, distance - diagonal * 0.75);
  const far = Math.max(diagonal * 2, distance + diagonal * 2);
  if (Math.abs(camera.near-near)>1e-8 || Math.abs(camera.far-far)>1e-8) {
    camera.near=near;camera.far=far;camera.updateProjectionMatrix();
  }
}

function fitCamera(box, direction, margin = 1.22) {
  const diagonal=(modelFitBounds||modelBounds).getSize(new THREE.Vector3()).length();
  const target = box.getCenter(new THREE.Vector3());
  const directionUnit = direction.clone().normalize();
  const horizontal = new THREE.Vector3().crossVectors(up, directionUnit).normalize();
  const vertical = new THREE.Vector3().crossVectors(directionUnit, horizontal).normalize();
  const tanVertical = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const frame=configureCameraViewport(camera,shotViewport());
  const tanHorizontal = tanVertical * frame.width / Math.max(1,frame.height);
  let distance = 0;
  for (const point of corners(box)) {
    const delta = point.sub(target);
    const depth = delta.dot(directionUnit);
    distance = Math.max(distance, Math.abs(delta.dot(horizontal)) / tanHorizontal + depth, Math.abs(delta.dot(vertical)) / tanVertical + depth);
  }
  distance = Math.max(distance * margin, diagonal * 0.08);
  const damping = controls.enableDamping;
  controls.enableDamping = false;controls.update(); // Clear orbit inertia before applying a deterministic shot.
  camera.up.copy(up);
  camera.position.copy(target).addScaledVector(directionUnit, distance);
  controls.target.copy(target);
  controls.minDistance = Math.max(diagonal * 0.035, 0.0001);
  controls.maxDistance = diagonal * 15;
  camera.updateProjectionMatrix();
  controls.update();controls.enableDamping = damping;updateCameraFrustum();
}

function setShot(name) {
  if (!modelBounds) return;
  shotTransition?.stop();
  const custom=shotLibrary?.find(name);
  if(custom){applyCustomScene(custom);return;}
  openingShot?.stop();camera.fov=34;camera.zoom=1;
  camera.updateProjectionMatrix();
  const preset=getShotPreset(name);
  if(!preset)return;
  const result=applyShotPreset({camera,controls,bounds:modelFitBounds||modelBounds,front,up,right,viewport:shotViewport()},preset.id);
  activeShot=result.id;
  shotButtons.forEach(button => {
    const active = button.dataset.shot === activeShot;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  $('shot-label').textContent=`${preset.order?String(preset.order).padStart(2,'0')+' · ':''}${preset.label}`;
  $('shot-description').textContent=preset.description;
  $('view-hint').textContent='拖动旋转 · 滚轮缩放 · 右键平移';
  shotLibrary?.setSelection(activeShot);
}

function customCameraContext() {return {camera,controls,bounds:modelFitBounds||modelBounds,front,up,right};}

function stopForCustom() {
  interruptOpening();interruptTransition();foldController?.pause();
  if(controls){const damping=controls.enableDamping;controls.enableDamping=false;controls.update();controls.enableDamping=damping;}
}

function cameraRoll() {
  const direction=camera.position.clone().sub(controls.target).normalize();
  const reference=up.clone().addScaledVector(direction,-up.dot(direction));
  if(reference.lengthSq()<1e-8)reference.copy(front).addScaledVector(direction,-front.dot(direction));
  reference.normalize();
  const actual=camera.up.clone().addScaledVector(direction,-camera.up.dot(direction)).normalize();
  return THREE.MathUtils.radToDeg(Math.atan2(direction.dot(new THREE.Vector3().crossVectors(reference,actual)),reference.dot(actual)));
}

function captureCustomThumbnail() {
  if(!renderer||renderer.getContext().isContextLost())throw new Error('当前画面暂不可截图，请重新载入模型。');
  // Copy synchronously after rendering; the WebGL buffer may clear next tick.
  renderer.render(scene,camera);
  const source=renderer.domElement,pixelRatio=renderer.getPixelRatio(),v=shotViewport();
  const width=Math.max(1,v.width-v.leftInset-v.rightInset),height=Math.max(1,v.height-v.topInset-v.bottomInset);
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=237;
  const ctx=canvas.getContext('2d');ctx.fillStyle=studio.snapshot().color;ctx.fillRect(0,0,canvas.width,canvas.height);
  const scale=Math.min(canvas.width/width,canvas.height/height),w=width*scale,h=height*scale;
  ctx.drawImage(source,v.leftInset*pixelRatio,v.topInset*pixelRatio,width*pixelRatio,height*pixelRatio,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
  return canvas.toDataURL('image/jpeg',.78);
}

function captureCustomScene({thumbnail=false}={}) {
  if(!model||!diagnostics.glbLoaded)throw new Error('请等待模型载入后再保存。');
  return {camera:captureCustomCamera(customCameraContext()),roll:cameraRoll(),activeShot,look:look.snapshot(),background:studio.snapshot().id,backgroundColor:studio.snapshot().color,foldProgress:foldController?.available?foldController.snapshot().progress:null,modelId:currentAssetId,thumbnail:thumbnail?captureCustomThumbnail():null};
}

function applyCustomScene(preset,{draft=false}={}) {
  if(!model||!diagnostics.glbLoaded)return;
  stopForCustom();
  if(foldController?.available&&Number.isFinite(preset.foldProgress))foldController.seek(preset.foldProgress);
  studio.set(preset.background||'gray');if(preset.backgroundColor)studio.setColor(preset.backgroundColor,preset.background||'gray');look.set(preset.look||{});
  configureCameraViewport(camera,shotViewport());applyCustomCamera(customCameraContext(),preset.camera);
  activeShot=draft?(preset.activeShot||null):preset.id;
  if(!draft)shotLibrary?.setSelection(preset.id);
  $('view-hint').textContent='Custom · 拖动旋转 · 滚轮缩放 · 右键平移';
  updateCameraFrustum();
}

function adjustCustomCamera({fov,roll}) {
  if(!model)return;stopForCustom();
  const direction=camera.position.clone().sub(controls.target).normalize();
  const vertical=up.clone().addScaledVector(direction,-up.dot(direction));
  if(vertical.lengthSq()<1e-8)vertical.copy(front).addScaledVector(direction,-front.dot(direction));
  camera.up.copy(vertical.normalize().applyAxisAngle(direction,THREE.MathUtils.degToRad(roll)));
  camera.fov=THREE.MathUtils.clamp(fov,5,120);camera.lookAt(controls.target);camera.updateProjectionMatrix();controls.update();
  activeShot=null;$('shot-label').textContent='Custom · 未保存';$('shot-description').textContent='保存当前镜头和画面风格，加入你的分镜库。';
}

function prepareOpeningCamera() {
  shotTransition?.stop();
  // Fit at the final lens first, then pull back to the opening lens. The close
  // frame stays inside the viewport and OrbitControls cannot undo the lens move.
  const baseFov=34;
  camera.fov=baseFov/1.42;camera.zoom=1;camera.updateProjectionMatrix();
  fitCamera(modelFitBounds||modelBounds,front,1.12);
  camera.fov=baseFov;camera.updateProjectionMatrix();
  activeShot=getShotPreset('front').id;
  shotLibrary?.setSelection(activeShot);
  for(const button of shotButtons){const selected=button.dataset.shot===activeShot;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));}
  $('shot-label').textContent='Duo · 展开镜头';$('shot-description').textContent='从合拢展开，同时推进到近景。';
  return baseFov;
}

function updateOpeningUI(state) {
  const button=$('duo-opening-play');
  button.disabled=!state?.available;
  button.textContent=state?.playing?'暂停镜头':state?.paused?'继续展开':state?.completed?'重播展开镜头':'▶ 播放展开镜头';
  button.setAttribute('aria-pressed',String(!!state?.playing));
  $('duo-opening-status').textContent=state?.reducedMotion?'展开近景':state?.playing?'展开 + 镜头推进':state?.paused?'已暂停':state?.completed?'已停在展开近景':'2.45 秒 · 展开 + 推进';
  if(controls)controls.enabled=!state?.playing&&!shotTransition?.snapshot().playing;
}

function interruptOpening() {openingShot?.stop();}

function captureTransitionState() {
  const snapshot=captureCustomScene();
  return {camera:snapshot.camera,look:snapshot.look,background:{id:snapshot.background,color:snapshot.backgroundColor},foldProgress:snapshot.foldProgress};
}

function resolveTransitionState(id) {
  const base=captureTransitionState(),custom=shotLibrary.find(id);
  if(custom){const bg=STUDIO_BACKGROUNDS.find(p=>p.id===custom.background);return {camera:custom.camera,look:custom.look,background:{id:custom.background,color:custom.backgroundColor||bg.color},foldProgress:custom.foldProgress??base.foldProgress};}
  const preview=new THREE.PerspectiveCamera(34,1,.0001,1000),dummy={target:new THREE.Vector3(),enableDamping:false,update(){}};
  const context={camera:preview,controls:dummy,bounds:modelFitBounds||modelBounds,front,up,right};
  applyShotPreset({...context,viewport:shotViewport()},id);
  return {...base,camera:captureCustomCamera(context)};
}

function applyTransitionState(state) {
  if(!model||!diagnostics.glbLoaded)return;
  if(foldController?.available&&Number.isFinite(state.foldProgress))foldController.seek(state.foldProgress);
  const validId=STUDIO_BACKGROUNDS.some(p=>p.id===state.background?.id)?state.background.id:studio.snapshot().id;
  if(state.background?.color)studio.setColor(state.background.color,validId);
  if(state.look)look.set(state.look);
  configureCameraViewport(camera,shotViewport());applyCustomCamera(customCameraContext(),state.camera);updateCameraFrustum();
}

function shotLabel(id) {return shotLibrary.entries().find(p=>p.id===id)?.label||'当前画面';}

function requestShot(id,{fromId=null}={}) {
  if(!model||!shotTransition)return;
  const fromLabel=fromId?shotLabel(fromId):shotTransition.snapshot().hasPair&&!shotTransition.snapshot().completed?'当前画面':shotLabel(activeShot);
  interruptOpening();foldController?.pause();
  if(fromId){shotTransition.stop();applyTransitionState(resolveTransitionState(fromId));}
  const target=resolveTransitionState(id);
  shotTransition.setTarget(target,{fromLabel,toLabel:shotLabel(id),autoplay:true});
  activeShot=id;shotLibrary.setSelection(id);transitionUI.setPair(fromId||'',id);
}

function updateTransitionState(state) {
  transitionUI?.update(state);
  if(controls)controls.enabled=!state?.playing&&!openingShot?.snapshot().playing;
}

function refreshTransitionChoices() {if(shotLibrary&&transitionUI)transitionUI.setChoices(shotLibrary.entries());}

function interruptTransition() {
  const state=shotTransition?.snapshot();
  shotTransition?.stop();
  if(state?.active&&state.hasPair&&state.progress<1){activeShot=null;shotLibrary?.setSelection(null);$('shot-label').textContent='过渡中间镜头';$('shot-description').textContent='已保留当前画面，可继续调整或保存为 Custom。';}
}

function inspectModel(root) {
  let meshes = 0, triangles = 0;
  const materials = new Set();
  root.traverse(object => {
    if (!object.isMesh) return;
    meshes++;
    const geometry = object.geometry;
    const vertices = geometry.index ? geometry.index.count : (geometry.attributes.position?.count || 0);
    triangles += vertices / 3 * (object.isInstancedMesh ? object.count : 1);
    meshInventory.push({mesh:object.name,vertices:geometry.attributes.position?.count||0,triangles:Math.round(vertices/3),uvChannels:['uv','uv1','uv2','uv3'].filter(name=>!!geometry.getAttribute(name)),materials:(Array.isArray(object.material)?object.material:[object.material]).filter(Boolean).map((material,index)=>({index,name:material.name,type:material.type}))});
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) if (material) materials.add(material.uuid);
    object.castShadow = true;
    object.receiveShadow = false; // Avoid self-shadow acne on the source's meter-scale layered surfaces.
  });
  diagnostics.meshCount=meshes;diagnostics.materialCount=materials.size;diagnostics.triangles=Math.round(triangles);
  $('mesh-count').textContent = meshes.toLocaleString();
  $('material-count').textContent = materials.size.toLocaleString();
  $('triangle-count').textContent = Math.round(triangles).toLocaleString();
  $('dimensions').textContent = `${fullSize.x.toPrecision(4)} × ${fullSize.y.toPrecision(4)} × ${fullSize.z.toPrecision(4)}`;
  status.textContent = `${meshes} meshes · ${materials.size} materials\nGeometry loaded`;
}

function updateFoldUI(state) {
  if(!$('fold-panel')||$('fold-panel').hidden)return;
  const available=!!state?.available;
  for(const element of $('fold-panel').querySelectorAll('button,input,select'))element.disabled=!available;
  if(!available){$('fold-angle-value').textContent='—';$('fold-message').textContent=state?.reason||'当前模型尚未提供可用的折叠控制。';return;}
  $('fold-angle').value=state.angle.toFixed(1);$('fold-angle-value').textContent=`${state.angle.toFixed(1)}°`;
  $('fold-angle').setAttribute('aria-valuetext',`${state.angle.toFixed(1)} 度`);
  $('fold-play').textContent=state.playing?'暂停':'循环播放';$('fold-play').setAttribute('aria-pressed',String(state.playing));
  $('fold-play').disabled=!state.gsapAvailable||state.reducedMotion;
  $('fold-duration').disabled=!state.gsapAvailable||state.reducedMotion;$('fold-ease').disabled=!state.gsapAvailable||state.reducedMotion;
  if(document.activeElement!==$('fold-duration'))$('fold-duration').value=String(state.duration);
  if(document.activeElement!==$('fold-ease'))$('fold-ease').value=state.ease;
  $('fold-message').textContent=state.reducedMotion?'已遵循减少动态效果设置；可用滑块或按钮直接定位。':!state.gsapAvailable?'缓动动画库未载入；可使用滑块直接调整角度。':'手动拖动可随时中断动画。';
}

function targetSlots() {return screenTarget==='all'?originalSlots:originalSlots.filter(slot=>slot.group===screenTarget);}
function screenGroups() {
  const groups=new Map();for(const slot of originalSlots)if(!groups.has(slot.group))groups.set(slot.group,slot.label);
  return [...groups].map(([id,label])=>({id,label}));
}
function sourceScreenIdentity(object,material) {
  const parser=currentGLTF?.parser,json=parser?.json;
  if(!json||!parser.associations)return null;
  const primitiveRef=parser.associations.get(object);
  if(!Number.isInteger(primitiveRef?.meshes)||!Number.isInteger(primitiveRef?.primitives))return null;
  const primitive=json.meshes?.[primitiveRef.meshes]?.primitives?.[primitiveRef.primitives];
  const materialIndex=parser.associations.get(material)?.materials;
  if(!Number.isInteger(materialIndex)||primitive?.material!==materialIndex)return null;
  const materialName=json.materials?.[materialIndex]?.name;
  if(typeof materialName!=='string')return null;
  // A multi-primitive glTF node becomes a Group with one single-material Mesh per
  // primitive. Its source node name and Blender material slot are not child IDs.
  for(let node=object;node;node=node.parent){
    const nodeIndex=parser.associations.get(node)?.nodes;
    if(!Number.isInteger(nodeIndex))continue;
    const sourceNode=json.nodes?.[nodeIndex];
    if(sourceNode?.mesh===primitiveRef.meshes&&typeof sourceNode.name==='string')return {
      node:sourceNode.name,nodeIndex,meshIndex:primitiveRef.meshes,
      primitiveIndex:primitiveRef.primitives,material:materialName,materialIndex,
    };
  }
  return null;
}
function bindScreens(metadata) {
  const bindings=Array.isArray(metadata?.screenBindings)?metadata.screenBindings:[];
  const labels=new Map((Array.isArray(metadata?.screenGroups)?metadata.screenGroups:[]).filter(group=>group&&typeof group.id==='string').map(group=>[group.id,group.label||group.id]));
  model.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    for(let index=0;index<materials.length;index++){
      const material=materials[index];
      const explicit=object.userData?.screenBinding;
      const source=explicit?.source||sourceScreenIdentity(object,material);
      const binding=source&&bindings.find(binding=>binding?.mesh===source.node&&binding.material===source.material);
      // Keep the source Blender slot for audit; GLTFLoader's runtime index is
      // independent and may be zero even when that source slot was not.
      if(binding||explicit){const exact=binding||explicit;const group=typeof exact.group==='string'&&exact.group?exact.group:'screen';originalSlots.push({object,index,material,isArray:Array.isArray(object.material),group,label:labels.get(group)||exact.label||group,source,sourceMaterialIndex:exact.sourceMaterialIndex??exact.materialIndex??null});}
    }
  });
  $('screen-count').textContent=originalSlots.length.toLocaleString();
  screenTarget='all';screenTargetSelect.replaceChildren(new Option('全部屏幕','all'));
  const groups=screenGroups();for(const group of groups)screenTargetSelect.add(new Option(group.label,group.id));
  $('screen-target-control').hidden=groups.length<2;
  screenTargetSelect.value='all';
  const bound=originalSlots.length>0;originalButton.disabled=!bound;gridButton.disabled=!bound;fileInput.disabled=!bound;
  $('screen-message').textContent=bound?`已匹配 ${originalSlots.length} 个屏幕材质槽。切换机型时会清除本地贴图。`:bindings.length?'未匹配到屏幕网格或材质名称，请核对当前机型元数据。':'尚无 screenBindings 元数据，因此不猜测屏幕材质。';
}

function restoreMaterials() {
  for (const slot of originalSlots) {
    if (slot.isArray) {
      const materials = [...slot.object.material];
      materials[slot.index] = slot.material;
      slot.object.material = materials;
    } else slot.object.material = slot.material;
  }
  for (const material of replacementMaterials) material.dispose();
  replacementMaterials = [];
}

function clearScreenMedia() {
  restoreMaterials();
  if (currentVideo) {currentVideo.pause(); currentVideo.removeAttribute('src'); currentVideo.load(); currentVideo = null;}
  if (currentTexture) {currentTexture.dispose(); currentTexture = null;}
  if (currentObjectURL) {URL.revokeObjectURL(currentObjectURL); currentObjectURL = null;}
  videoToggle.hidden = true;
}

function applyTexture(texture, mode, label) {
  clearScreenMedia();
  currentTexture = texture;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = targetSlots()[0]?.object.userData?.screenTextureFlipY ?? false;
  // A portrait recording is frequently minified onto a tilted screen. Sample
  // a filtered hierarchy instead of a single base-level video texel footprint.
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 16);
  texture.needsUpdate = true;
  for (const slot of targetSlots()) {
    let material;
    if (typeof slot.object.userData?.createScreenMaterial==='function') {
      material=slot.object.userData.createScreenMaterial(texture,slot.material);
      material.userData={...material.userData,screenReplacement:'legacy-fold-screen-map'};
    } else if (slot.material.isMeshStandardMaterial || slot.material.isMeshPhysicalMaterial) {
      material = slot.material.clone();
      material.emissiveMap = texture;
      material.userData = {...material.userData,screenReplacement:'emissive-map-clone'};
      material.needsUpdate = true;
    } else {
      material = new THREE.MeshBasicMaterial({map:texture,color:0xffffff,side:slot.material.side,toneMapped:false});
      material.userData.screenReplacement = 'basic-fallback';
    }
    const uncoated=material;material=glass?.upgradeScreenMaterial(material)||material;if(material!==uncoated)uncoated.dispose();
    look?.attachMaterial(material);replacementMaterials.push(material);
    if (slot.isArray) {
      const materials = [...slot.object.material];
      materials[slot.index] = material;
      slot.object.material = materials;
    } else slot.object.material = material;
  }
  screenMode = mode;
  originalButton.classList.toggle('active', mode === 'original');
  gridButton.classList.toggle('active', mode === 'grid');
  $('screen-message').textContent = label;
}

function makeUVGrid() {
  const canvas = document.createElement('canvas');
  canvas.width = 768; canvas.height = 1536;
  const ctx = canvas.getContext('2d');
  const step = 128;
  for (let y = 0; y < canvas.height; y += step) for (let x = 0; x < canvas.width; x += step) {
    ctx.fillStyle = ((x / step + y / step) % 2) ? '#203b4b' : '#365d70';
    ctx.fillRect(x,y,step,step);
    ctx.strokeStyle = '#c4e4f04d';ctx.lineWidth = 2;ctx.strokeRect(x,y,step,step);
    ctx.fillStyle = '#c8dce3';ctx.font = '22px sans-serif';ctx.fillText(`${x / step}, ${y / step}`, x+13,y+34);
  }
  ctx.lineWidth = 13;ctx.strokeStyle = '#f1855d';ctx.strokeRect(7,7,canvas.width-14,canvas.height-14);
  ctx.fillStyle = '#10252de8';ctx.fillRect(75,canvas.height/2-100,canvas.width-150,200);
  ctx.fillStyle = '#ffffff';ctx.textAlign = 'center';ctx.font = '600 54px sans-serif';ctx.fillText('SCREEN UV',canvas.width/2,canvas.height/2-7);
  ctx.fillStyle = '#b7cfd8';ctx.font = '25px sans-serif';ctx.fillText('SCREEN TEXTURE / FRONT',canvas.width/2,canvas.height/2+43);
  ctx.textAlign = 'left';ctx.fillStyle = '#f1855d';ctx.font = '600 35px sans-serif';ctx.fillText('TOP / U →',27,70);
  ctx.fillText('BOTTOM',27,canvas.height-28);
  return new THREE.CanvasTexture(canvas);
}

async function loadScreenFile(file) {
  if (!file || !model || !targetSlots().length) return;
  const request = ++screenLoadVersion;
  const objectURL = URL.createObjectURL(file);
  try {
    if (file.type.startsWith('video/')) {
      const video = document.createElement('video');
      video.loop = true;video.muted = true;video.playsInline = true;video.preload = 'auto';video.src = objectURL;
      await new Promise((resolve,reject) => {
        const timer = setTimeout(() => reject(new Error('视频读取超时')), 15000);
        video.addEventListener('loadeddata', () => {clearTimeout(timer);resolve();}, {once:true});
        video.addEventListener('error', () => {clearTimeout(timer);reject(new Error('浏览器无法解码此视频'));}, {once:true});
      });
      if (request !== screenLoadVersion) {video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(objectURL);return;}
      const texture = new THREE.VideoTexture(video);
      applyTexture(texture,'video',`本地视频 · ${file.name}。屏幕使用原模型 UV。`);
      currentVideo = video;currentObjectURL = objectURL;videoToggle.hidden = false;
      if(!document.documentElement.hasAttribute('data-phone-stage'))await video.play();
      videoToggle.textContent = '暂停屏幕视频';
    } else if (file.type.startsWith('image/')) {
      const texture = await new THREE.TextureLoader().loadAsync(objectURL);
      if (request !== screenLoadVersion) {texture.dispose();URL.revokeObjectURL(objectURL);return;}
      applyTexture(texture,'image',`本地图片 · ${file.name}。屏幕使用原模型 UV。`);
      currentObjectURL = objectURL;
    } else throw new Error('请选择浏览器支持的图片或视频文件');
  } catch (error) {
    if (objectURL !== currentObjectURL) URL.revokeObjectURL(objectURL);
    if (request === screenLoadVersion) {
      $('screen-message').textContent = `无法显示贴图：${error.message}`;
      if(document.documentElement.hasAttribute('data-phone-stage'))throw error;
    }
  } finally {fileInput.value = '';}
}

function disposeGraph(roots) {
  const geometries=new Set(),materials=new Set(),textures=new Set(),images=new Set(),skeletons=new Set();
  for(const root of roots.filter(Boolean))root.traverse(object=>{
    if(object.geometry)geometries.add(object.geometry);
    for(const material of [...(Array.isArray(object.material)?object.material:[object.material]),object.customDepthMaterial,object.customDistanceMaterial])if(material){materials.add(material);for(const value of Object.values(material))if(value?.isTexture)textures.add(value);}
    if(object.skeleton)skeletons.add(object.skeleton);
    if(object.shadow)object.shadow.dispose();
  });
  for(const texture of textures){if(texture.image)images.add(texture.image);texture.dispose();}
  for(const material of materials)material.dispose();for(const geometry of geometries)geometry.dispose();for(const skeleton of skeletons)skeleton.dispose();
  for(const image of images)if(typeof image.close==='function'){try{image.close();diagnostics.closedImages++;}catch{}}
  diagnostics.disposedGeometries+=geometries.size;diagnostics.disposedMaterials+=materials.size;diagnostics.disposedTextures+=textures.size;
}
function disposeGLTF(gltf) {
  if(!gltf)return;for(const root of gltf.scenes?.length?gltf.scenes:[gltf.scene]){look?.detach(root);glass?.detach(root);}disposeGraph(gltf.scenes?.length?gltf.scenes:[gltf.scene]);diagnostics.disposedModels++;
}
function clearModel() {
  shotTransition?.dispose();shotTransition=null;$('shot-transition-controls').hidden=true;
  shotLibrary?.cancelForModelChange();
  openingShot?.dispose();openingShot=null;
  $('duo-opening-controls').hidden=true;
  if(camera){camera.fov=34;camera.zoom=1;camera.updateProjectionMatrix();}
  if(controls)controls.enabled=true;
  foldController?.dispose();foldController=null;$('fold-panel').hidden=true;$('pose-note').hidden=true;
  screenLoadVersion++;clearScreenMedia();screenMode='original';screenTarget='all';
  if(model)scene.remove(model);if(modelExtras)scene.remove(modelExtras);
  disposeGLTF(currentGLTF);if(modelExtras)disposeGraph([modelExtras]);
  currentGLTF=null;model=null;modelExtras=null;modelBounds=null;modelFitBounds=null;fullSize=null;currentAssetId=null;
  originalSlots.length=0;meshInventory.length=0;renderer.renderLists.dispose();
  diagnostics.glbLoaded=false;diagnostics.metadataLoaded=false;diagnostics.renderedFrames=0;diagnostics.lastRenderedAt=null;
  diagnostics.meshCount=0;diagnostics.materialCount=0;diagnostics.triangles=0;
  for(const id of ['mesh-count','material-count','triangle-count','screen-count','dimensions'])$(id).textContent='—';
  for(const button of shotButtons)button.disabled=true;originalButton.disabled=true;gridButton.disabled=true;fileInput.disabled=true;
  originalButton.classList.add('active');gridButton.classList.remove('active');fileInput.value='';
  $('screen-target-control').hidden=true;screenTargetSelect.replaceChildren(new Option('全部屏幕','all'));
  $('screen-message').textContent='正在读取当前机型的屏幕绑定…';
}
function createModelExtras() {
  studio?.update({bounds:modelFitBounds||modelBounds,front,up,right});
}
function modelTitle(entry,metadata) {
  return entry.name||String(metadata?.name||metadata?.assetName||'Phone model').split('·')[0].trim();
}
async function loadModel(entry) {
  const request=++modelLoadVersion;modelLoadController?.abort();const controller=new AbortController();modelLoadController=controller;
  requestedEntry=entry;diagnostics.modelLoadAttempts++;diagnostics.inFlightLoads++;diagnostics.errors=[];
  clearModel();diagnostics.phase='loading';activeShot='full';
  document.querySelector('.panel').scrollTop=0;
  modelSelect.value=entry.id;$('asset-name').textContent=modelTitle(entry,null);$('pose-note').hidden=true;
  $('error').hidden=true;$('loading').hidden=false;$('loading').textContent=`正在载入 ${entry.name}…`;status.textContent=`${entry.name} · 正在载入`;
  const url=new URL(location.href);url.searchParams.set('model',entry.id);history.replaceState(null,'',url);
  let parsed=null,committed=false;
  try{
    const modelURL=new URL(entry.model,document.baseURI);
    const [buffer,sourceMetadata]=await Promise.all([
      fetch(modelURL,{signal:controller.signal,cache:'no-cache'}).then(response=>{if(!response.ok)throw new Error(`模型读取失败（${response.status}）`);return response.arrayBuffer();}),
      entry.metadata?fetch(new URL(entry.metadata,document.baseURI),{signal:controller.signal,cache:'no-cache'}).then(response=>response.ok?response.json():null).catch(error=>{if(error.name==='AbortError')throw error;return null;}):Promise.resolve(null),
    ]);
    if(request!==modelLoadVersion){diagnostics.abortedLoads++;return;}
    const manager=new THREE.LoadingManager();manager.onProgress=(_url,loaded,total)=>{if(request===modelLoadVersion)$('loading').textContent=`${entry.name} · 读取资源 ${loaded} / ${total}`;};
    diagnostics.pendingParses++;
    let legacy=null,metadata=sourceMetadata;
    try{
      if(entry.format==='usdc-legacy'){
        legacy=await loadLegacyDuo({buffer,assetBaseURL:new URL('.',modelURL).href,manager});
        parsed=legacy.gltf;metadata={...sourceMetadata,...legacy.metadata};
      }else parsed=await new GLTFLoader(manager).parseAsync(buffer,new URL('.',modelURL).href);
    }finally{diagnostics.pendingParses--;}
    if(request!==modelLoadVersion){diagnostics.abortedLoads++;disposeGLTF(parsed);parsed=null;return;}
    const isDuo=entry.id.toLowerCase().includes('duo');
    const foldOptions={gltf:parsed,metadata,
      onPose(bounds){
        if(currentGLTF!==parsed||!modelBounds)return;
        modelBounds.copy(bounds);modelBounds.getSize(fullSize);
        $('dimensions').textContent=`${fullSize.x.toPrecision(4)} × ${fullSize.y.toPrecision(4)} × ${fullSize.z.toPrecision(4)}`;
      },onState:updateFoldUI,
    };
    if(isDuo)foldController=legacy?legacy.createController(foldOptions):createDuoFoldController(foldOptions);
    // A fixed outer pivot preserves the initial fully-open reference center even
    // when the source animation also has a root transform track.
    const root=foldController?.available?new THREE.Group():parsed.scene;
    if(root!==parsed.scene)root.add(parsed.scene);
    const initialBounds=new THREE.Box3().setFromObject(root);
    if(initialBounds.isEmpty())throw new Error('模型中没有可见网格');
    root.position.sub(initialBounds.getCenter(new THREE.Vector3()));root.updateMatrixWorld(true);
    const bounds=foldController?.available?foldController.refreshBounds().clone():new THREE.Box3().setFromObject(root),size=bounds.getSize(new THREE.Vector3());
    if(!Number.isFinite(size.length())||size.length()<=0)throw new Error('模型包围盒无效');
    currentGLTF=parsed;model=root;modelBounds=bounds;fullSize=size;scene.add(model);committed=true;
    modelFitBounds=foldController?.available?foldController.measureMotionBounds():null;
    front=vector(metadata?.frontDirection,new THREE.Vector3(0,0,1));up=vector(metadata?.upDirection,new THREE.Vector3(0,1,0));
    if(Math.abs(front.dot(up))>.98)up=Math.abs(front.y)>.9?new THREE.Vector3(0,0,1):new THREE.Vector3(0,1,0);
    right.crossVectors(up,front).normalize();up.crossVectors(front,right).normalize();
    $('asset-name').textContent=modelTitle(entry,metadata);document.title=`${modelTitle(entry,metadata)} · 3D Inspection`;
    look.attach(model);inspectModel(model);bindScreens(metadata);glass.attach(model,{screenObjects:new Set(originalSlots.map(slot=>slot.object))});createModelExtras();
    $('fold-panel').hidden=!isDuo;
    if(isDuo){updateFoldUI(foldController?.snapshot());$('pose-note').hidden=false;$('pose-note').textContent=foldController?.available?'连续折叠 · 柔性屏幕':'当前资源未提供可用的折叠控制';}
    currentAssetId=entry.id;diagnostics.metadataLoaded=!!metadata;diagnostics.glbLoaded=true;diagnostics.phase='loaded';diagnostics.modelLoadCount++;
    shotLibrary.render();
    for(const button of shotButtons)button.disabled=false;
    setShot('full');$('loading').hidden=true;
    if(isDuo&&foldController?.available){
      openingShot=createDuoOpeningController({foldController,camera,prepareShot:prepareOpeningCamera,onState:updateOpeningUI});
      $('duo-opening-controls').hidden=false;updateOpeningUI(openingShot.snapshot());
      resize();
    }
    shotTransition=createShotTransition({capture:captureTransitionState,apply:applyTransitionState,onState:updateTransitionState});
    transitionUI.update(shotTransition.snapshot());refreshTransitionChoices();resize();
    if(isDuo)requestAnimationFrame(()=>{if(request===modelLoadVersion)$('fold-angle').scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});});
  }catch(error){
    if(request!==modelLoadVersion||error.name==='AbortError'){diagnostics.abortedLoads++;return;}
    if(committed)clearModel();else if(parsed){foldController?.dispose();foldController=null;disposeGLTF(parsed);parsed=null;}
    showError(`${entry.name} 暂时无法载入。可以重试，或切换其他机型。`,error?.message||String(error));
  }finally{
    if(!committed&&parsed)disposeGLTF(parsed);
    diagnostics.inFlightLoads--;
    if(modelLoadController===controller)modelLoadController=null;
    controller.abort();
  }
}
async function readCatalog() {
  try{
    const response=await fetch('./catalog.json',{cache:'no-cache'});if(!response.ok)return [fallbackEntry];
    const value=await response.json();const rows=Array.isArray(value)?value:value.models;
    const entries=(Array.isArray(rows)?rows:[]).filter(entry=>entry&&typeof entry.id==='string'&&entry.id&&typeof entry.name==='string'&&typeof entry.model==='string').map(entry=>({id:entry.id,name:entry.name,model:entry.model,metadata:typeof entry.metadata==='string'?entry.metadata:null,format:typeof entry.format==='string'?entry.format:'glb'}));
    const unique=[...new Map(entries.map(entry=>[entry.id,entry])).values()];return unique.length?unique:[fallbackEntry];
  }catch{return [fallbackEntry];}
}
function wireUI() {
  const closeDrawer=()=>{if(window.innerWidth<=760){$('storyboard-panel').hidden=true;$('shot-panel-toggle').setAttribute('aria-expanded','false');}};
  shotLibrary=createCustomShotUI({builtins:SHOT_PRESETS,builtinThumbnail:createShotThumbnail,isReady:()=>!!model&&diagnostics.glbLoaded,capture:captureCustomScene,apply:(preset,options={})=>{if(options.animate)requestShot(preset.id);else applyCustomScene(preset,options);},applyBuiltin:requestShot,onBeginEdit:stopForCustom,onCameraInput:adjustCustomCamera,onLookInput:values=>{stopForCustom();look.set(values);activeShot=null;},onDirty:()=>{activeShot=null;},onRender:()=>{shotButtons=[...document.querySelectorAll('#shot-grid [data-shot]')];refreshTransitionChoices();},closeDrawer});
  transitionUI=createTransitionUI({onSeek:progress=>shotTransition?.seek(progress),onPlay:()=>{if(!shotTransition)return;const s=shotTransition.snapshot();if(s.playing)shotTransition.pause();else if(!s.active&&s.hasPair)requestShot($('transition-to').value);else shotTransition.play();},onReplay:()=>shotTransition?.replay(),onConfigure:config=>shotTransition?.configure(config),onPair:({fromId,toId})=>{closeDrawer();requestShot(toId,{fromId});},onSettings:()=>{$('storyboard-panel').hidden=false;$('shot-panel-toggle').setAttribute('aria-expanded','true');resize();}});refreshTransitionChoices();
  const backgroundGroup=$('studio-backgrounds');
  for(const background of STUDIO_BACKGROUNDS){
    const button=document.createElement('button');button.type='button';button.className='studio-swatch-button';button.dataset.studio=background.id;button.setAttribute('aria-label',`${background.label}摄影棚`);button.setAttribute('aria-pressed','false');
    const swatch=document.createElement('span');swatch.className='studio-swatch';swatch.style.backgroundColor=background.color;swatch.setAttribute('aria-hidden','true');
    const label=document.createElement('span');label.textContent=background.label;button.append(swatch,label);backgroundGroup.append(button);
    button.addEventListener('click',()=>{interruptTransition();studio?.set(background.id);shotLibrary.markDirty();if(window.innerWidth<=760){closeDrawer();resize();}});
  }
  $('storyboard-panel').hidden=window.innerWidth<=760;
  $('shot-panel-toggle').setAttribute('aria-expanded',String(!$('storyboard-panel').hidden));
  $('shot-panel-toggle').addEventListener('click',()=>{const panel=$('storyboard-panel');panel.hidden=!panel.hidden;$('shot-panel-toggle').setAttribute('aria-expanded',String(!panel.hidden));resize();});
  modelSelect.addEventListener('change',()=>{const entry=catalog.find(entry=>entry.id===modelSelect.value);if(entry)void loadModel(entry);});
  $('model-retry').addEventListener('click',()=>{if(renderer&&!renderer.getContext().isContextLost()&&requestedEntry)void loadModel(requestedEntry);else location.reload();});
  $('fold-angle').addEventListener('pointerdown',()=>{interruptOpening();interruptTransition();shotLibrary.markDirty();if(foldController?.available)foldController.pause();});
  $('fold-angle').addEventListener('input',()=>{interruptOpening();interruptTransition();shotLibrary.markDirty();if(foldController?.available)foldController.seek(Number($('fold-angle').value)/180);});
  for(const button of document.querySelectorAll('[data-fold-angle]'))button.addEventListener('click',()=>{interruptOpening();interruptTransition();shotLibrary.markDirty();if(foldController?.available)foldController.seek(Number(button.dataset.foldAngle)/180);});
  $('fold-open').addEventListener('click',()=>{interruptOpening();interruptTransition();shotLibrary.markDirty();if(foldController?.available)foldController.animateTo(1);});
  $('fold-close').addEventListener('click',()=>{interruptOpening();interruptTransition();shotLibrary.markDirty();if(foldController?.available)foldController.animateTo(0);});
  $('fold-play').addEventListener('click',()=>{interruptOpening();interruptTransition();shotLibrary.markDirty();if(foldController?.available)foldController.togglePlayback();});
  $('duo-opening-play').addEventListener('click',()=>{interruptTransition();openingShot?.togglePlayback();});
  $('duo-opening-reset').addEventListener('click',()=>{interruptTransition();openingShot?.reset();});
  $('fold-duration').addEventListener('change',()=>{if(foldController?.available){foldController.setDuration($('fold-duration').value);$('fold-duration').value=String(foldController.snapshot().duration);}});
  $('fold-ease').addEventListener('change',()=>foldController?.available&&foldController.setEase($('fold-ease').value));
  originalButton.addEventListener('click',()=>{screenLoadVersion++;clearScreenMedia();screenMode='original';originalButton.classList.add('active');gridButton.classList.remove('active');$('screen-message').textContent='已恢复当前模型的原始屏幕材质。';});
  gridButton.addEventListener('click',()=>{if(!model||!targetSlots().length)return;screenLoadVersion++;applyTexture(makeUVGrid(),'grid','UV 测试网格 · 用于检查屏幕方向、裁切与纹理边界。');});
  screenTargetSelect.addEventListener('change',()=>{screenLoadVersion++;clearScreenMedia();screenMode='original';screenTarget=screenTargetSelect.value;originalButton.classList.add('active');gridButton.classList.remove('active');$('screen-message').textContent=`已切换至「${screenTargetSelect.selectedOptions[0].textContent}」，请选择屏幕贴图。`;});
  fileInput.addEventListener('change',()=>{void loadScreenFile(fileInput.files?.[0]);});
  videoToggle.addEventListener('click',async()=>{if(!currentVideo)return;if(currentVideo.paused){try{await currentVideo.play();videoToggle.textContent='暂停屏幕视频';}catch{$('screen-message').textContent='浏览器未能播放此视频，请更换格式。';}}else{currentVideo.pause();videoToggle.textContent='播放屏幕视频';}});
}
async function initialize() {
  try{
    wireUI();
    renderer=new THREE.WebGLRenderer({antialias:true,alpha:false,powerPreference:'high-performance'});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
    renderer.shadowMap.enabled=false;
    look=createLookController({renderer});
    viewport.appendChild(renderer.domElement);renderer.domElement.setAttribute('aria-label','可拖动旋转的手机三维模型');
    scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(34,1,.001,1000);
    studio=createStudioBackground({scene,renderer,onState(state){document.body.dataset.studio=state.id;const rgb=state.rgb||[128,128,128];document.body.dataset.stageTone=(rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722)/255>.62?'dark':'light';for(const button of document.querySelectorAll('#studio-backgrounds [data-studio]')){const preset=STUDIO_BACKGROUNDS.find(p=>p.id===button.dataset.studio);const selected=preset?.color===state.color;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));}}});
    controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.075;controls.screenSpacePanning=true;
    controls.addEventListener('start',()=>{interruptOpening();interruptTransition();shotLibrary.markDirty();activeShot=null;shotButtons.forEach(button=>{button.classList.remove('active');button.setAttribute('aria-pressed','false');});$('shot-label').textContent='自由视角';$('shot-description').textContent='可保存为 Custom，或点击缩略图恢复构图。';});
    const pmrem=new THREE.PMREMGenerator(renderer),environment=new RoomEnvironment();const environmentTarget=pmrem.fromScene(environment,.04);scene.environment=environmentTarget.texture;environment.dispose();pmrem.dispose();
    glass=createGlassFinish({scene,renderer});
    lighting=createLightingController({studio,glass});lightingUI=createHiddenLightingUI({rig:lighting});
    studio.set('gray');resize();window.addEventListener('resize',resize);
    renderer.setAnimationLoop(()=>{try{controls.update();updateCameraFrustum();renderer.render(scene,camera);if(model&&diagnostics.glbLoaded&&!renderer.getContext().isContextLost()){diagnostics.renderedFrames++;diagnostics.lastRenderedAt=performance.now();diagnostics.phase='rendering';}}catch(error){renderer.setAnimationLoop(null);showError('模型渲染发生错误。',error?.message||String(error));}});
    renderer.domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();modelLoadVersion++;modelLoadController?.abort();showError('WebGL 上下文已丢失，请重新载入查看器。');});
    catalog=await readCatalog();modelSelect.replaceChildren(...catalog.map(entry=>new Option(entry.name,entry.id)));modelSelect.disabled=false;
    const requested=new URLSearchParams(location.search).get('model');const initial=catalog.find(entry=>entry.id===requested)||catalog.find(entry=>entry.id==='iphoneair')||catalog[0];
    await loadModel(initial);
    window.addEventListener('beforeunload',()=>{modelLoadVersion++;modelLoadController?.abort();clearModel();shotLibrary.dispose();transitionUI.dispose();lightingUI.dispose();lighting.dispose();look.dispose();glass.dispose();studio.dispose();environmentTarget.dispose();controls.dispose();renderer.dispose();});
  }catch(error){showError('模型查看器暂时无法启动。',error?.message||String(error));}
}

export const viewerReady=initialize();

// The same-origin editor supplies its own chrome and time cursor.
export function embeddedStage() {
  if(!document.documentElement.hasAttribute('data-phone-stage'))throw new Error('Embedded stage required.');
  if(!model||!diagnostics.glbLoaded)throw new Error($('error-message').textContent||'Device unavailable.');
  return {
    renderer,scene,camera,controls,studio,model,foldController,front,up,right,
    bounds:modelFitBounds||modelBounds,modelId:currentAssetId,
    setShot,resolveTransitionState,applyTransitionState,
    freeCamera(){activeShot=null;},
    setMedia:loadScreenFile,
    clearMedia(){screenLoadVersion++;clearScreenMedia();screenMode='original';},
    video(){return currentVideo;},
    refreshMedia(){if(currentVideo&&currentTexture)currentTexture.needsUpdate=true;},
    updateCameraFrustum,
    render(){updateCameraFrustum();renderer.render(scene,camera);return renderer.domElement;}
  };
}
