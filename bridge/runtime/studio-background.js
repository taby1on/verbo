import * as THREE from 'three';

// Keep the key colour independent of the reflection environment and lights.
// A Three.js Color background clears the framebuffer directly, so ACES applied
// to the phone does not turn white/grey/green into a different backdrop colour.
export const STUDIO_BACKGROUNDS = Object.freeze([
  Object.freeze({id:'black',label:'黑色',color:'#000000',swatch:'#000000',uiTone:'light'}),
  Object.freeze({id:'white',label:'白色',color:'#ffffff',swatch:'#ffffff',uiTone:'dark'}),
  Object.freeze({id:'gray',label:'灰色',color:'#808080',swatch:'#808080',uiTone:'light'}),
  Object.freeze({id:'green',label:'绿幕',color:'#00ff00',swatch:'#00ff00',uiTone:'dark'}),
]);

const PRESETS = new Map(STUDIO_BACKGROUNDS.map(preset=>[preset.id,preset]));
const ALIASES = Object.freeze({grey:'gray',greenscreen:'green','green-screen':'green'});

function axis(value,fallback) {
  const result=value?.isVector3?value.clone():Array.isArray(value)?new THREE.Vector3(...value):fallback.clone();
  return Number.isFinite(result.lengthSq())&&result.lengthSq()>1e-10?result.normalize():fallback.clone();
}

function boundedNumber(value,fallback,min,max) {
  if(typeof value!=='number'&&(typeof value!=='string'||!value.trim()))return fallback;
  const number=Number(value);
  return Number.isFinite(number)?THREE.MathUtils.clamp(number,min,max):fallback;
}

function lightVector(value,fallback) {
  if(!Array.isArray(value)||value.length!==3)return [...fallback];
  return value.map((component,index)=>boundedNumber(component,fallback[index],-20,20));
}

function lightColor(value,fallback) {
  return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():fallback;
}

/**
 * The rig persists across phone changes. Call update() after a model is fitted.
 * There is deliberately no floor geometry: every empty pixel sees one colour,
 * including overhead/low-angle camera presets and a moving Duo hinge.
 */
export function createStudioBackground({scene,renderer,onState=()=>{},initial='gray'}={}) {
  if(!scene?.isScene)throw new TypeError('Studio background requires a Three.js Scene');
  const previous={
    background:scene.background,
    fog:scene.fog,
    environmentIntensity:scene.environmentIntensity,
    clearColor:renderer?.getClearColor?.(new THREE.Color())||null,
    clearAlpha:renderer?.getClearAlpha?.()??1,
  };
  const background=new THREE.Color();
  const rig=new THREE.Group();rig.name='NeutralStudioLighting';
  const hemisphere=new THREE.HemisphereLight(0xffffff,0x9198a1,.65);
  hemisphere.name='Studio soft ambient';
  const key=new THREE.DirectionalLight(0xffffff,2.6);key.name='Studio key';
  const fill=new THREE.DirectionalLight(0xffffff,1.0);fill.name='Studio fill';
  const rim=new THREE.DirectionalLight(0xffffff,3.0);rim.name='Studio rim';
  for(const light of [key,fill,rim]){
    light.castShadow=false;
    rig.add(light,light.target);
  }
  rig.add(hemisphere);scene.add(rig);
  const centre=new THREE.Vector3(),size=new THREE.Vector3();
  const forward=new THREE.Vector3(0,0,1),vertical=new THREE.Vector3(0,1,0),horizontal=new THREE.Vector3(1,0,0);
  const direction=new THREE.Vector3();
  const lightObjects=new Map([['ambient',hemisphere],['keyLight',key],['fillLight',fill],['rimLight',rim]]);
  const lighting={environmentIntensity:1.05,lights:[
    {id:'ambient',label:'环境柔光',kind:'hemisphere',enabled:true,intensity:.65,color:'#ffffff',groundColor:'#9198a1',position:[0,1,0],target:[0,0,0]},
    {id:'keyLight',label:'主光',kind:'directional',enabled:true,intensity:2.6,color:'#ffffff',position:[-1.7,2.1,2.6],target:[0,0,0]},
    {id:'fillLight',label:'补光',kind:'directional',enabled:true,intensity:1,color:'#ffffff',position:[2,.45,1.8],target:[0,0,0]},
    {id:'rimLight',label:'轮廓光',kind:'directional',enabled:true,intensity:3,color:'#ffffff',position:[1.5,1.4,-2.2],target:[0,0,0]},
  ]};
  let current=null,disposed=false,modelScale=1;

  function lightingSnapshot() {
    return {environmentIntensity:lighting.environmentIntensity,lights:lighting.lights.map(light=>({...light,position:[...light.position],target:[...light.target]}))};
  }
  function applyLighting() {
    if(disposed)return;
    const place=(target,position)=>target.copy(centre)
      .addScaledVector(horizontal,position[0]*modelScale)
      .addScaledVector(vertical,position[1]*modelScale)
      .addScaledVector(forward,position[2]*modelScale);
    for(const config of lighting.lights){
      const light=lightObjects.get(config.id);
      light.visible=config.enabled;light.intensity=config.enabled?config.intensity:0;
      light.color.set(config.color);
      if(config.kind==='hemisphere'){
        light.groundColor.set(config.groundColor);
        direction.set(0,0,0)
          .addScaledVector(horizontal,config.position[0])
          .addScaledVector(vertical,config.position[1])
          .addScaledVector(forward,config.position[2]);
        light.position.copy(direction.lengthSq()>1e-10?direction.normalize():vertical);
      }else{
        place(light.position,config.position);place(light.target.position,config.target);
      }
    }
    scene.environmentIntensity=lighting.environmentIntensity;
    rig.updateMatrixWorld(true);
  }
  function configureLighting(value={}) {
    if(disposed)return lightingSnapshot();
    if(!value||typeof value!=='object')return lightingSnapshot();
    lighting.environmentIntensity=boundedNumber(value.environmentIntensity,lighting.environmentIntensity,0,20);
    if(Array.isArray(value.lights))for(const input of value.lights){
      if(!input||typeof input!=='object')continue;
      const config=lighting.lights.find(light=>light.id===input.id);
      if(!config)continue;
      if(typeof input.enabled==='boolean')config.enabled=input.enabled;
      config.intensity=boundedNumber(input.intensity,config.intensity,0,20);
      config.color=lightColor(input.color,config.color);
      config.position=lightVector(input.position,config.position);
      config.target=lightVector(input.target,config.target);
      if(config.kind==='hemisphere')config.groundColor=lightColor(input.groundColor,config.groundColor);
    }
    applyLighting();onState(snapshot());return lightingSnapshot();
  }

  function snapshot() {
    return Object.freeze({
      available:!disposed,
      id:current?.id||null,label:current?.label||null,
      color:current?'#'+background.getHexString():null,swatch:current?'#'+background.getHexString():null,
      rgb:current?Object.freeze(background.getHexString().match(/../g).map(channel=>parseInt(channel,16))):null,
      uiTone:current?.uiTone||'dark',
      uniform:true,floor:false,horizon:false,greenSpill:false,
      lighting:'neutral-studio',environmentIntensity:scene.environmentIntensity,
      modelScale,
    });
  }
  function update({bounds,front,up,right}={}) {
    if(disposed)return snapshot();
    if(bounds&&!bounds.isEmpty()){
      bounds.getCenter(centre);bounds.getSize(size);
      modelScale=Math.max(size.length(),1e-5);
    }
    if(front!==undefined)forward.copy(axis(front,forward));
    if(up!==undefined)vertical.copy(axis(up,vertical));
    if(right!==undefined)horizontal.copy(axis(right,horizontal));
    applyLighting();
    return snapshot();
  }
  function setColor(color,id=current?.id||'gray') {
    if(disposed)return snapshot();
    const normalized=ALIASES[id]||id;
    const preset=PRESETS.get(normalized);
    if(!preset)throw new RangeError(`Unknown studio background: ${id}`);
    if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw new TypeError('摄影棚背景需要有效的颜色');
    current=preset;
    // CSS-style hex strings are interpreted as sRGB by Three's Color API.
    background.set(color);
    scene.background=background;scene.fog=null;
    // A neutral reflection setup gives the device readable edges on black,
    // while a green backing never tints a metal bezel or a screen replacement.
    renderer?.setClearColor?.(background,1);
    const state=snapshot();onState(state);return state;
  }
  function set(id) {const preset=PRESETS.get(ALIASES[id]||id);if(!preset)throw new RangeError(`Unknown studio background: ${id}`);return setColor(preset.color,preset.id);}
  update();set(initial);
  return {
    set,setColor,update,snapshot,configureLighting,lightingSnapshot,
    dispose(){
      if(disposed)return;
      disposed=true;scene.remove(rig);
      for(const light of [hemisphere,key,fill,rim])light.dispose?.();
      rig.clear();
      if(scene.background===background)scene.background=previous.background;
      if(scene.fog===null)scene.fog=previous.fog;
      scene.environmentIntensity=previous.environmentIntensity;
      if(previous.clearColor)renderer?.setClearColor?.(previous.clearColor,previous.clearAlpha);
    },
  };
}
