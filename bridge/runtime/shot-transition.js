import * as THREE from 'three';

export const DEFAULT_TRANSITION_BEZIER = Object.freeze([.4,0,.2,1]);
export const TRANSITION_EASES = Object.freeze([
  {id:'cubic-bezier',label:'自定义曲线'},
  {id:'power3.inOut',label:'柔和'},
  {id:'sine.inOut',label:'轻柔'},
  {id:'expo.inOut',label:'利落'},
  {id:'none',label:'匀速'},
].map(value=>Object.freeze(value)));

const LOOK_DEFAULTS={exposure:1.15,contrast:1,saturation:1,warmth:0};
const COLOURS={black:'#000000',white:'#ffffff',gray:'#808080',green:'#00ff00'};
const EASE_IDS=new Set([...TRANSITION_EASES.map(e=>e.id),'smooth']);
const clamp=value=>Math.max(0,Math.min(1,Number.isFinite(Number(value))?Number(value):0));
const clone=value=>JSON.parse(JSON.stringify(value));
const scalar=(value,fallback,min=-Infinity,max=Infinity)=>{
  const result=value===undefined?fallback:value;
  if(typeof result!=='number'||!Number.isFinite(result)||result<min||result>max)throw new TypeError('无效的镜头过渡参数');
  return result;
};
const vector=value=>{
  if(!Array.isArray(value)||value.length!==3||!value.every(n=>typeof n==='number'&&Number.isFinite(n)))throw new TypeError('镜头坐标需要三个有限数值');
  return new THREE.Vector3(...value);
};

function validatedBezier(value=DEFAULT_TRANSITION_BEZIER) {
  if(!Array.isArray(value)||value.length!==4||!value.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1))throw new TypeError('曲线控制点需要四个 0–1 之间的数值');
  return [...value];
}

/** Invert Bezier x before reading y; the raw progress always means time. */
export function evaluateTransitionEase(progress,{ease='cubic-bezier',bezier=DEFAULT_TRANSITION_BEZIER}={}) {
  const p=clamp(progress);
  if(p===0||p===1)return p;
  if(ease==='none'||ease==='linear')return p;
  if(ease==='smooth')return p*p*(3-2*p);
  if(ease==='power3.inOut')return p<.5?8*p**4:1-((-2*p+2)**4)/2;
  if(ease==='sine.inOut')return -(Math.cos(Math.PI*p)-1)/2;
  if(ease==='expo.inOut')return p<.5?2**(20*p-10)/2:(2-2**(-20*p+10))/2;
  if(ease!=='cubic-bezier'&&ease!=='custom')throw new RangeError('未知的动画曲线');
  const [x1,y1,x2,y2]=validatedBezier(bezier);
  const sample=(t,a,b)=>3*(1-t)**2*t*a+3*(1-t)*t*t*b+t*t*t;
  // Bisection stays well-conditioned for flat handles, including [0,*,0,*].
  let lo=0,hi=1,t=p;
  for(let i=0;i<30;i++){
    t=(lo+hi)/2;
    if(sample(t,x1,x2)<p)lo=t;else hi=t;
  }
  return clamp(sample((lo+hi)/2,y1,y2));
}

function background(value,fallback={id:'gray',color:'#808080'}) {
  if(value===undefined||value===null)return {...fallback};
  if(typeof value==='string') {
    if(COLOURS[value])return {id:value,color:COLOURS[value]};
    if(/^#[0-9a-f]{6}$/i.test(value))return {id:'transition',color:value.toLowerCase()};
    throw new TypeError('摄影棚背景颜色不正确');
  }
  const id=typeof value.id==='string'?value.id:'transition';
  const color=value.color??COLOURS[id];
  if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw new TypeError('摄影棚背景颜色不正确');
  return {id,color:color.toLowerCase()};
}

/** Whitelist state values instead of retaining caller-owned vectors/objects. */
export function normalizeTransitionState(value,fallback=null) {
  if(!value?.camera)throw new TypeError('镜头过渡需要有效的相机状态');
  const input=value.camera,position=vector(input.position),target=vector(input.target),up=vector(input.up);
  const direction=position.clone().sub(target);
  if(direction.length()<1e-8||up.length()<1e-8)throw new TypeError('镜头位置、目标和朝向不正确');
  // Preserve already-normalised endpoint values exactly across repeated captures.
  if(Math.abs(up.length()-1)>1e-12)up.normalize();direction.normalize();
  if(Math.abs(up.dot(direction))>.9999999)throw new TypeError('镜头朝向不能平行于视线');
  const look={};
  for(const key of Object.keys(LOOK_DEFAULTS))look[key]=scalar(value.look?.[key],fallback?.look?.[key]??LOOK_DEFAULTS[key]);
  let fold=value.foldProgress;
  // A regular phone or a custom preset with no hinge setting keeps the current
  // hinge pose. Missing hinge data must not accidentally fold a Duo to zero.
  if(fold===null||fold===undefined)fold=fallback?.foldProgress??null;
  if(fold!==null)fold=scalar(fold,0,0,1);
  return {
    camera:{position:position.toArray(),target:target.toArray(),up:up.toArray(),fov:scalar(input.fov,34,5,120),zoom:scalar(input.zoom,1,.05,20),aspect:scalar(input.aspect,1,.001,1000)},
    look,background:background(value.background,fallback?.background),foldProgress:fold,
  };
}

function cameraPair(a,b) {
  const targetA=vector(a.target),targetB=vector(b.target);
  const offsetA=vector(a.position).sub(targetA),offsetB=vector(b.position).sub(targetB);
  const radiusA=offsetA.length(),radiusB=offsetB.length(),directionA=offsetA.normalize(),directionB=offsetB.normalize();
  const upper=(source,direction)=>vector(source).addScaledVector(direction,-vector(source).dot(direction)).normalize();
  const upA=upper(a.up,directionA),upB=upper(b.up,directionB);
  const orbit=new THREE.Quaternion();
  if(directionA.dot(directionB)<-1+1e-9){
    // Pick the starting image's vertical for a deterministic half-orbit. The
    // usual front/back pair then swings around the device, never through it.
    orbit.setFromAxisAngle(upA,Math.PI);
    orbit.premultiply(new THREE.Quaternion().setFromUnitVectors(directionA.clone().negate(),directionB));
  } else orbit.setFromUnitVectors(directionA,directionB);
  const carriedUp=upA.clone().applyQuaternion(orbit).normalize();
  const roll=Math.atan2(directionB.dot(new THREE.Vector3().crossVectors(carriedUp,upB)),carriedUp.dot(upB));
  return {targetA,targetB,radiusA,radiusB,directionA,upA,orbit,roll,
    lensA:Math.tan(THREE.MathUtils.degToRad(a.fov)/2)/a.zoom,
    lensB:Math.tan(THREE.MathUtils.degToRad(b.fov)/2)/b.zoom,
  };
}

function createPair(from,to) {
  return {from,to,camera:cameraPair(from.camera,to.camera),colourA:new THREE.Color(from.background.color),colourB:new THREE.Color(to.background.color)};
}

function samplePair(pair,progress) {
  const p=clamp(progress),a=pair.from,b=pair.to;
  // Exact endpoints matter when a tween finishes, or a scrubber hits its ends.
  if(p===0)return clone(a);
  if(p===1)return clone(b);
  const info=pair.camera,rotation=new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(),info.orbit,p);
  const direction=info.directionA.clone().applyQuaternion(rotation).normalize();
  const target=info.targetA.clone().lerp(info.targetB,p);
  const radius=Math.exp(THREE.MathUtils.lerp(Math.log(info.radiusA),Math.log(info.radiusB),p));
  const position=target.clone().addScaledVector(direction,radius);
  const up=info.upA.clone().applyQuaternion(rotation).applyAxisAngle(direction,info.roll*p).normalize();
  const zoom=Math.exp(THREE.MathUtils.lerp(Math.log(a.camera.zoom),Math.log(b.camera.zoom),p));
  const lens=Math.exp(THREE.MathUtils.lerp(Math.log(info.lensA),Math.log(info.lensB),p));
  const fov=THREE.MathUtils.radToDeg(2*Math.atan(lens*zoom));
  const look={};for(const key of Object.keys(LOOK_DEFAULTS))look[key]=THREE.MathUtils.lerp(a.look[key],b.look[key],p);
  const colour=pair.colourA.clone().lerp(pair.colourB,p);
  return {
    camera:{position:position.toArray(),target:target.toArray(),up:up.toArray(),fov,zoom,aspect:THREE.MathUtils.lerp(a.camera.aspect,b.camera.aspect,p)},
    look,background:{id:a.background.color===b.background.color?a.background.id:'transition',color:'#'+colour.getHexString()},
    foldProgress:a.foldProgress===null?null:b.foldProgress===null?a.foldProgress:THREE.MathUtils.lerp(a.foldProgress,b.foldProgress,p),
  };
}

/** Pure evaluator used by tests and exporters; progress here is eased position. */
export function interpolateShotStates(from,to,progress) {
  const a=normalizeTransitionState(from),b=normalizeTransitionState(to,a);
  return samplePair(createPair(a,b),progress);
}

/**
 * One linear GSAP clock drives camera, hinge, look and studio colour. Manual
 * scrubbing and playback sample the same curve and therefore the same frames.
 */
export function createShotTransition({capture,apply,onState=()=>{},gsap=globalThis.gsap}={}) {
  const supported=typeof capture==='function'&&typeof apply==='function';
  const reducedQuery=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const phase={progress:0};
  let pair=null,timeline=null,disposed=false,active=false,playing=false,paused=false;
  let duration=1.6,ease='cubic-bezier',bezier=[...DEFAULT_TRANSITION_BEZIER],reducedMotion=!!reducedQuery?.matches;
  let fromLabel='当前画面',toLabel='',resolved=null,error=null;
  function snapshot(){return {
    available:supported&&!disposed,hasPair:!!pair,active,playing,paused,completed:!!pair&&phase.progress===1,
    progress:phase.progress,easedProgress:evaluateTransitionEase(phase.progress,{ease,bezier}),duration,ease,bezier:[...bezier],
    fromLabel,toLabel,reducedMotion,gsapAvailable:typeof gsap?.timeline==='function',error,
    resolved:resolved?clone(resolved):null,
  };}
  function emit(){if(!disposed)onState(snapshot());}
  function kill(){timeline?.kill();timeline=null;}
  function render(notify=true){
    if(disposed||!pair)return;
    const state=samplePair(pair,evaluateTransitionEase(phase.progress,{ease,bezier}));
    try{apply(state);resolved=state;error=null;}catch(cause){kill();playing=false;paused=false;active=false;error=cause?.message||String(cause);emit();throw cause;}
    if(notify)emit();
  }
  function finish(){
    if(disposed||!pair)return;
    kill();phase.progress=1;playing=false;paused=false;active=true;render();
  }
  function play(){
    if(disposed||!pair||playing)return;
    if(phase.progress>=1){phase.progress=0;render(false);}
    active=true;paused=false;
    if(reducedMotion||typeof gsap?.timeline!=='function'){finish();return;}
    kill();playing=true;
    timeline=gsap.timeline({paused:true,onUpdate(){render();},onComplete:finish});
    timeline.to(phase,{progress:1,duration:duration*(1-phase.progress),ease:'none'});
    timeline.play(0);emit();
  }
  function setTarget(targetState,{fromLabel:from='当前画面',toLabel:to='',autoplay=true}={}){
    if(disposed||!supported)return snapshot();
    // Build first: a rejected target should not discard a valid running tween.
    const a=normalizeTransitionState(capture()),b=normalizeTransitionState(targetState,a),next=createPair(a,b);
    kill();pair=next;phase.progress=0;active=true;playing=false;paused=false;
    fromLabel=String(from);toLabel=String(to);render(false);
    if(autoplay)play();else emit();return snapshot();
  }
  function pause(){if(disposed||!pair)return;kill();playing=false;paused=true;emit();}
  function seek(progress){if(disposed||!pair)return;kill();phase.progress=clamp(progress);active=true;playing=false;paused=phase.progress<1;render();}
  function stop(){if(disposed)return;kill();active=false;playing=false;paused=false;emit();}
  function replay(){if(disposed||!pair)return;kill();playing=false;phase.progress=0;active=true;render(false);play();}
  function configure(options={}){
    if(disposed)return snapshot();
    const nextDuration=options.duration===undefined?duration:scalar(options.duration,1.6,.2,10);
    const nextEase=options.ease==='linear'?'none':options.ease==='custom'?'cubic-bezier':options.ease??ease;
    if(!EASE_IDS.has(nextEase))throw new RangeError('未知的动画曲线');
    const nextBezier=options.bezier===undefined?bezier:validatedBezier(options.bezier);
    const resume=playing;kill();playing=false;
    duration=nextDuration;ease=nextEase;bezier=[...nextBezier];
    if(pair&&active)render(false);
    if(resume&&phase.progress<1)play();else emit();return snapshot();
  }
  function onReducedMotion(event){reducedMotion=event.matches;if(reducedMotion&&playing)finish();else emit();}
  reducedQuery?.addEventListener('change',onReducedMotion);
  return {setTarget,seek,play,pause,replay,stop,configure,snapshot,
    refit(){if(!disposed&&active&&pair)render();},
    togglePlayback(){if(playing)pause();else play();},
    dispose(){if(disposed)return;kill();active=false;playing=false;paused=false;reducedQuery?.removeEventListener('change',onReducedMotion);disposed=true;onState(snapshot());},
  };
}
