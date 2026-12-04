import * as THREE from 'three';

const EASES = new Set(['power3.inOut', 'sine.inOut', 'expo.inOut', 'none']);
const clamp = value => THREE.MathUtils.clamp(Number.isFinite(Number(value)) ? Number(value) : 0, 0, 1);
const boxSnapshot = box => box && !box.isEmpty() ? {min:box.min.toArray(),max:box.max.toArray(),size:box.getSize(new THREE.Vector3()).toArray()} : null;

// The clip owns the deformation. GSAP controls only its normalized seek phase.
export function createDuoFoldController({gltf, metadata, onPose = () => {}, onState = () => {}, gsap = globalThis.gsap}) {
  const root = gltf.scene, config = metadata?.fold;
  const clip = gltf.animations?.find(animation => animation.name === config?.animation);
  const skins = [], bones = new Set(), skeletons = new Set();
  root.traverse(object => {
    if (object.isBone) bones.add(object);
    if (object.isSkinnedMesh) {skins.push(object);skeletons.add(object.skeleton);for (const bone of object.skeleton.bones) bones.add(bone);}
  });
  const closedTime = Number(config?.closedTime), openTime = Number(config?.openTime);
  let reason = !config ? '当前模型没有折叠动画元数据。' : !clip ? `模型中未找到 ${config.animation || 'Slider'} 动画。` : (!skins.length || !bones.size) && !(config?.rigidHinges && root.getObjectByName('HingeLeft') && root.getObjectByName('HingeRight')) ? '当前模型没有可用的蒙皮骨骼。' : !Number.isFinite(closedTime) || !Number.isFinite(openTime) || Math.abs(openTime-closedTime)<1e-6 || Math.min(closedTime,openTime)<0 || Math.max(closedTime,openTime)>clip.duration+1e-5 ? '折叠动画时间范围无效。' : '';
  if (reason) return {
    available:false, reason, dispose(){},
    snapshot(){return {available:false,reason,playing:false,progress:null,angle:null,skinMeshCount:skins.length,boneCount:bones.size,skeletonCount:skeletons.size};},
  };

  const mixer = new THREE.AnimationMixer(root), action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce,1);action.clampWhenFinished=true;action.play();action.paused=true;
  const phase = {progress:1}, bounds = new THREE.Box3();
  const reducedQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  let disposed=false, tween=null, playing=false, looping=false, direction=0, target=1;
  let duration=2, ease='power3.inOut', reducedMotion=!!reducedQuery?.matches;
  let seekTime=openTime, poseUpdates=0, motionBounds=null;

  function snapshot() {
    return {available:true,animation:clip.name,progress:phase.progress,angle:phase.progress*180,playing,looping,ease,duration,seekTime,closedTime,openTime,clipDuration:clip.duration,skinMeshCount:skins.length,boneCount:bones.size,skeletonCount:skeletons.size,trackCount:clip.tracks.length,poseUpdates,reducedMotion,gsapAvailable:typeof gsap?.to==='function',bounds:boxSnapshot(bounds),motionBounds:boxSnapshot(motionBounds)};
  }
  function emit() {if(!disposed)onState(snapshot());}
  function refreshBounds(notify=false) {
    root.updateWorldMatrix(true,true);
    for (const skeleton of skeletons) skeleton.update();
    for (const skin of skins) {
      skin.computeBoundingBox();
      // One CPU skinning pass suffices; this sphere conservatively encloses it.
      skin.boundingSphere ||= new THREE.Sphere();
      skin.boundingBox.getBoundingSphere(skin.boundingSphere);
    }
    bounds.setFromObject(root);
    if(notify)onPose(bounds);
    return bounds;
  }
  function renderPose(notify=true) {
    phase.progress=clamp(phase.progress);
    seekTime=THREE.MathUtils.lerp(closedTime,openTime,phase.progress);
    action.enabled=true;action.paused=true;action.time=seekTime;
    mixer.update(0);
    refreshBounds(notify);poseUpdates++;
    if(notify)emit();
  }
  function stop(notify=true) {
    tween?.kill();tween=null;playing=false;looping=false;
    if(notify)emit();
  }
  function seek(progress) {
    if(disposed)return;
    stop(false);phase.progress=clamp(progress);renderPose();
  }
  function runLeg(next, loop=false) {
    if(disposed)return;
    target=clamp(next);direction=target>phase.progress?1:-1;
    const distance=Math.abs(target-phase.progress);
    if(reducedMotion||typeof gsap?.to!=='function'||distance<1e-6){
      playing=false;looping=false;phase.progress=target;renderPose();return;
    }
    playing=true;looping=loop;
    tween=gsap.to(phase,{progress:target,duration:Math.max(.05,duration*distance),ease,overwrite:true,
      onUpdate(){if(!disposed)renderPose();},
      onComplete(){
        if(disposed)return;
        tween=null;
        if(looping)runLeg(target===1?0:1,true);
        else {playing=false;emit();}
      },
    });
    emit();
  }
  function animateTo(progress) {if(disposed)return;stop(false);runLeg(progress);}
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
    const saved=phase.progress,envelope=new THREE.Box3();
    // Include exact exported key times as well as a uniform sweep. Only sampling
    // occurs here; the live camera never follows these intermediate bounds.
    const phases=new Set(Array.from({length:samples},(_,index)=>index/(samples-1)));
    for(const track of clip.tracks)for(const time of track.times){const p=(time-closedTime)/(openTime-closedTime);if(p>=0&&p<=1)phases.add(p);}
    for(const progress of phases){phase.progress=progress;renderPose(false);envelope.union(bounds);}
    phase.progress=saved;renderPose(false);
    const padding=Math.max(envelope.getSize(new THREE.Vector3()).length()*.005,1e-6);
    motionBounds=envelope.expandByScalar(padding);
    return motionBounds.clone();
  }
  function onReducedMotion(event) {reducedMotion=event.matches;if(reducedMotion)stop(false);emit();}
  reducedQuery?.addEventListener('change',onReducedMotion);
  renderPose(false);
  return {
    available:true,reason:'',snapshot,seek,animateTo,togglePlayback,
    pause(){stop();},
    setDuration(value){reconfigure(value,ease);},
    setEase(value){reconfigure(duration,value);},
    refreshBounds,measureMotionBounds,
    dispose(){if(disposed)return;stop(false);disposed=true;reducedQuery?.removeEventListener('change',onReducedMotion);mixer.stopAllAction();mixer.uncacheRoot(root);},
  };
}
