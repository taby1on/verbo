const DURATION = 2.45;
const OPEN_DOLLY = 1.42;
const clamp = value => Math.max(0, Math.min(1, Number(value) || 0));

// The previous Duo project used one linear clock for two separate curves:
// smoothstep for the hinge and quartic-out for the perspective lens.
export function createDuoOpeningController({foldController,camera,prepareShot,onState=()=>{},gsap=globalThis.gsap}={}) {
  const supported=!!foldController?.available && typeof foldController.seek==='function'
    && !!camera && typeof camera.updateProjectionMatrix==='function' && typeof prepareShot==='function';
  const reducedQuery=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
  const phase={progress:0};
  let timeline=null,disposed=false,playing=false,paused=false,completed=false,active=false;
  let dolly=1,baseFov=Number(camera?.fov)||34,reducedMotion=!!reducedQuery?.matches;

  function snapshot() {
    return {available:supported&&!disposed,active,playing,paused,progress:phase.progress,dolly,
      duration:DURATION,completed,reducedMotion,baseFov,fov:Number(camera?.fov)||null,
      gsapAvailable:typeof gsap?.timeline==='function'};
  }
  function emit(){if(!disposed)onState(snapshot());}
  function applyLens() {
    camera.fov=baseFov/dolly;
    camera.updateProjectionMatrix();
  }
  function renderFrame(notify=true) {
    if(disposed||!supported)return;
    phase.progress=clamp(phase.progress);
    const p=phase.progress;
    const foldProgress=p*p*(3-2*p);
    const zoomProgress=1-Math.pow(1-p,4);
    dolly=1+(OPEN_DOLLY-1)*zoomProgress;
    // seek() stops any independently running hinge tween. It does not own this
    // timeline, so the fold and lens always sample exactly the same clock.
    foldController.seek(foldProgress);
    applyLens();
    if(notify)emit();
  }
  function killTimeline(){timeline?.kill();timeline=null;}
  function finish() {
    if(disposed||!supported)return;
    phase.progress=1;dolly=OPEN_DOLLY;
    playing=false;paused=false;completed=true;active=true;
    foldController.seek(1);
    applyLens();
    emit();
  }
  function reset() {
    if(disposed||!supported)return;
    killTimeline();playing=false;paused=false;completed=false;active=true;
    phase.progress=0;dolly=1;
    const preparedFov=Number(prepareShot());
    baseFov=Number.isFinite(preparedFov)&&preparedFov>0?preparedFov:Number(camera.fov)||34;
    renderFrame();
  }
  function play() {
    if(disposed||!supported||playing)return;
    if(paused&&timeline&&!completed) {
      active=true;playing=true;paused=false;
      if(reducedMotion){killTimeline();finish();return;}
      timeline.resume();emit();return;
    }
    reset();
    // Keep the explicit control usable with reduced motion or a missing GSAP
    // runtime: show and hold the requested terminal composition immediately.
    if(reducedMotion||typeof gsap?.timeline!=='function'){finish();return;}
    timeline=gsap.timeline({paused:true,onUpdate(){renderFrame();},onComplete:finish});
    timeline.to(phase,{progress:1,duration:DURATION,ease:'none'});
    playing=true;paused=false;active=true;
    timeline.play(0);emit();
  }
  function pause() {
    if(disposed||!playing)return;
    timeline?.pause();playing=false;paused=true;
    emit();
  }
  function stop() {
    if(disposed)return;
    killTimeline();playing=false;paused=false;active=false;
    // Preserve the current folded geometry and current lens for manual edits.
    emit();
  }
  function togglePlayback(){if(disposed)return;if(playing)pause();else play();}
  function refit() {
    if(disposed||!supported||!active)return;
    // The caller just fitted an unmodified base camera for the new viewport.
    const fittedFov=Number(camera.fov);
    if(Number.isFinite(fittedFov)&&fittedFov>0)baseFov=fittedFov;
    applyLens();emit();
  }
  function onReducedMotion(event) {
    reducedMotion=event.matches;
    if(reducedMotion&&(playing||paused)){killTimeline();finish();}
    else emit();
  }
  reducedQuery?.addEventListener('change',onReducedMotion);
  return {play,pause,stop,reset,togglePlayback,refit,snapshot,
    dispose(){
      if(disposed)return;
      killTimeline();playing=false;paused=false;active=false;
      reducedQuery?.removeEventListener('change',onReducedMotion);
      disposed=true;onState(snapshot());
    },
  };
}
