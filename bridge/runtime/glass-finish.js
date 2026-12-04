import * as THREE from 'three';
import {DEFAULT_LIGHTING,normalizeLighting,copyLighting} from './lighting-settings.js?v=ed95669565b7';

const SCREEN_ROUGHNESS=.025;
const COAT_ROUGHNESS=.012;
const MATERIAL_FIELDS=[
  'roughness','metalness','roughnessMap','clearcoat','clearcoatMap',
  'clearcoatRoughness','clearcoatRoughnessMap','clearcoatNormalMap',
  'normalScale','clearcoatNormalScale','ior','specularIntensity','specularColor',
  'envMapIntensity','transmission','sheen',
];

/** Reflection-only environment: these cards never enter the visible studio. */
export function createGlassReflectionScene(settings=DEFAULT_LIGHTING) {
  settings=normalizeLighting(settings);
  const scene=new THREE.Scene();scene.name='Sharp neutral glass reflections';
  scene.background=new THREE.Color('#0c0c0c');
  const room=new THREE.Mesh(new THREE.BoxGeometry(80,80,80),new THREE.MeshBasicMaterial({color:new THREE.Color(settings.ambient.color).multiplyScalar(settings.ambient.intensity),side:THREE.BackSide,toneMapped:false}));
  room.name='Neutral reflection room';scene.add(room);
  const names={key:'Long glass key strip',edge:'Fine glass edge strip',top:'Upper glass softbox',rear:'Rear glass rim strip'};
  const cards=settings.lights.filter(light=>light.kind==='reflection');
  for(const card of cards){
    const material=new THREE.MeshBasicMaterial({color:new THREE.Color(card.color).multiplyScalar(card.enabled?card.intensity:0),side:THREE.DoubleSide,toneMapped:false});
    const mesh=new THREE.Mesh(new THREE.PlaneGeometry(...card.size),material);mesh.name=names[card.id];mesh.userData.lightId=card.id;
    mesh.visible=card.enabled;mesh.position.fromArray(card.position);mesh.lookAt(...card.target);scene.add(mesh);
  }
  return {scene,dispose(){scene.traverse(object=>{object.geometry?.dispose();for(const material of Array.isArray(object.material)?object.material:[object.material])material?.dispose();});scene.clear();}};
}

function sourceKind(material,screen=false) {
  if(screen)return 'screen';
  if(!material?.isMeshStandardMaterial)return 'untouched';
  // Use authored PBR semantics rather than obfuscated node/material names.
  // Uncoated dielectric rubber, speakers and paint remain unmodified.
  if(Number(material.metalness)>=.5)return 'metal';
  if(material.isMeshPhysicalMaterial&&(material.transmission>0||material.clearcoat>=.18))return 'glass';
  return 'untouched';
}

function materialsOf(root,visit) {
  root?.traverse?.(object=>{
    if(!object.isMesh)return;
    for(const material of Array.isArray(object.material)?object.material:[object.material])if(material)visit(material,object);
  });
}

/**
 * A smooth cover-glass layer, with a separately polished metallic chassis.
 * Shader hooks are untouched, so Duo folding and custom look grading survive.
 * Call after bindScreens() with that binding's exact mesh objects.
 */
export function createGlassFinish({scene,renderer,environment=true,pmremSize=512}={}) {
  if(!scene?.isScene)throw new TypeError('Glass finish requires a Three.js Scene');
  const previousEnvironment=scene.environment;
  const records=new WeakMap(),materials=new Set();
  let disposed=false,target=null,environmentError=null,environmentSize=null;
  let environmentMode='existing-environment';
  const counts={screen:0,glass:0,metal:0,unsupportedScreen:0};
  let lighting=copyLighting(DEFAULT_LIGHTING),lightingTimer=null,lightingPending=false,lightingRevision=0;
  const lightingListeners=new Set();
  const reflectionKey=value=>JSON.stringify({ambient:value.ambient,lights:value.lights.filter(light=>light.kind==='reflection')});
  function lightingSnapshot(){return {settings:copyLighting(lighting),pending:lightingPending,error:environmentError,mode:environmentMode,revision:lightingRevision};}
  function emitLighting(){if(!disposed)for(const listener of lightingListeners){try{listener(lightingSnapshot());}catch(error){console.error('Reflection observer failed',error);}}}
  function rebuildEnvironment(){
    if(lightingTimer!==null){clearTimeout(lightingTimer);lightingTimer=null;}
    if(disposed)return lightingSnapshot();
    lightingPending=false;
    if(!environment||!renderer?.isWebGLRenderer){emitLighting();return lightingSnapshot();}
    let source,generator;
    let nextTarget=null;
    try{
      source=createGlassReflectionScene(lighting);generator=new THREE.PMREMGenerator(renderer);
      const size=[256,512,1024].includes(pmremSize)?pmremSize:512;
      nextTarget=generator.fromScene(source.scene,0,.1,100,{size});
      environmentSize=size;
      nextTarget.texture.name='Neutral sharp-strip glass reflections';
      const prior=target;target=nextTarget;scene.environment=target.texture;prior?.dispose();
      environmentMode='sharp-strip-softboxes';environmentError=null;lightingRevision++;
    }catch(error){
      nextTarget?.dispose();
      // Keep the last valid map when an edit cannot be compiled.
      scene.environment=target?.texture||previousEnvironment;
      environmentError=error?.message||String(error);
    }finally{generator?.dispose();source?.dispose();}
    emitLighting();return lightingSnapshot();
  }
  function configureLighting(patch){
    if(disposed)return lightingSnapshot();
    const next=normalizeLighting(patch,lighting),changed=reflectionKey(next)!==reflectionKey(lighting);lighting=next;
    if(changed&&environment&&renderer?.isWebGLRenderer){
      lightingPending=true;
      if(lightingTimer!==null)clearTimeout(lightingTimer);
      lightingTimer=setTimeout(rebuildEnvironment,140);
    }
    emitLighting();return lightingSnapshot();
  }
  rebuildEnvironment();

  function remember(material,kind) {
    let record=records.get(material);
    if(record){
      if(kind==='screen'&&record.kind!=='screen'){counts[record.kind]--;record.kind='screen';counts.screen++;}
      return record;
    }
    const values={};
    for(const field of MATERIAL_FIELDS)if(field in material){const value=material[field];values[field]=value?.clone&&!value.isTexture?value.clone():value;}
    record={kind,values};records.set(material,record);materials.add(material);counts[kind]++;
    material.addEventListener?.('dispose',onDisposed);return record;
  }
  function forget(material,{restore=false}={}) {
    const record=records.get(material);if(!record)return material;
    records.delete(material);materials.delete(material);counts[record.kind]--;
    material.removeEventListener?.('dispose',onDisposed);
    if(restore){
      for(const [field,value] of Object.entries(record.values)){
        if(value?.isColor||value?.isVector2)material[field]?.copy(value);else material[field]=value;
      }
      material.needsUpdate=true;
    }
    return material;
  }
  function onDisposed(event){forget(event.target);}

  function tuneScreenMaterial(material) {
    if(disposed||!material)return material;
    if(!material.isMeshPhysicalMaterial)return upgradeScreenMaterial(material);
    remember(material,'screen');
    material.roughness=SCREEN_ROUGHNESS;material.roughnessMap=null;material.metalness=0;
    material.clearcoat=1;material.clearcoatMap=null;
    material.clearcoatRoughness=COAT_ROUGHNESS;material.clearcoatRoughnessMap=null;
    material.clearcoatNormalMap=null;material.clearcoatNormalScale?.set(0,0);
    // The exact screen is optically smooth; retain its original maps for
    // restoration but do not let micro-normal noise turn the glass frosted.
    material.normalScale?.set(0,0);
    material.ior=1.52;material.specularIntensity=1;material.specularColor?.set(0xffffff);
    material.sheen=0;material.transmission=0;material.envMapIntensity=1.15;
    material.needsUpdate=true;return material;
  }

  /** Upgrade before the look controller attaches, then dispose the old Basic. */
  function upgradeScreenMaterial(source) {
    if(disposed||!source)return source;
    if(source.isMeshPhysicalMaterial)return tuneScreenMaterial(source);
    const material=new THREE.MeshPhysicalMaterial();
    if(source.isMeshStandardMaterial){
      // Physical.copy expects Physical-only fields. Copy the Standard subset
      // explicitly, preserving source images and the original material name.
      THREE.MeshStandardMaterial.prototype.copy.call(material,source);
      material.defines={STANDARD:'',PHYSICAL:''};
    }else{
      material.name=source.name;
      material.map=source.map||null;
      material.color.set(0x000000);
      material.emissive.copy(source.color?.isColor?source.color:new THREE.Color(0xffffff));
      material.emissiveMap=source.map||null;material.emissiveIntensity=1;
      for(const field of ['side','transparent','opacity','alphaMap','alphaTest','depthWrite','depthTest','colorWrite','polygonOffset','polygonOffsetFactor','polygonOffsetUnits','blending','premultipliedAlpha','visible','vertexColors','fog'])if(field in source)material[field]=source[field];
      material.userData={...source.userData};
    }
    material.name=source.name;
    // Match the native emissive display material's physical reflection pass.
    material.toneMapped=true;
    material.onBeforeCompile=source.onBeforeCompile;
    material.customProgramCacheKey=source.customProgramCacheKey;
    material.userData={...material.userData,glassFinish:'smooth-cover-glass'};
    return tuneScreenMaterial(material);
  }

  function attachMaterial(material,{screen=false,kind}={}) {
    if(disposed||!material)return material;
    const profile=kind||sourceKind(material,screen);
    if(profile==='screen')return tuneScreenMaterial(material);
    if(profile==='untouched'||!material.isMeshStandardMaterial)return material;
    remember(material,profile);
    if(profile==='metal'){
      // Keep the chassis metallic and its authored colour/normal details.
      material.roughness=Math.min(Number.isFinite(material.roughness)?material.roughness:.12,.12);
      material.envMapIntensity=1.1;
      if(material.isMeshPhysicalMaterial&&material.clearcoat>0){material.clearcoatRoughness=Math.min(material.clearcoatRoughness,.035);material.clearcoatRoughnessMap=null;}
    }else{
      // A glass coating over painted backing stays opaque. Authored lens
      // transmission is retained; no see-through whole phone is introduced.
      material.roughness=Math.min(Number.isFinite(material.roughness)?material.roughness:.12,.12);
      material.clearcoat=Math.max(material.clearcoat,.9);material.clearcoatMap=null;
      material.clearcoatRoughness=COAT_ROUGHNESS;material.clearcoatRoughnessMap=null;
      material.clearcoatNormalMap=null;material.clearcoatNormalScale?.set(0,0);
      material.specularIntensity=1;material.ior=1.52;material.envMapIntensity=1.1;
    }
    material.needsUpdate=true;return material;
  }
  function attach(root,{screenObjects=new Set()}={}) {
    const screens=screenObjects instanceof Set?screenObjects:new Set(screenObjects||[]);
    materialsOf(root,(material,object)=>{
      const screen=screens.has(object)||!!object.userData?.screenBinding;
      if(screen&&!material.isMeshPhysicalMaterial){
        // Do not replace an original binding behind the viewer's material-slot
        // inventory. Such sources can be explicitly upgraded before binding.
        remember(material,'unsupportedScreen');return;
      }
      attachMaterial(material,{screen});
    });
    return root;
  }
  function detach(root){materialsOf(root,material=>forget(material,{restore:true}));return root;}
  function snapshot(){return {available:!disposed,finish:'glossy-glass',screenRoughness:SCREEN_ROUGHNESS,clearcoatRoughness:COAT_ROUGHNESS,counts:{...counts},attachedMaterials:materials.size,environment:environmentMode,pmremSize:target?environmentSize:null,environmentBlurSigma:0,environmentError,lighting:lightingSnapshot(),visibleBackgroundUnchanged:true};}
  return {attach,attachMaterial,tuneScreenMaterial,upgradeScreenMaterial,detach,snapshot,
    configureLighting,lightingSnapshot,flushLighting:()=>lightingPending?rebuildEnvironment():lightingSnapshot(),
    subscribeLighting(listener){lightingListeners.add(listener);return ()=>lightingListeners.delete(listener);},
    dispose(){if(disposed)return;if(lightingTimer!==null)clearTimeout(lightingTimer);lightingListeners.clear();for(const material of [...materials])forget(material,{restore:true});if(target){if(scene.environment===target.texture)scene.environment=previousEnvironment;target.dispose();target=null;}disposed=true;},
  };
}
