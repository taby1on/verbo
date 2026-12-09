"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig } from "framer-motion";
import PhoneStage, {type PhoneStageHandle, type StageView, type StagePreview} from "../bridge/PhoneStage";
import { Inspector, Timeline, frameTime, timelineDuration, makePosePatch, type Tab } from "./Panels";
import { Header, Rail, Icon, PreviewHeader, type Layer, type Anchor } from "./Chrome";
import { StudioFlows, type ExportFormat, type FlowKind } from "./Flows";
import { ProjectHome } from "./ProjectHome";
import {loadDeviceCatalog} from "./device-catalog";
import { useLocale } from "./i18n";
import { useProjectLibrary } from "./useProjectLibrary";
import { stageAppearance } from "./stage-appearance";
import { renderDimensions } from "./render-options";
import { newProject, readProject, frameView, atTime, sizes, type Key, type Project } from "./project";

type Tool="pointer"|"pan"|"orbit"|"zoom";
const tools: [Tool,string,string,string][]=[["pointer","选择","Select","stage-imgIconMousePointer2"],["pan","平移","Pan","stage-imgIconHand"],["orbit","旋转","Orbit","stage-imgIconRotate3D"],["zoom","缩放","Zoom","stage-imgIconZoomIn"]];
const mediaDetails=(f:File|null)=>f?(f.type.split("/")[1]??"素材").toUpperCase():"JPEG  ·  620 × 1320";
function useMedia(file:File|null){
  const [data,setData]=useState({url:"/scenes/poster.jpg",detail:mediaDetails(null)});
  useEffect(()=>{
    if(!file){setData({url:"/scenes/poster.jpg",detail:mediaDetails(null)});return;}
    const url=URL.createObjectURL(file), el=file.type.startsWith("video/")?document.createElement("video"):new Image();
    setData({url,detail:mediaDetails(file)});
    function loaded(){const w=el instanceof HTMLVideoElement?el.videoWidth:el.naturalWidth,h=el instanceof HTMLVideoElement?el.videoHeight:el.naturalHeight;setData({url,detail:mediaDetails(file)+"  ·  "+w+" × "+h});}
    const event=el instanceof HTMLVideoElement?"loadedmetadata":"load";el.addEventListener(event,loaded);el.src=url;
    return()=>{el.removeEventListener(event,loaded);URL.revokeObjectURL(url);};
  },[file]);
  return data;
}
export default function Studio(){
  const {t:tr,errorText}=useLocale();
  const library=useProjectLibrary(), p=library.project;
  const saved={saved:tr("已保存","Saved"),saving:tr("保存中","Saving…"),failed:tr("未保存","Not saved")}[library.saveState];
  const [home,setHome]=useState(true),[tab,setTab]=useState<Tab>("pose"),[layer,setLayer]=useState<Layer>("device");
  const [time,setTime]=useState(1), [playing,setPlaying]=useState(false), [loop,setLoop]=useState(false);
  const [kind,setKind]=useState<FlowKind>(null),[anchor,setAnchor]=useState<Anchor>(),[tool,setTool]=useState<Tool>("pointer"),[zoom,setZoom]=useState("适合");
  const [preview,setPreview]=useState<StagePreview|null>(null),[notice,setNotice]=useState("");
  const stageReady=Boolean(preview);
  const [box,setBox]=useState([1,1]),[immersive,setImmersive]=useState(false);
  const area=useRef<HTMLDivElement>(null), viewport=useRef<HTMLElement>(null),stage=useRef<PhoneStageHandle>(null),exporting=useRef(false);
  const timeRef=useRef(1);
  const zoomButton=useRef<HTMLButtonElement|null>(null);
  const [previewCue,setPreviewCue]=useState(0);
  const media=useMedia(p.media),duration=timelineDuration(p.frames),t=Math.min(duration,time),sample=atTime(p.frames,t,p.aspect),index=sample.index,f=p.frames[index];
  const [w,h]=sizes[p.aspect], ratio=w/h, fitWidth=Math.max(1,Math.min(box[0],box[1]*ratio)), factor=zoom==="适合"?1:parseInt(zoom,10)/100;
  const outputSize=renderDimensions(p.aspect,p.renderOptions.resolution);
  const notify=useCallback((message:string)=>setNotice(message),[]);
  useEffect(()=>{if(notice){const id=setTimeout(()=>setNotice(""),4500);return()=>clearTimeout(id)}},[notice]);
  useEffect(()=>{document.title=home?"Offset Studio":p.name+" · Offset Studio";},[home,p.name]);
  useEffect(()=>{if(location.hash==="#workspace")setHome(false);},[]);
  useEffect(()=>{
    if(library.ready){setPreviewCue(0);setTime(frameTime(p.frames,Math.min(1,p.frames.length-1)));}
    // A saved project reopens on its first camera transition.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[library.ready,p.id]);
  useEffect(()=>{if(!area.current)return;const el=area.current;const obs=new ResizeObserver(([entry])=>setBox([entry.contentRect.width,entry.contentRect.height]));obs.observe(el);return()=>obs.disconnect()},[home]);
  useEffect(()=>{timeRef.current=time},[time]);
  useEffect(()=>{
    if(!playing)return;let id=0;const start=performance.now(),offset=timeRef.current;
    const tick=(now:number)=>{const elapsed=offset+(now-start)/1000;if(elapsed>=duration&&!loop){setTime(duration);setPlaying(false);return;}setTime(loop?elapsed%duration:elapsed);id=requestAnimationFrame(tick)};
    id=requestAnimationFrame(tick);return()=>cancelAnimationFrame(id);
  },[playing,duration,loop]);
  function play(){if(exporting.current||!duration)return;setPreviewCue(0);if(!playing&&t>=duration-.001){timeRef.current=0;setTime(0)}setPlaying(v=>!v);}
  function select(i:number,showMotion=true){
    const target=frameTime(p.frames,Math.max(0,Math.min(p.frames.length-1,i)));
    if(target!==t && stage.current?.ready())setPreviewCue(cue=>cue+1);
    setPlaying(false);setTime(target);
    if(showMotion)setTab("motion");
  }
  function seek(seconds:number){setPreviewCue(0);setPlaying(false);setTime(Math.min(duration,Math.max(0,seconds)))}
  function patch(v:Partial<Project>){library.edit(prev=>({...prev,...v}));}
  function changeFrame(delta:Partial<Key>,animate=false){
    setPreviewCue(cue=>animate && stageReady ? cue+1 : 0);
    setPlaying(false);setTime(frameTime(p.frames,index));library.edit(prev=>({...prev,frames:prev.frames.map((k,i)=>i===index?{...k,...delta}:k)}));
  }
  function addFrame(){
    setPreviewCue(0);
    const id=crypto.randomUUID(), frames=p.frames.map(k=>({...k}));
    const insert=index+1, prior=frames[index];
    if(!prior.duration)prior.duration=1;
    frames.splice(insert,0,{...f,id,duration:insert===frames.length?0:Math.max(.2,f.duration||1)});
    patch({frames});setPlaying(false);setTime(frameTime(frames,insert));setTab("motion");
  }
  const captureCover=useCallback(()=>{
    if(!stage.current?.ready())return undefined;
    const scale=624/Math.max(w,h);
    try{return stage.current.capture(Math.round(w*scale),Math.round(h*scale))?.toDataURL("image/jpeg",.85);}
    catch{return undefined;}
  },[w,h]);
  const saveThumbnail=library.updateThumbnail;
  useEffect(()=>{
    if(home||playing||!stageReady)return;
    const timer=setTimeout(()=>{
      if(exporting.current)return;
      const thumbnail=captureCover();
      if(thumbnail)saveThumbnail(p.id,p.updatedAt,thumbnail);
    },650);
    return ()=>clearTimeout(timer);
  },[home,playing,stageReady,p.id,p.updatedAt,captureCover,saveThumbnail]);
  async function showHome(){
    if(exporting.current||library.busy)return;
    setPlaying(false);setKind(null);
    try{
      if(!await library.showLibrary(captureCover()))return;
      setHome(true);setPreview(null);history.replaceState(null,"","#home");
    }catch(error){notify(errorText(error,tr("无法保存工程","Couldn’t save the project")));}
  }
  async function openProject(load:()=>Promise<Project|undefined>){
    try{
      if(!await library.enterProject(load))return;
      setPlaying(false);setPreview(null);
      setTab("pose");setLayer("device");setKind(null);setTool("pointer");setZoom("适合");
      setHome(false);history.replaceState(null,"","#workspace");
    }catch(error){notify(errorText(error,tr("无法打开工程","Couldn’t open the project")));}
  }
  function createProject(){
    const base=tr("未命名工程","Untitled project");
    const names=new Set(library.projects.map(item=>item.name));
    let name=base;
    for(let n=2;names.has(name);n++)name=base+" "+n;
    return openProject(async()=>newProject(name,(await loadDeviceCatalog()).defaultDevice));
  }
  function importVerb(file:File){
    return openProject(async()=>{const {readVerb}=await import("./verb");return readVerb(file,{allowMissingDevice:true});});
  }
  const [agentLink,setAgentLink]=useState("");
  const handledLink=useRef("");
  const hostedLink=Boolean(agentLink) && !["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  useEffect(()=>{
    const check=()=>setAgentLink(location.hash.startsWith("#verbo-open=")?location.hash:"");
    check();window.addEventListener("hashchange",check);
    return ()=>window.removeEventListener("hashchange",check);
  },[]);
  function importAgentLink(){
    if(!agentLink || handledLink.current===agentLink || !library.ready || library.busy || kind)return;
    handledLink.current=agentLink;
    void openProject(async()=>{
      const [{readAgentProject},{readVerb}]=await Promise.all([import("./agent-project"),import("./verb")]);
      return readVerb(await readAgentProject(agentLink),{allowMissingDevice:true});
    });
  }
  useEffect(()=>{
    if(!hostedLink) importAgentLink();
  },[agentLink,hostedLink,library.ready,library.busy,kind,openProject]);
  function popup(which:FlowKind,rect?:Anchor){setPlaying(false);setAnchor(rect);setKind(k=>k===which?null:which);}
  function full(){if(!viewport.current)return;if(document.fullscreenElement)void document.exitFullscreen();else if(immersive)setImmersive(false);else if(viewport.current.requestFullscreen)void viewport.current.requestFullscreen().catch(()=>setImmersive(true));else setImmersive(true);}
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(document.querySelector("dialog[open]")||library.busy)return;
      if(e.target instanceof HTMLElement&&(e.target.closest("input,textarea,select,[contenteditable=true]")||e.target.closest("button")&&e.code==="Space"))return;
      if(e.key==="Escape"){if(exporting.current)return;setKind(null);setImmersive(false);return;}
      if(home||kind||exporting.current||e.altKey||e.metaKey||e.ctrlKey)return;
      if(e.code==="Space"){e.preventDefault();play()}else if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();select(index+(e.key==="ArrowRight"?1:-1));}
    };window.addEventListener("keydown",key);return()=>window.removeEventListener("keydown",key);
  });
  function stageViewChanged(v:StageView){
    if(playing||exporting.current)return;
    const zero=frameView({...f,offset:[0,0],scale:100},sizes[p.aspect]);
    changeFrame({rotation:v.rotation.map(x=>+x.toFixed(2)) as Key["rotation"],scale:+(100*v.scale/zero.scale).toFixed(2),offset:[Math.round((v.offset[0]-zero.offset[0])*w),Math.round((v.offset[1]-zero.offset[1])*h)]});
  }
  async function upload(file:File){
    if(!/^(image|video)\//.test(file.type))throw new Error(tr("请选择图片或视频文件","Choose an image or video file"));
    setPreview(null);patch({media:file});setHome(false);setPlaying(false);setKind(null);setLayer("screen");
  }
  async function importProject(type:"figma"|"github",url:string){
    const u=new URL(url);
    if(u.protocol!=="https:"||!(type==="figma"?["www.figma.com","figma.com"]:["github.com","www.github.com"]).includes(u.hostname))throw new Error(tr("请输入有效的项目链接","Enter a valid project link"));
    patch({source:{type,url:u.href}});setHome(false);
    notify(tr("项目链接已保存。","Project link saved."));
  }
  async function doExport(format:ExportFormat,name:string){
    if(exporting.current||library.busy)throw Error(tr("请稍后重试。","Try again in a moment."));
    setPreviewCue(0);setPlaying(false);exporting.current=true;
    try{
      if(format==="verb"){
        const {createVerb}=await import("./verb");
        const blob=await createVerb({...p,thumbnail:captureCover()??p.thumbnail});
        const link=document.createElement("a"),url=URL.createObjectURL(blob);
        link.href=url;link.download=name;document.body.append(link);link.click();link.remove();
        setTimeout(()=>URL.revokeObjectURL(url),60000);
      }else{
        if(!stage.current?.ready())throw Error(tr("请等候预览载入后再次导出。","Wait for the preview to load before exporting."));
        const {exportProject}=await import("./export");
        await exportProject(p,stage.current,t,format,name,p.renderOptions);
      }
    }finally{exporting.current=false;}
  }
  const commonFlow=<StudioFlows kind={kind} zoom={zoom} onZoom={setZoom} zoomButton={zoomButton} onClose={()=>{if(!exporting.current)setKind(null)}} model={p.device} color={p.color} onDevice={(device,color)=>{if(device!==p.device)setPreview(null);patch({device,color});setLayer("device");setTab("pose");}}
    onUpload={upload} onApplySample={()=>{if(p.media)setPreview(null);patch({media:null});setHome(false);setKind(null);}}
    onImportProject={importProject} onExport={doExport} shot={index} time={t} width={outputSize[0]} height={outputSize[1]} projectName={p.name} renderOptions={p.renderOptions} onRenderOptions={renderOptions=>patch({renderOptions})}
    asset={{name:p.media?.name??"After Hours.jpg",detail:media.detail,preview:p.media?.type.startsWith("video/")?undefined:media.url}} anchor={anchor}/>;
  return <MotionConfig reducedMotion="user">
    {home?<ProjectHome projects={library.projects} activeId={p.id} busy={library.busy||!library.ready}
      onOpen={id=>{void openProject(()=>readProject(id))}} onCreate={createProject} onImport={importVerb} onRename={library.rename}/>:
      <div className="offset-studio" inert={library.busy||!library.ready}>
      <Header workspace onHome={showHome} onWork={()=>setTab("pose")} onExport={a=>popup("export",a)}/>
      <main className="studio-grid">
        <Rail project={p} outputSize={outputSize} fps={p.renderOptions.fps} sourceUrl={media.url} detail={media.detail} layer={layer} onLayer={setLayer} onTab={setTab} onPopup={popup}/>
        <section className={"studio-viewport"+(immersive?" immersive":"")} ref={viewport} aria-label={tr("画布预览","Canvas preview")}>
          <PreviewHeader outputSize={outputSize} fps={p.renderOptions.fps} name={p.name} saved={saved} aspect={p.aspect} zoom={zoom} zoomOpen={kind==="zoom"}
            onOpenZoom={button=>{zoomButton.current=button;setKind("zoom");}}/>
          <div className="preview-well"><div className="preview-available" ref={area}>
            <div className="render-mat" style={{width:fitWidth*factor,height:fitWidth/ratio*factor}}>
              {library.ready && p.device && <PhoneStage ref={stage} modelId={p.device} media={p.media??"/scenes/poster.jpg"} shotId={sample.shotId} view={sample.view}
                fold={sample.fold} previewCue={stageReady ? previewCue : 0} {...stageAppearance(p)}
                mediaTime={t} playing={playing} interaction={tool==="pointer"?"none":tool}
                onReady={setPreview} onError={()=>setPreview(null)} onViewChange={stageViewChanged}/>}
            </div>
          </div></div>
          <div className="stage-tools"><button type="button" className="tools-circle" onClick={play} title={playing?tr("暂停","Pause"):tr("播放","Play")} aria-label={playing?tr("暂停预览","Pause preview"):tr("播放预览","Play preview")}>{playing?<span className="pause-mark"/>:<Icon name="stage-img1" size={16}/>}</button>
            <div className="tools-pill">{tools.map(([key,zh,en,icon])=><button key={key} title={tr(zh,en)} aria-label={tr(zh,en)} aria-pressed={key===tool} onClick={()=>setTool(key)}><Icon name={icon} size={key==="orbit"?20:17}/></button>)}
              <button title={tr("重置视图","Reset view")} aria-label={tr("重置视图","Reset view")} onClick={()=>{changeFrame(makePosePatch(f.pose));setZoom("适合");}}><Icon name="stage-imgIconFocus"/></button></div>
            <button className="tools-circle" title={tr("全屏","Full screen")} aria-label={tr("全屏","Full screen")} onClick={full}><Icon name="stage-imgIconExpand"/></button>
          </div>
        </section>
        <Inspector preview={preview} modelId={p.device} frame={f} index={index} last={index===p.frames.length-1} scene={p.scene} onScene={scene=>patch({scene})} tab={tab} onTab={setTab} aspect={p.aspect} onAspect={aspect=>patch({aspect})}
          onFrame={changeFrame} onPose={pose=>changeFrame(makePosePatch(pose),true)} fold={p.device==="iphoneduo"?f.fold??1:undefined} onFold={fold=>changeFrame({fold})}/>
        <Timeline fps={p.renderOptions.fps} modelId={p.device} aspect={p.aspect} frames={p.frames} index={index} time={t} playing={playing} loop={loop} onSelect={select} onSeek={seek} onPlay={play} onLoop={()=>setLoop(!loop)} onAdd={addFrame}/>
      </main>
    </div>}
    {hostedLink && handledLink.current!==agentLink && <button type="button" className="studio-notice agent-import"
      disabled={!library.ready||library.busy} onClick={importAgentLink}>
      {tr("在编辑器中打开本机工程","Open local project in the editor")}
    </button>}
    {commonFlow}{(notice||library.storageError)&&<div className="studio-notice" role="status">{notice||errorText(library.storageError)}</div>}
  </MotionConfig>;
}
