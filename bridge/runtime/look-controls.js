// The phone is graded after its normal material output. The scene's solid
// studio background is never passed through this material-only shader hook.
export const DEFAULT_LOOK = Object.freeze({exposure:1.15,contrast:1,saturation:1,warmth:0});

export const LOOK_FIELDS = Object.freeze([
  {key:'exposure',label:'曝光',min:.4,max:2.5,step:.01,defaultValue:DEFAULT_LOOK.exposure},
  {key:'contrast',label:'对比度',min:.5,max:1.5,step:.01,defaultValue:DEFAULT_LOOK.contrast},
  {key:'saturation',label:'饱和度',min:0,max:1.6,step:.01,defaultValue:DEFAULT_LOOK.saturation},
  {key:'warmth',label:'冷暖',min:-1,max:1,step:.01,defaultValue:DEFAULT_LOOK.warmth},
].map(field=>Object.freeze(field)));

const PROGRAM_KEY = 'custom-shot-model-look-v1';
const SHADER_MARKER = '// custom-shot-model-look-v1';
const COLOURSPACE_CHUNK = '#include <colorspace_fragment>';
const DECLARATIONS = `
${SHADER_MARKER}
uniform float customShotContrast;
uniform float customShotSaturation;
uniform float customShotWarmth;
uniform float customShotUnlitExposure;
vec3 applyCustomShotLook(vec3 colour) {
  // Keep the default bit-for-bit unchanged, including HDR values produced by
  // a user-supplied material. Non-default looks are display-referred grades.
  if (customShotContrast == 1.0 && customShotSaturation == 1.0 &&
      customShotWarmth == 0.0 && customShotUnlitExposure == 1.0) return colour;
  colour *= customShotUnlitExposure;
  colour = (colour - vec3(0.5)) * customShotContrast + vec3(0.5);
  float luma = dot(colour, vec3(0.2126, 0.7152, 0.0722));
  colour = mix(vec3(luma), colour, customShotSaturation);
  // A restrained red/blue balance gives a warm/cool feel without adding a
  // coloured light to the scene or contaminating the chroma-key backdrop.
  colour *= vec3(1.0 + 0.12 * customShotWarmth,
                 1.0 + 0.025 * customShotWarmth,
                 1.0 - 0.12 * customShotWarmth);
  return clamp(colour, 0.0, 1.0);
}
`;
const GRADE = '\n  gl_FragColor.rgb = applyCustomShotLook(gl_FragColor.rgb);';

function finite(value,fallback) {
  if(value===null||value===undefined||value===''||typeof value==='boolean')return fallback;
  const number=Number(value);return Number.isFinite(number)?number:fallback;
}

/** Normalise UI/imported values without accepting executable material data. */
export function normalizeLook(value={},base=DEFAULT_LOOK) {
  const input=value&&typeof value==='object'?value:{};
  const result={};
  for(const field of LOOK_FIELDS){
    const fallback=finite(base?.[field.key],field.defaultValue);
    result[field.key]=Math.max(field.min,Math.min(field.max,finite(input[field.key],fallback)));
  }
  return result;
}

function normalMaterials(root,visit) {
  root?.traverse?.(object=>{
    for(const material of Array.isArray(object.material)?object.material:[object.material]) {
      if(material)visit(material);
    }
  });
}

function supported(material) {
  return !!material?.isMaterial && !material.isShaderMaterial && !material.isRawShaderMaterial
    && !material.isMeshDepthMaterial && !material.isMeshDistanceMaterial;
}

/**
 * Attach after geometry-specific onBeforeCompile hooks (including Duo's fold).
 * Attach again to each newly created screen replacement material. detach(root)
 * can run before model disposal; a material's own dispose event also removes
 * its record so old phone models cannot accumulate inside this controller.
 */
export function createLookController({renderer,onState=()=>{},initial=DEFAULT_LOOK}={}) {
  let state=normalizeLook(initial),disposed=false;
  const oldExposure=Number(renderer?.toneMappingExposure);
  const records=new WeakMap(),materials=new Set();
  const uniforms={
    contrast:{value:state.contrast},
    saturation:{value:state.saturation},
    warmth:{value:state.warmth},
  };

  function snapshot(){return {...state};}
  function emit(){if(!disposed)onState(snapshot());}
  function unlitExposure(material){return material.toneMapped===false?state.exposure/DEFAULT_LOOK.exposure:1;}

  function detachMaterial(material,{needsUpdate=true}={}) {
    const record=records.get(material);
    if(!record)return material;
    records.delete(material);materials.delete(material);
    material.removeEventListener?.('dispose',onMaterialDispose);
    let restored=false;
    if(material.onBeforeCompile===record.hook){material.onBeforeCompile=record.previousHook;restored=true;}
    if(material.customProgramCacheKey===record.cacheKey){material.customProgramCacheKey=record.previousCacheKey;restored=true;}
    if(needsUpdate&&restored)material.needsUpdate=true;
    return material;
  }
  function onMaterialDispose(event){detachMaterial(event.target,{needsUpdate:false});}

  function attachMaterial(material) {
    if(disposed||!supported(material)||records.has(material))return material;
    const record={
      previousHook:material.onBeforeCompile,
      previousCacheKey:material.customProgramCacheKey,
      unlitExposure:{value:unlitExposure(material)},
      hook:null,cacheKey:null,
    };
    record.hook=function(shader,activeRenderer) {
      record.previousHook?.call(this,shader,activeRenderer);
      if(typeof shader.fragmentShader!=='string'||shader.fragmentShader.includes(SHADER_MARKER))return;
      // Every supported Three built-in colour material emits this chunk. A
      // geometry hook is free to change vertex code while retaining this pass.
      if(!shader.fragmentShader.includes(COLOURSPACE_CHUNK))return;
      shader.uniforms ||= {};
      shader.uniforms.customShotContrast=uniforms.contrast;
      shader.uniforms.customShotSaturation=uniforms.saturation;
      shader.uniforms.customShotWarmth=uniforms.warmth;
      shader.uniforms.customShotUnlitExposure=record.unlitExposure;
      shader.fragmentShader=DECLARATIONS+shader.fragmentShader.replace(COLOURSPACE_CHUNK,COLOURSPACE_CHUNK+GRADE);
    };
    record.cacheKey=function() {
      // Three's default key reads this.onBeforeCompile.toString(). Supply the
      // original hook to it instead of letting every chained material inherit
      // our same wrapper identity. Custom keys still see all other properties.
      const context=Object.create(this);
      Object.defineProperty(context,'onBeforeCompile',{value:record.previousHook});
      const original=record.previousCacheKey?.call(context)??record.previousHook?.toString()??'';
      return String(original)+'|'+PROGRAM_KEY;
    };
    records.set(material,record);materials.add(material);
    material.onBeforeCompile=record.hook;
    material.customProgramCacheKey=record.cacheKey;
    material.addEventListener?.('dispose',onMaterialDispose);
    material.needsUpdate=true;
    return material;
  }

  function attach(root){if(!disposed)normalMaterials(root,attachMaterial);return root;}
  function detach(root){normalMaterials(root,detachMaterial);return root;}
  function set(value={}) {
    if(disposed)return snapshot();
    state=normalizeLook(value,state);
    uniforms.contrast.value=state.contrast;
    uniforms.saturation.value=state.saturation;
    uniforms.warmth.value=state.warmth;
    if(renderer)renderer.toneMappingExposure=state.exposure;
    for(const material of materials){
      const record=records.get(material);
      if(record)record.unlitExposure.value=unlitExposure(material);
    }
    emit();return snapshot();
  }
  function reset(){return set(DEFAULT_LOOK);}
  function diagnostics(){return {available:!disposed,attachedMaterials:materials.size,modelOnly:true,backgroundGraded:false,gradingSpace:'display-referred',shaderKey:PROGRAM_KEY};}
  set(state);
  return {set,snapshot,reset,attach,attachMaterial,detach,detachMaterial,diagnostics,
    dispose(){
      if(disposed)return;
      // Copy because detach removes entries and their disposal listeners.
      for(const material of [...materials])detachMaterial(material);
      if(renderer&&Number.isFinite(oldExposure)&&renderer.toneMappingExposure===state.exposure)renderer.toneMappingExposure=oldExposure;
      disposed=true;
    },
  };
}
