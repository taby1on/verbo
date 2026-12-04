import * as THREE from 'three';
import { USDLoader } from './duo-model/vendor/three/examples/jsm/loaders/USDLoader.js';

const EASES = new Set(['power3.inOut', 'sine.inOut', 'expo.inOut', 'none']);
const FLEXIBLE = new Set(['JnJdTkxbQgUtLwU', 'xdyyaajWsatVNxN', 'UXtsBZYlaUvHoEh', 'MvKPXGSdYDVvSpk']);
const CARRIERS = new Set(['upTUAKvMVkPOMKq', 'SiftyleUEEZwLhF']);
const HINGE = 0.275454;
const HALF_WIDTH = 0.35;
const clamp = value => THREE.MathUtils.clamp(Number.isFinite(Number(value)) ? Number(value) : 0, 0, 1);
const boxSnapshot = box => box && !box.isEmpty() ? {min:box.min.toArray(),max:box.max.toArray(),size:box.getSize(new THREE.Vector3()).toArray()} : null;

// Preserved from the user's September Duo project. Coordinates are centimetres;
// the scene's fixed 0.01 scale converts the model into the library's metres.
const foldShader = `
uniform float foldAngle;
vec2 rotateHinge(vec2 p) {
  float c = cos(foldAngle), s = sin(foldAngle);
  p.y -= 0.275454;
  return vec2(c * p.x + s * p.y, -s * p.x + c * p.y + 0.275454);
}
#ifdef FLEXIBLE_SCREEN
vec4 bendStrip(vec3 p) {
  float halfWidth = 0.35;
  if (p.x >= halfWidth) return vec4(p.x, p.z, 1.0, 0.0);
  if (p.x <= -halfWidth) return vec4(rotateHinge(p.xz), cos(foldAngle), -sin(foldAngle));
  float t = (p.x + halfWidth) / (2.0 * halfWidth);
  float t2 = t*t, t3 = t2*t;
  vec2 a = rotateHinge(vec2(-halfWidth, p.z));
  vec2 b = vec2(halfWidth, p.z);
  vec2 ta = 2.0 * halfWidth * vec2(cos(foldAngle), -sin(foldAngle));
  vec2 tb = vec2(2.0 * halfWidth, 0.0);
  vec2 point = (2.0*t3-3.0*t2+1.0)*a + (t3-2.0*t2+t)*ta + (-2.0*t3+3.0*t2)*b + (t3-t2)*tb;
  vec2 tangent = normalize((6.0*t2-6.0*t)*a + (3.0*t2-4.0*t+1.0)*ta + (-6.0*t2+6.0*t)*b + (3.0*t2-2.0*t)*tb);
  return vec4(point, tangent);
}
#endif
`;

function patchFoldMaterial(material, {moving, flexible, bend}) {
  if (!moving && !flexible) return material;
  material.onBeforeCompile = shader => {
    shader.uniforms.foldAngle = bend;
    shader.vertexShader = `${flexible ? '#define FLEXIBLE_SCREEN\n' : ''}${foldShader}\n${shader.vertexShader}`;
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', flexible ? `
      vec4 folded = bendStrip(position);
      vec3 transformed = vec3(folded.x, position.y, folded.y);
    ` : `
      vec2 folded = rotateHinge(position.xz);
      vec3 transformed = vec3(folded.x, position.y, folded.y);
    `);
    shader.vertexShader = shader.vertexShader.replace('#include <beginnormal_vertex>', `
      vec3 objectNormal = vec3(normal);
      ${flexible ? 'vec4 strip = bendStrip(position); float a = atan(-strip.w, strip.z);' : 'float a = foldAngle;'}
      objectNormal.x = cos(a) * normal.x + sin(a) * normal.z;
      objectNormal.z = -sin(a) * normal.x + cos(a) * normal.z;
    `);
  };
  material.customProgramCacheKey = () => `legacy-duo-${flexible ? 'flexible' : 'cover'}-v1`;
  material.needsUpdate = true;
  return material;
}

function transformedPoint(x, y, z, cosine, sine, moving, flexible, target) {
  if (!moving && !flexible) return target.set(x, y, z);
  if (!flexible || x <= -HALF_WIDTH) {
    return target.set(cosine*x+sine*(z-HINGE),y,-sine*x+cosine*(z-HINGE)+HINGE);
  }
  if (x >= HALF_WIDTH) return target.set(x, y, z);
  const t = (x + HALF_WIDTH)/(2*HALF_WIDTH), t2=t*t, t3=t2*t;
  const ax=-cosine*HALF_WIDTH+sine*(z-HINGE),az=sine*HALF_WIDTH+cosine*(z-HINGE)+HINGE,bx=HALF_WIDTH,bz=z;
  const h00=2*t3-3*t2+1, h10=t3-2*t2+t, h01=-2*t3+3*t2, h11=t3-t2;
  return target.set(
    h00*ax + h10*(2*HALF_WIDTH*cosine) + h01*bx + h11*(2*HALF_WIDTH),
    y,
    h00*az + h10*(-2*HALF_WIDTH*sine) + h01*bz,
  );
}

function createLegacyController(root, records, bend, counts, {onPose=()=>{},onState=()=>{},gsap=globalThis.gsap}={}) {
  const phase = {progress:1}, bounds = new THREE.Box3(), point = new THREE.Vector3();
  const localBounds = new THREE.Box3(), worldBounds = new THREE.Box3();
  const reducedQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let reducedMotion=!!reducedQuery?.matches, disposed=false, tween=null, playing=false, looping=false;
  let duration=2, ease='power3.inOut', direction=0, target=1, poseUpdates=0, motionBounds=null;

  function refreshBounds(notify=false) {
    root.updateWorldMatrix(true,true);
    const cosine=Math.cos(bend.value), sine=Math.sin(bend.value);
    bounds.makeEmpty();
    for (const record of records) {
      localBounds.makeEmpty();
      if (record.flexible) {
        const p=record.mesh.geometry.attributes.position;
        for (let i=0;i<p.count;i++) {
          transformedPoint(p.getX(i),p.getY(i),p.getZ(i),cosine,sine,record.moving,true,point);
          localBounds.expandByPoint(point);
        }
      } else {
        const b=record.box;
        for(const x of [b.min.x,b.max.x]) for(const y of [b.min.y,b.max.y]) for(const z of [b.min.z,b.max.z]) {
          transformedPoint(x,y,z,cosine,sine,record.moving,false,point);
          localBounds.expandByPoint(point);
        }
      }
      worldBounds.copy(localBounds).applyMatrix4(record.mesh.matrixWorld);
      bounds.union(worldBounds);
    }
    if(notify)onPose(bounds);
    return bounds;
  }
  function snapshot() {
    return {available:true,implementation:'legacy-shader',progress:phase.progress,angle:phase.progress*180,
      bendRadians:bend.value,playing,looping,ease,duration,poseUpdates,reducedMotion,
      gsapAvailable:typeof gsap?.to==='function',movingMeshCount:counts.moving,fixedMeshCount:counts.fixed,
      flexibleMeshCount:counts.flexible,sourceMeshCount:records.length,
      bounds:boxSnapshot(bounds),motionBounds:boxSnapshot(motionBounds)};
  }
  function emit(){if(!disposed)onState(snapshot());}
  function renderPose(notify=true) {
    phase.progress=clamp(phase.progress);
    bend.value=(1-phase.progress)*Math.PI;
    refreshBounds(notify);poseUpdates++;
    if(notify)emit();
  }
  function stop(notify=true){tween?.kill();tween=null;playing=false;looping=false;if(notify)emit();}
  function seek(progress){if(disposed)return;stop(false);phase.progress=clamp(progress);renderPose();}
  function runLeg(next,loop=false) {
    if(disposed)return;
    target=clamp(next);direction=target>phase.progress?1:-1;
    const distance=Math.abs(target-phase.progress);
    if(reducedMotion||typeof gsap?.to!=='function'||distance<1e-6) {
      playing=false;looping=false;phase.progress=target;renderPose();return;
    }
    playing=true;looping=loop;
    tween=gsap.to(phase,{progress:target,duration:Math.max(.05,duration*distance),ease,overwrite:true,
      onUpdate(){if(!disposed)renderPose();},
      onComplete(){if(disposed)return;tween=null;if(looping)runLeg(target===1?0:1,true);else{playing=false;emit();}},
    });
    emit();
  }
  function animateTo(progress){if(disposed)return;stop(false);runLeg(progress);}
  function togglePlayback() {
    if(disposed)return;
    if(playing){stop();return;}
    if(reducedMotion||typeof gsap?.to!=='function'){emit();return;}
    const next=phase.progress<=1e-6?1:phase.progress>=1-1e-6?0:direction>0?1:0;
    stop(false);runLeg(next,true);
  }
  function reconfigure(nextDuration,nextEase) {
    if(disposed)return;
    const resume=playing, loop=looping, next=target;
    stop(false);duration=THREE.MathUtils.clamp(Number(nextDuration)||2,.5,5);ease=EASES.has(nextEase)?nextEase:'power3.inOut';
    if(resume)runLeg(next,loop);else emit();
  }
  function measureMotionBounds(samples=61) {
    const saved=phase.progress,envelope=new THREE.Box3(),count=Math.max(2,Math.floor(samples));
    for(let i=0;i<count;i++){phase.progress=i/(count-1);renderPose(false);envelope.union(bounds);}
    phase.progress=saved;renderPose(false);
    motionBounds=envelope.expandByScalar(Math.max(envelope.getSize(point).length()*.005,1e-6));
    return motionBounds.clone();
  }
  function onReducedMotion(event){reducedMotion=event.matches;if(reducedMotion)stop(false);emit();}
  reducedQuery?.addEventListener('change',onReducedMotion);
  renderPose(false);
  return {available:true,reason:'',snapshot,seek,animateTo,togglePlayback,refreshBounds,measureMotionBounds,
    pause(){stop();},setDuration(value){reconfigure(value,ease);},setEase(value){reconfigure(duration,value);},
    dispose(){if(disposed)return;stop(false);disposed=true;reducedQuery?.removeEventListener('change',onReducedMotion);},
  };
}

export async function loadLegacyDuo({buffer,assetBaseURL,manager,signal}={}) {
  if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const loader=new USDLoader(manager);
  const source=await new Promise((resolve,reject)=>loader.parse(buffer,String(assetBaseURL||''),resolve,reject));
  const root=new THREE.Group();root.name='LegacyDuo';root.scale.setScalar(.01);
  const bend={value:0}, records=[], counts={moving:0,fixed:0,flexible:0};
  const sourceGeometries=new Set(),sourceMaterials=new Set(),sourceSkeletons=new Set();
  const screenBindings=[];
  source.scale.multiplyScalar(100);source.updateMatrixWorld(true);
  source.traverse(object=>{
    if(object.skeleton)sourceSkeletons.add(object.skeleton);
    if(!object.isMesh)return;
    sourceGeometries.add(object.geometry);
    const sourceMats=Array.isArray(object.material)?object.material:[object.material];
    for(const material of sourceMats)if(material)sourceMaterials.add(material);
    const geometry=object.geometry.clone().applyMatrix4(object.matrixWorld);
    geometry.translate(0,-5.8974,0);
    let ancestor=object;
    while(ancestor&&!CARRIERS.has(ancestor.name))ancestor=ancestor.parent;
    const moving=ancestor?.name==='upTUAKvMVkPOMKq',flexible=FLEXIBLE.has(object.name);
    const kind=object.name==='UXtsBZYlaUvHoEh'?'inner':object.name==='hhgAIoCGsHXeDPY'?'outer':null;
    const foldOptions={moving,flexible,bend};
    const materialValues=sourceMats.map(material=>patchFoldMaterial(material.clone(),foldOptions));
    const material=Array.isArray(object.material)?materialValues:materialValues[0];
    if(kind) {
      const p=geometry.attributes.position,uv=new Float32Array(p.count*2);
      for(let i=0;i<p.count;i++) {
        uv[i*2]=kind==='inner'?(p.getX(i)+7.89935)/15.7987:(-.23396-p.getX(i))/7.73936;
        uv[i*2+1]=kind==='inner'?(p.getY(i)+5.8974-.34562)/11.1035:(p.getY(i)+5.8974-.27173)/11.2513;
      }
      geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
    }
    geometry.computeBoundingBox();
    const mesh=new THREE.Mesh(geometry,material);mesh.name=object.name;mesh.frustumCulled=false;
    mesh.userData.legacyFold={moving,flexible};
    if(moving||flexible) {
      mesh.customDepthMaterial=patchFoldMaterial(new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking}),foldOptions);
      mesh.customDistanceMaterial=patchFoldMaterial(new THREE.MeshDistanceMaterial(),foldOptions);
    }
    if(kind) {
      const label=kind==='inner'?'内屏':'外屏',first=materialValues[0];
      mesh.userData.screenBinding={group:kind,label,source:{node:mesh.name,material:first.name}};
      mesh.userData.screenTextureFlipY=true;
      mesh.userData.createScreenMaterial=(texture,originalMaterial=first)=>{
        // The previous project used unlit canvas screens. Preserve that display
        // treatment for user media while attaching the same folding shader.
        const replacement=new THREE.MeshBasicMaterial({map:texture,color:0xffffff,side:originalMaterial.side,toneMapped:false});
        replacement.name=originalMaterial.name;
        replacement.userData.screenReplacement='legacy-fold-map';
        return patchFoldMaterial(replacement,foldOptions);
      };
      screenBindings.push({mesh:mesh.name,material:first.name,materialIndex:0,sourceMaterialIndex:0,group:kind,label});
    }
    root.add(mesh);records.push({mesh,moving,flexible,box:geometry.boundingBox.clone()});
    counts[flexible?'flexible':moving?'moving':'fixed']++;
  });
  // Clones share texture objects with the source materials; retain those maps,
  // release the now-unreferenced source geometry, materials, and skeletons.
  for(const geometry of sourceGeometries)geometry.dispose();
  for(const material of sourceMaterials)material.dispose();
  for(const skeleton of sourceSkeletons)skeleton.dispose();
  source.clear();
  if(!records.length)throw new Error('旧 Duo 项目没有可用网格');
  root.updateMatrixWorld(true);
  root.userData.legacyDuo={implementation:'legacy-shader',counts:{...counts},sourceMeshes:records.length};
  const metadata={schemaVersion:1,assetId:'iphoneduo',name:'iPhone Duo',frontDirection:[0,0,1],upDirection:[0,1,0],
    coordinateSystem:'Y-up metres; baked legacy centimetre coordinates and fixed 0.01 scene scale',screenBindings,
    provenance:{source:'User local project 2026-09-11/im/work/taptaptab-me/public/duo',model:'iPhone_Duo_Render.usdc'},
    pose:{mode:'legacy-shader',label:'旧项目折叠模型 · 连续角度控制',hingeAnimationImplemented:true},
    fold:{implementation:'legacy-shader',angleRange:[0,180],phaseConvention:'0 closed, 1 open',flexibleMeshes:counts.flexible},
  };
  const gltf={scene:root,scenes:[root],animations:[],userData:{implementation:'legacy-shader'}};
  return {gltf,metadata,createController(options){return createLegacyController(root,records,bend,counts,options);}};
}
