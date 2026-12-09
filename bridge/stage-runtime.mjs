import * as THREE from 'three';
import {nominalDeviceHeight} from './camera-layout.mjs';
import {viewerReady,embeddedStage} from './viewer.js';
import {evaluateTransitionEase,interpolateShotStates} from './shot-transition.js';

const designShots={
  front:[[3,3,0],.98,[.5,.49]],hero:[[-11,-25,17],.99,[.5,.48]],
  detail:[[-22,-39,-19],1.55,[.53,.58]],glide:[[28,43,29],.96,[.47,.5]],
  edge:[[9,-64,6],1.05,[.49,.5]],rest:[[-15,18,-9],.99,[.5,.49]]
};
const selectionDurationMs=460;
const rad=THREE.MathUtils.degToRad,deg=THREE.MathUtils.radToDeg,clamp=THREE.MathUtils.clamp;
function asView(id){
  const [rotation,scale,offset]=designShots[id]||designShots.front;
  return {rotation:[...rotation],scale,offset:[...offset]};
}
function rotationOf(view){
  const [x,y,z]=view.rotation;
  // The design renderer projects Y down. Three's camera has Y up.
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(-rad(x),rad(y),-rad(z),'ZYX'));
}
function fromRotation(q){
  const e=new THREE.Euler().setFromQuaternion(q,'ZYX');
  return [-deg(e.x),deg(e.y),-deg(e.z)];
}
function blendViews(a,b,t){
  if(t<=0)return a;if(t>=1)return b;
  return {rotation:fromRotation(rotationOf(a).slerp(rotationOf(b),t)),scale:Math.exp(THREE.MathUtils.lerp(Math.log(a.scale),Math.log(b.scale),t)),offset:a.offset.map((n,i)=>THREE.MathUtils.lerp(n,b.offset[i],t))};
}

function copperTexture(){
  const w=704,h=396,canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d'),pixels=ctx.createImageData(w,h);
  const dark=[42,33,31],light=[208,139,86];
  let seed=8;
  for(let row=0;row<h;row++)for(let col=0;col<w;col++){
    const x=col/w,y=row/h;
    const key=Math.exp(-1.35*(((x-.16)/.6)**2+((y-.15)/.98)**2));
    const sweep=.16*Math.exp(-(((y-1.01+.68*x)/.16)**2));
    const shadow=.20*Math.exp(-(((x-.5)/.155)**2+((y-.91)/.039)**2));
    const mix=Math.min(1,.04+.95*key+sweep),i=(row*w+col)*4;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=(seed/4294967296-.5)*4;
    for(let k=0;k<3;k++)pixels.data[i+k]=(dark[k]+(light[k]-dark[k])*mix)*(1-shadow)+noise;
    pixels.data[i+3]=255;
  }
  ctx.putImageData(pixels,0,0);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}

function createLensPass(stage){
  const {renderer,camera,scene}=stage;
  const target=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,depthBuffer:true});
  target.samples=Math.min(renderer.capabilities.maxSamples,4);
  target.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
  const uniforms={
    source:{value:target.texture},depthMap:{value:target.depthTexture},texel:{value:new THREE.Vector2(1,1)},
    nearZ:{value:0},farZ:{value:1},focus:{value:1},width:{value:.5},strength:{value:0},
  };
  const material=new THREE.ShaderMaterial({uniforms,depthTest:false,depthWrite:false,
    vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`varying vec2 vUv;
      uniform sampler2D source,depthMap;
      uniform vec2 texel;
      uniform float nearZ,farZ,focus,width,strength;
      void main(){
        float d=texture2D(depthMap,vUv).x;
        float z=nearZ*farZ / (farZ-d*(farZ-nearZ));
        float r=clamp((abs(z-focus)-width)/max(width,.00001),0.,1.)*strength*8.;
        vec4 centerSample=texture2D(source,vUv);
        vec3 col=centerSample.rgb;
        if(r>.001){
          for(int i=0;i<8;i++){
            float a=float(i)*.78539816;
            col+=texture2D(source,vUv+vec2(cos(a),sin(a))*texel*r).rgb;
          }
          col/=9.;
        }
        gl_FragColor=vec4(col,1.);
        if(d<.999999 && centerSample.a>.55){
          #include <tonemapping_fragment>
        }
        #include <colorspace_fragment>
      }`});
  const screen=new THREE.Scene(),quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
  screen.add(quad);
  const passCamera=new THREE.Camera(),dims=new THREE.Vector2();
  const height=stage.bounds.getSize(new THREE.Vector3()).length();
  return {
    draw(settings){
      stage.updateCameraFrustum();
      // The output pass resolves the display's alpha tag even at zero blur.
      renderer.getDrawingBufferSize(dims);
      if(target.width!==dims.x||target.height!==dims.y)target.setSize(dims.x,dims.y);
      uniforms.texel.value.set(1/dims.x,1/dims.y);uniforms.nearZ.value=camera.near;uniforms.farZ.value=camera.far;
      uniforms.focus.value=camera.position.distanceTo(stage.controls.target)+(settings.focus-.4)*height*2.5;
      uniforms.width.value=Math.max(.002,settings.range)*height*.5;
      uniforms.strength.value=settings.blur;
      renderer.setRenderTarget(target);renderer.render(scene,camera);
      renderer.setRenderTarget(null);renderer.render(screen,passCamera);
    },
    dispose(){quad.geometry.dispose();material.dispose();target.dispose();}
  };
}

function start(stage){
  const {renderer,controls,camera,scene,model}=stage,canvas=renderer.domElement;
  const worldBasis=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(stage.right,stage.up,stage.front));
  const boxSize=stage.bounds.getSize(new THREE.Vector3()),center=stage.bounds.getCenter(new THREE.Vector3());
  const referenceHeight=Math.abs(boxSize.dot(stage.up));
  const designUnit=referenceHeight/nominalDeviceHeight(stage.modelId);
  const copper=copperTexture(),lens=createLensPass(stage);
  let currentView=asView('front'),frame={},drag=null,interactive='orbit',mediaId=0,dirty=true;
  let lastPose='',lastSurface='',background='copper',settings={key:.72,ambient:.38,focus:.4,range:.85,blur:.34};
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let cameraMove=null;
  const materialColors=new Map();
  model.traverse(object=>{
    const materials=Array.isArray(object.material)?object.material:[object.material];
    for(const material of materials)if(material?.metalness>=.5&&material.color&&!materialColors.has(material))materialColors.set(material,material.color.clone());
  });
  controls.enabled=false;
  function project(view){
    const rotation=worldBasis.clone().multiply(rotationOf(view).invert()),distance=1800*designUnit;
    camera.fov=deg(2*Math.atan(792/(3600*view.scale)));camera.zoom=1;
    camera.position.set(0,0,distance).applyQuaternion(rotation).add(center);
    camera.up.set(0,1,0).applyQuaternion(rotation);controls.target.copy(center);
    camera.lookAt(center);
    const w=canvas.clientWidth||1,h=canvas.clientHeight||1;
    camera.setViewOffset(w,h,(.5-view.offset[0])*w,(.5-view.offset[1])*h,w,h);
    camera.updateProjectionMatrix();stage.freeCamera();currentView=view;dirty=true;
  }
  function readView(){
    const local=worldBasis.clone().invert().multiply(camera.quaternion).invert();
    const origin=center.clone().project(camera);
    const distance=camera.position.distanceTo(center);
    return {rotation:fromRotation(local),scale:792*designUnit/(2*distance*Math.tan(rad(camera.fov/2))),offset:[(1+origin.x)/2,(1-origin.y)/2]};
  }
  function backgroundFor(value){
    if(value==='copper'||!value)scene.background=copper;
    else if(/^#[a-f0-9]{6}$/i.test(value))stage.studio.setColor(value);
    else stage.studio.set(value);
  }
  function seekFold(value){
    const hinge=stage.foldController;
    if(typeof value==='number' && hinge?.available && Math.abs(hinge.snapshot().progress-value)>1e-7){
      hinge.seek(value);dirty=true;
    }
  }
  function advanceCameraMove(now){
    const move=cameraMove;
    move.start??=now;
    const elapsed=clamp((now-move.start)/selectionDurationMs,0,1);
    const t=evaluateTransitionEase(elapsed,{ease:'smooth'});
    project(blendViews(move.from,move.to,t));
    if(move.fromFold!==undefined)seekFold(THREE.MathUtils.lerp(move.fromFold,move.toFold,t));
    if(elapsed===1)cameraMove=null;
  }
  function apply(next){
    const selected=next.previewCue && next.previewCue!==frame.previewCue;
    frame={...frame,...next};
    interactive=frame.interaction||'orbit';
    const surface=JSON.stringify([frame.background,frame.color,frame.sceneSettings]);
    const surfaceChanged=surface!==lastSurface;
    if(surfaceChanged){
      background=frame.background||'copper';settings={key:.72,ambient:.38,focus:.4,range:.85,blur:.34,...frame.sceneSettings};
      const key=scene.getObjectByName('Studio key'),ambient=scene.getObjectByName('Studio soft ambient');
      if(key)key.intensity=2.6*settings.key/.72;
      if(ambient)ambient.intensity=.65*settings.ambient/.38;
      for(const [mat,color] of materialColors)if(/^#[0-9a-f]{6}$/i.test(frame.color||''))mat.color.set(frame.color);else mat.color.copy(color);
      lastSurface=surface;dirty=true;
    }
    const id=frame.shotId||'front',tr=frame.transition;
    const key=JSON.stringify([id,frame.view,tr,frame.fold,frame.previewCue]);
    const poseChanged=key!==lastPose;
    if(poseChanged){
      cameraMove=null;
      if(selected && frame.view && !frame.playing && !tr && !reducedMotion.matches){
        cameraMove={from:currentView,to:{...asView(id),...frame.view},start:null,
          fromFold:stage.foldController?.available?stage.foldController.snapshot().progress:undefined,
          toFold:frame.fold??1};
      }else if(tr && ((tr.fromView && tr.toView) || (designShots[tr.from] && designShots[tr.to]))){
        const t=evaluateTransitionEase(tr.progress,{bezier:tr.bezier||[.4,0,.2,1]});
        project(blendViews({...asView(tr.from),...tr.fromView},{...asView(tr.to),...tr.toView},t));
      }else if(tr&&!designShots[tr.from]&&!designShots[tr.to]){
        const t=evaluateTransitionEase(tr.progress,{bezier:tr.bezier||[.4,0,.2,1]});
        stage.applyTransitionState(interpolateShotStates(stage.resolveTransitionState(tr.from),stage.resolveTransitionState(tr.to),t));
        currentView=readView();stage.freeCamera();
      }else if(frame.view||designShots[id]){
        project({...asView(id),...frame.view});
      }else{
        stage.setShot(id);currentView=readView();
      }
      lastPose=key;dirty=true;
    }
    if(surfaceChanged||poseChanged)backgroundFor(background);
    if(!cameraMove)seekFold(frame.fold);
    const video=stage.video();
    if(video&&('mediaTime' in next||'playing' in next)){
      if(Number.isFinite(frame.mediaTime)){
        const t=clamp(frame.mediaTime,0,Math.max(0,video.duration-.001));
        if(Math.abs(video.currentTime-t)>(frame.playing?.15:.016)&&!video.seeking){video.currentTime=t;dirty=true;}
      }
      if(frame.playing&&video.paused&&!video.ended)void video.play().catch(()=>{});
      if(!frame.playing&&!video.paused)video.pause();
    }
  }
  function notify(view){
    frame={...frame,previewCue:0,transition:undefined,view};
    apply(frame);
    window.dispatchEvent(new CustomEvent('stage-view-change',{detail:view}));
  }
  canvas.addEventListener('contextmenu',e=>e.preventDefault());
  canvas.tabIndex=0;
  canvas.addEventListener('pointerdown',e=>{
    canvas.focus({preventScroll:true});
    if(interactive==='none')return;
    const mode=e.button===2||e.shiftKey?'pan':interactive;
    drag={mode,x:e.clientX,y:e.clientY,view:currentView};
    canvas.setPointerCapture(e.pointerId);e.preventDefault();
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y,v=drag.view;
    if(drag.mode==='pan')notify({...v,offset:[v.offset[0]+dx/canvas.clientWidth,v.offset[1]+dy/canvas.clientHeight]});
    else if(drag.mode==='zoom')notify({...v,scale:clamp(v.scale*Math.exp(-dy*.009),.08,12)});
    else notify({...v,rotation:[v.rotation[0]-dy*.35,v.rotation[1]+dx*.35,v.rotation[2]]});
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,()=>{drag=null;});
  canvas.addEventListener('wheel',e=>{
    if(interactive==='none')return;
    e.preventDefault();notify({...currentView,scale:clamp(currentView.scale*Math.exp(-clamp(e.deltaY,-200,200)*.0018),.08,12)});
  },{passive:false});
  window.addEventListener('resize',()=>{
    // The base viewer re-fits its viewport on every resize, including layout
    // notifications that leave its integer CSS dimensions unchanged.
    if(cameraMove)project(currentView);
    else {lastPose='';apply(frame);}
  });
  window.addEventListener('keydown',event=>{
    if(window.parent===window||event.defaultPrevented||event.metaKey||event.ctrlKey||event.altKey||event.shiftKey)return;
    if(!['Space','ArrowLeft','ArrowRight','Escape'].includes(event.code))return;
    if(event.target?.closest?.('input,textarea,button,select,[contenteditable=true],.hidden-lighting-inspector'))return;
    if(event.code==='Escape'&&document.querySelector('.hidden-lighting-inspector'))return;
    try{
      const parent=window.parent;
      if(parent.location.origin!==location.origin)return;
      const forwarded=new parent.KeyboardEvent('keydown',{key:event.key,code:event.code,bubbles:true,cancelable:true});
      if(!parent.dispatchEvent(forwarded))event.preventDefault();
    }catch{/* The standalone viewer may also be opened in a sandboxed embed. */}
  });
  let presentedPose=null;
  const previewListeners=new Set();
  const preview={
    getSnapshot:()=>presentedPose,
    subscribe(listener){
      previewListeners.add(listener);
      return ()=>previewListeners.delete(listener);
    }
  };
  function repaint(){
    lens.draw(settings);
    dirty=false;
    const fold=stage.foldController?.available?stage.foldController.snapshot().progress:1;
    if(!presentedPose || presentedPose.view!==currentView || presentedPose.fold!==fold){
      presentedPose={view:currentView,fold};
      for(const listener of previewListeners)listener();
    }
    return canvas;
  }
  const exportCanvas=document.createElement('canvas');
  let captureSession=null;
  const gl=renderer.getContext();
  const maxViewport=gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const maxSide=Math.min(renderer.capabilities.maxTextureSize,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  function beginCapture(width,height,supersample=1){
    if(captureSession)throw new Error('A frame export is already running.');
    if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
       width>Math.min(maxSide,maxViewport[0])||height>Math.min(maxSide,maxViewport[1])){
      throw new Error('The requested render size exceeds the GPU framebuffer limit.');
    }
    // The depth-of-field pass has multisampled HDR color and depth attachments.
    // At UHD, spend the memory on native pixels and MSAA; at smaller sizes
    // the same budget also smooths reflections and texture detail via SSAA.
    const scale=Math.max(1,Math.min(supersample,Math.sqrt(8294400/(width*height)),
      Math.min(maxSide,maxViewport[0])/width,Math.min(maxSide,maxViewport[1])/height));
    captureSession={width,height,scale,ratio:renderer.getPixelRatio(),size:renderer.getSize(new THREE.Vector2()),
      view:camera.view?{...camera.view}:null,aspect:camera.aspect};
    renderer.setDrawingBufferSize(width,height,scale);
    if(gl.drawingBufferWidth<width||gl.drawingBufferHeight<height||gl.isContextLost()){
      endCapture();throw new Error('The GPU could not allocate the requested output size.');
    }
    if(exportCanvas.width!==width)exportCanvas.width=width;
    if(exportCanvas.height!==height)exportCanvas.height=height;
  }
  function endCapture(){
    if(!captureSession)return;
    const {ratio,size,view,aspect}=captureSession;
    captureSession=null;
    renderer.setDrawingBufferSize(size.x,size.y,ratio);
    camera.aspect=aspect;camera.view=view;camera.updateProjectionMatrix();dirty=true;
  }
  function capture(width,height){
    if(!captureSession&&!width&&!height)return repaint();
    const singleFrame=!captureSession;
    if(singleFrame)beginCapture(width,height);
    try{
      const {width:w,height:h,scale}=captureSession;
      if(canvas.width!==Math.floor(w*scale)||canvas.height!==Math.floor(h*scale)){
        // A viewport resize between encoded frames updates the preview buffer.
        captureSession.size.copy(renderer.getSize(new THREE.Vector2()));
        captureSession.ratio=renderer.getPixelRatio();captureSession.aspect=camera.aspect;
        captureSession.view=camera.view?{...camera.view}:null;
        renderer.setDrawingBufferSize(w,h,scale);
      }
      camera.setViewOffset(w,h,(.5-currentView.offset[0])*w,(.5-currentView.offset[1])*h,w,h);
      lens.draw(settings);
      if(gl.isContextLost())throw new Error('The GPU context was lost during export.');
      const ctx=exportCanvas.getContext('2d',{alpha:false});
      ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
      ctx.drawImage(canvas,0,0,w,h);
      return exportCanvas;
    }finally{
      if(singleFrame)endCapture();
    }
  }
  let lightingPanelOpen=false;
  const lightingObserver=new MutationObserver(()=>{
    const open=Boolean(document.querySelector('.hidden-lighting-inspector'));
    if(open!==lightingPanelOpen)dirty=true;
    lightingPanelOpen=open;
  });
  lightingObserver.observe(document.body,{childList:true});
  renderer.setAnimationLoop(now=>{
    if(captureSession)return;
    if(cameraMove)advanceCameraMove(now);
    if(dirty||lightingPanelOpen||stage.video()&&!stage.video().paused)repaint();
  });
  async function setMedia(value){
    const id=++mediaId;stage.clearMedia();dirty=true;
    if(!value)return;
    const blob=typeof value==='string'?await fetch(value).then(r=>{if(!r.ok)throw new Error('素材读取失败');return r.blob();}):value;
    if(id!==mediaId)return;
    await stage.setMedia(blob);
    if(id!==mediaId)return;
    model.traverse(object=>{
      const materials=Array.isArray(object.material)?object.material:[object.material];
      for(const mat of materials)if(mat?.userData?.screenReplacement&&mat.emissive){
        // Display art is already mastered in sRGB. Preserve its source colors
        // while retaining the viewing-angle-dependent cover glass reflection.
        mat.emissiveIntensity=1;mat.emissive.setRGB(1,1,1);mat.toneMapped=false;
        const original=mat.onBeforeCompile,key=mat.customProgramCacheKey.bind(mat);
        const baseKey=key();
        mat.onBeforeCompile=function(shader,renderer){
          original.call(this,shader,renderer);
          shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
            vec3 coverReflection = max(outgoingLight - totalEmissiveRadiance, vec3(0.0));
            outgoingLight = totalEmissiveRadiance + 0.24 * coverReflection / (1.0 + coverReflection);
            #include <opaque_fragment>
            gl_FragColor.a = 0.25;`);
        };
        // The focus pass uses this alpha tag to preserve calibrated sRGB
        // output. The editor canvas and the final composited frame are opaque.
        mat.customProgramCacheKey=()=>baseKey+'|offset-srgb-display-v1';mat.needsUpdate=true;
      }
    });
    const video=stage.video();if(video){video.loop=false;video.addEventListener('seeked',()=>{stage.refreshMedia();dirty=true;});}
    apply(frame);dirty=true;
  }
  async function seekMedia(seconds){
    const video=stage.video();if(!video)return;
    const t=clamp(seconds,0,Math.max(0,video.duration-.001));
    if(!video.seeking&&Math.abs(video.currentTime-t)<.0001)return;
    await new Promise((resolve,reject)=>{
      const cleanup=()=>{clearTimeout(timer);video.removeEventListener('seeked',done);};
      const done=()=>{cleanup();stage.refreshMedia();dirty=true;resolve();};
      const timer=setTimeout(()=>{cleanup();reject(new Error('视频定位超时'));},8000);
      video.addEventListener('seeked',done);video.currentTime=t;
    });
  }
  apply({});repaint();
  window.addEventListener('pagehide',()=>{lightingObserver.disconnect();copper.dispose();lens.dispose();},{once:true});
  return {apply,capture,beginCapture,endCapture,setMedia,seekMedia,preview};
}

try{
  await viewerReady;
  window.offsetStage=start(embeddedStage());
}catch(e){window.offsetStageError=e?.message||String(e);}
window.dispatchEvent(new Event('stage-initialized'));
