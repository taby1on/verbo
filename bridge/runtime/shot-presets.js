import * as THREE from 'three';

// Reference order is the supplied 4 × 4 contact sheet, read left-to-right.
// Regions are fractions of the phone's width/height, relative to its centre.
// The first tile is usable: the reference's PRO/lock badge is not a camera pose.
export const SHOT_PRESETS = Object.freeze([
  {id:'shot-01',order:1,label:'上半部主视',description:'上半部近景，略带侧透视；顶端留白，机身从画面下方延伸。',yaw:-10,pitch:2,roll:0,region:[-.52,.52,-.05,.64],margin:1.08},
  {id:'shot-02',order:2,label:'正面全机',description:'竖屏正面完整入画，四周保留均匀安全边距。',yaw:0,pitch:0,roll:0,region:[-.5,.5,-.5,.5],margin:1.08},
  {id:'shot-03',order:3,label:'斜俯下沿',description:'俯看手机下沿，斜向构图；屏幕上方延伸到画面之外。',yaw:-20,pitch:53,roll:53,region:[-.56,.56,-.54,-.08],margin:1.08},
  {id:'shot-04',order:4,label:'对角线近景',description:'斜向穿过画面的屏幕特写，顶部与底部有意裁出画面。',yaw:-15,pitch:18,roll:48,region:[-.52,.52,-.24,.24],margin:1.02},
  {id:'shot-05',order:5,label:'下半部正视',description:'直视下半部与底边，手机顶部延伸到画面之外。',yaw:0,pitch:0,roll:0,region:[-.5,.5,-.57,.30],margin:1.04},
  {id:'shot-06',order:6,label:'上半部侧视',description:'上半部轻侧转，显示顶端开孔；下半部裁出画面。',yaw:-19,pitch:0,roll:5,region:[-.5,.5,-.29,.61],margin:1.05},
  {id:'shot-07',order:7,label:'顶端斜切特写',description:'顶端和屏幕开孔的斜切近景，强调圆角与边框厚度。',yaw:-22,pitch:-10,roll:32,region:[-.53,.53,.13,.59],margin:1.03},
  {id:'shot-08',order:8,label:'下沿低机位',description:'从下方仰看屏幕下沿，近端更宽，顶端裁出画面。',yaw:0,pitch:-48,roll:0,region:[-.54,.54,-.54,-.04],margin:1.10},
  {id:'shot-09',order:9,label:'下角极近景',description:'贴近屏幕下角，边框和圆角占据画面，保留少量斜转。',yaw:18,pitch:-10,roll:-6,region:[-.46,.45,-.56,-.15],margin:1.01},
  {id:'shot-10',order:10,label:'下沿反斜切',description:'另一方向的下沿斜切，底部圆角与手势条清晰可见。',yaw:20,pitch:41,roll:-54,region:[-.55,.55,-.56,-.07],margin:1.07},
  {id:'shot-11',order:11,label:'竖向侧切',description:'竖向机身侧转近景，轻微旋转，屏幕上下有意裁切。',yaw:26,pitch:2,roll:-4,region:[-.5,.5,-.32,.32],fitAxis:'height',margin:1.02},
  {id:'shot-12',order:12,label:'倾斜下半部',description:'下半部向侧方倾斜，显示底边与圆角，顶端位于画外。',yaw:-12,pitch:-8,roll:-21,region:[-.5,.5,-.58,.27],margin:1.05},
  {id:'shot-13',order:13,label:'微侧全机',description:'完整竖向机身，轻微侧转与倾斜，保留产品厚度。',yaw:16,pitch:1,roll:-3,region:[-.5,.5,-.5,.5],margin:1.10},
  {id:'shot-14',order:14,label:'倾斜上半部',description:'向右上方倾斜的上半部近景，屏幕下方延伸到画外。',yaw:18,pitch:6,roll:12,region:[-.5,.5,-.27,.62],margin:1.04},
  {id:'shot-15',order:15,label:'横屏正面',description:'横屏正视，开孔位于左侧，整机完整入画。',yaw:0,pitch:0,roll:-90,region:[-.5,.5,-.5,.5],margin:1.08},
  {id:'shot-16',order:16,label:'横屏侧转',description:'横屏完整入画，轻微俯仰与侧转，形成有厚度的梯形透视。',yaw:19,pitch:-8,roll:-87,region:[-.5,.5,-.5,.5],margin:1.10},
].map(preset=>Object.freeze({...preset,region:Object.freeze(preset.region)})));

const LEGACY_ALIASES=Object.freeze({
  full:'shot-13',front:'shot-02','three-quarter':'shot-13',
  'top-half':'shot-06','bottom-half':'shot-05',overhead:'shot-03',
});
const BACK_PRESET=Object.freeze({id:'back',order:null,label:'背面',description:'机身背面与相机模组。',yaw:168,pitch:3,roll:0,region:[-.5,.5,-.5,.5],margin:1.14});
const RAD=Math.PI/180;
const finite=(value,fallback)=>Number.isFinite(Number(value))?Number(value):fallback;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

export function getShotPreset(id='full') {
  if(id&&typeof id==='object'&&typeof id.id==='string')id=id.id;
  if(id==='back')return BACK_PRESET;
  const canonical=LEGACY_ALIASES[id]||id;
  return SHOT_PRESETS.find(preset=>preset.id===canonical)||SHOT_PRESETS[12];
}

/** Map a composition in the free stage rectangle onto the full-size canvas. */
export function configureCameraViewport(camera,viewport={}) {
  const width=Math.max(1,finite(viewport.width,1));
  const height=Math.max(1,finite(viewport.height,1));
  const left=clamp(finite(viewport.leftInset,0),0,width*.8);
  const right=clamp(finite(viewport.rightInset,0),0,Math.max(0,width-left-1));
  const top=clamp(finite(viewport.topInset,0),0,height*.8);
  const bottom=clamp(finite(viewport.bottomInset,0),0,Math.max(0,height-top-1));
  const safeWidth=Math.max(1,width-left-right),safeHeight=Math.max(1,height-top-bottom);
  // A larger view window includes the UI margins outside the composition.
  // Projected composition centre lands at (left + safeWidth/2, top + safeHeight/2).
  camera.aspect=safeWidth/safeHeight;
  camera.setViewOffset(safeWidth,safeHeight,-left,-top,width,height);
  camera.updateProjectionMatrix();
  return {x:left,y:top,width:safeWidth,height:safeHeight,canvasWidth:width,canvasHeight:height,aspect:safeWidth/safeHeight};
}

function boxCorners(box) {
  const points=[];
  for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z])points.push(new THREE.Vector3(x,y,z));
  return points;
}

function phoneCoordinates(bounds,frontValue,upValue,rightValue) {
  const front=frontValue?.clone?.()||new THREE.Vector3(0,0,1);
  if(front.lengthSq()<1e-10)front.set(0,0,1);front.normalize();
  const up=upValue?.clone?.()||new THREE.Vector3(0,1,0);
  up.addScaledVector(front,-up.dot(front));
  if(up.lengthSq()<1e-10)up.set(Math.abs(front.y)<.9?0:1,Math.abs(front.y)<.9?1:0,0).addScaledVector(front,-up.dot(front));
  up.normalize();
  const right=new THREE.Vector3().crossVectors(up,front).normalize();
  if(rightValue?.isVector3&&right.dot(rightValue)<0){right.negate();up.negate();}
  const centre=bounds.getCenter(new THREE.Vector3()),spans=[];
  for(const axis of [right,up,front]){
    const values=boxCorners(bounds).map(point=>point.sub(centre).dot(axis));
    spans.push(Math.max(...values)-Math.min(...values));
  }
  return {front,up,right,centre,width:Math.max(spans[0],1e-5),height:Math.max(spans[1],1e-5),depth:Math.max(spans[2],1e-5)};
}

function poseCamera(camera,bounds,preset,axes,safeRect) {
  const phone=phoneCoordinates(bounds,axes.front,axes.up,axes.right);
  const yaw=preset.yaw*RAD,pitch=preset.pitch*RAD;
  const direction=phone.front.clone().multiplyScalar(Math.cos(yaw)*Math.cos(pitch))
    .addScaledVector(phone.right,Math.sin(yaw)*Math.cos(pitch)).addScaledVector(phone.up,Math.sin(pitch)).normalize();
  const cameraUp=phone.up.clone().addScaledVector(direction,-phone.up.dot(direction)).normalize()
    .applyAxisAngle(direction,preset.roll*RAD);
  const cameraRight=new THREE.Vector3().crossVectors(cameraUp,direction).normalize();
  const [u0,u1,v0,v1]=preset.region;
  const target=phone.centre.clone().addScaledVector(phone.right,(u0+u1)*.5*phone.width)
    .addScaledVector(phone.up,(v0+v1)*.5*phone.height);
  const tanV=Math.tan(camera.fov*RAD/2),tanH=tanV*safeRect.aspect;
  let distanceX=0,distanceY=0;
  for(const u of [u0,u1])for(const v of [v0,v1])for(const z of [-.5,.5]){
    const point=phone.centre.clone().addScaledVector(phone.right,u*phone.width)
      .addScaledVector(phone.up,v*phone.height).addScaledVector(phone.front,z*phone.depth).sub(target);
    const depth=point.dot(direction);
    distanceX=Math.max(distanceX,Math.abs(point.dot(cameraRight))/tanH+depth);
    distanceY=Math.max(distanceY,Math.abs(point.dot(cameraUp))/tanV+depth);
  }
  const diagonal=bounds.getSize(new THREE.Vector3()).length();
  // A middle-detail shot must remain a detail on a tall/narrow stage too;
  // fitting its full width there would accidentally turn it into a full phone.
  const fitDistance=preset.fitAxis==='height'?distanceY:Math.max(distanceX,distanceY);
  const distance=Math.max(fitDistance*preset.margin,diagonal*.035);
  camera.up.copy(cameraUp);camera.position.copy(target).addScaledVector(direction,distance);
  camera.near=Math.max(diagonal*.0005,distance-diagonal*1.5);
  camera.far=Math.max(distance+diagonal*3,diagonal*4);
  camera.lookAt(target);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
  return {target,direction,cameraUp,phone,distance,diagonal};
}

export function applyShotPreset({camera,controls,bounds,front,up,right,viewport={}},id='full') {
  if(!camera||!bounds||bounds.isEmpty())return null;
  const preset=getShotPreset(id);
  const damping=controls?.enableDamping;
  if(controls){controls.enableDamping=false;controls.update();}
  camera.fov=34;camera.zoom=1;
  const safeRect=configureCameraViewport(camera,viewport);
  const pose=poseCamera(camera,bounds,preset,{front,up,right},safeRect);
  if(controls){
    controls.target.copy(pose.target);
    controls.minDistance=Math.max(pose.diagonal*.02,.00001);
    controls.maxDistance=pose.diagonal*20;
    controls.update();controls.enableDamping=damping;
  }
  camera.updateMatrixWorld(true);
  return {id:preset.id,label:preset.label,description:preset.description,composition:{safeRect,region:[...preset.region],yaw:preset.yaw,pitch:preset.pitch,roll:preset.roll},camera:{position:camera.position.toArray(),target:pose.target.toArray(),up:camera.up.toArray(),fov:camera.fov,distance:pose.distance}};
}

const escaped=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[char]));

function roundedRectangle(width,height,radius,z,cx=0,cy=0) {
  const points=[];
  for(const [x,y,start] of [[width/2-radius,height/2-radius,0],[-width/2+radius,height/2-radius,90],[-width/2+radius,-height/2+radius,180],[width/2-radius,-height/2+radius,270]]){
    for(let i=0;i<=8;i++){const a=(start+i*90/8)*RAD;points.push(new THREE.Vector3(cx+x+radius*Math.cos(a),cy+y+radius*Math.sin(a),z));}
  }
  return points;
}

/** A neutral 3D phone diagram rendered by the exact same camera preset math. */
export function createShotThumbnail(presetValue,{width=200,height=148}={}) {
  const preset=getShotPreset(presetValue),camera=new THREE.PerspectiveCamera(34,width/height,.001,10);
  const bounds=new THREE.Box3(new THREE.Vector3(-.24,-.5,-.018),new THREE.Vector3(.24,.5,.018));
  const viewport={width,height};const safe=configureCameraViewport(camera,viewport);
  const pose=poseCamera(camera,bounds,preset,{},safe);
  const project=point=>{const p=point.clone().project(camera);return [(p.x+1)*width/2,(1-p.y)*height/2];};
  const path=points=>'M'+points.map(point=>project(point).map(v=>v.toFixed(2)).join(',')).join('L')+'Z';
  const outer=roundedRectangle(.48,1,.065,.018);
  const back=outer.map(point=>new THREE.Vector3(point.x,point.y,-.018));
  const screen=roundedRectangle(.447,.969,.054,.019);
  const sides=[];
  for(let i=0;i<outer.length;i++){
    const j=(i+1)%outer.length,a=outer[i],b=outer[j],edge=b.clone().sub(a);
    const normal=new THREE.Vector3(edge.y,-edge.x,0).normalize();
    if(normal.dot(pose.direction)<=0)continue;
    const face=[back[i],back[j],outer[j],outer[i]];
    const light=clamp(.45+normal.dot(new THREE.Vector3(-.5,.7,.5).normalize())*.25,.22,.82);
    const tone=Math.round(light*255);
    sides.push(`<path d="${path(face)}" fill="rgb(${tone},${tone+2},${tone+4})" stroke="#808991" stroke-width=".4"/>`);
  }
  const notch=roundedRectangle(.135,.026,.012,.020,0,.453);
  const bar=roundedRectangle(.135,.009,.004,.020,0,-.462);
  const frame=pose.direction.z>=0
    ? `${sides.join('')}<path d="${path(outer)}" fill="url(#rim)" stroke="#bac1c8" stroke-width="1.15"/><path d="${path(screen)}" fill="url(#screen)" stroke="#555d65" stroke-width=".7"/><path d="${path(notch)}" fill="#090b0e"/><path d="${path(bar)}" fill="#f7f9fa"/>`
    : `${sides.join('')}<path d="${path(back)}" fill="url(#rim)" stroke="#b7bfc6" stroke-width="1.1"/>`;
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><title>${escaped(preset.label)}</title><desc>${escaped(preset.description)}</desc><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#292e34"/><stop offset="1" stop-color="#12161b"/></linearGradient><linearGradient id="rim" x2=".8" y2="1"><stop stop-color="#d2d7dc"/><stop offset=".45" stop-color="#8e979f"/><stop offset="1" stop-color="#c3cbd2"/></linearGradient><linearGradient id="screen" x2=".75" y2="1"><stop stop-color="#a2a8ad"/><stop offset=".55" stop-color="#737a82"/><stop offset="1" stop-color="#4a535e"/></linearGradient><clipPath id="card"><rect width="${width}" height="${height}" rx="13"/></clipPath></defs><g clip-path="url(#card)"><rect width="${width}" height="${height}" fill="url(#bg)"/>${frame}</g></svg>`;
  return 'data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(svg);
}
