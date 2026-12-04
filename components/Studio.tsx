"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig } from "framer-motion";
import PhoneStage, {type PhoneStageHandle, type StageView} from "../bridge/PhoneStage";
import { Inspector, Timeline, POSES, PALETTES, frameTime, timelineDuration, makePosePatch, type Tab } from "./Panels";
import { Header, Rail, Icon, PreviewHeader, type Layer, type Anchor } from "./Chrome";
import { ShotThumbnails, type ShotImages } from "./ShotThumbnails";
import { ProjectHome, StudioFlows } from "./Flows";
import { newProject, readProject, writeProject, frameView, atTime, sizes, type Key, type Project } from "./project";

type Popup="device"|"import"|"export"|"project"|null;
type Tool="pointer"|"pan"|"orbit"|"zoom";
const tools: [Tool,string,string][]=[["pointer","选择","stage-imgIconMousePointer2"],["pan","平移","stage-imgIconHand"],["orbit","旋转","stage-imgIconRotate3D"],["zoom","缩放","stage-imgIconZoomIn"]];
const mediaDetails=(f:File|null)=>f?(f.type.split("/")[1]??"素材").toUpperCase():"PNG  ·  620 × 1320";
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
  const [p,setP]=useState<Project>(newProject), [hydrated,setHydrated]=useState(false), [saved,setSaved]=useState("已保存");
  const [home,setHome]=useState(false),[workspace,setWorkspace]=useState(false),[tab,setTab]=useState<Tab>("pose"),[layer,setLayer]=useState<Layer>("device");
  const [time,setTime]=useState(1), [playing,setPlaying]=useState(false), [loop,setLoop]=useState(false);
  const [kind,setKind]=useState<Popup>(null),[anchor,setAnchor]=useState<Anchor>(),[tool,setTool]=useState<Tool>("pointer"),[zoom,setZoom]=useState("适合");
  const [stageReady,setStageReady]=useState(false),[stageError,setStageError]=useState(""),[notice,setNotice]=useState("");
  const [box,setBox]=useState([1,1]),[immersive,setImmersive]=useState(false);
  const area=useRef<HTMLDivElement>(null), viewport=useRef<HTMLElement>(null),stage=useRef<PhoneStageHandle>(null),exporting=useRef(false);
  const saveChain=useRef(Promise.resolve()),skipInitialSave=useRef(true), timeRef=useRef(1);
  const [shotImages,setShotImages]=useState<ShotImages>({}),[cover,setCover]=useState<string>();
  const media=useMedia(p.media),duration=timelineDuration(p.frames),t=Math.min(duration,time),sample=atTime(p.frames,t,p.aspect),index=sample.index,f=p.frames[index];
  const [w,h]=sizes[p.aspect], ratio=w/h, fitWidth=Math.max(1,Math.min(box[0],box[1]*ratio)), factor=zoom==="适合"?1:parseInt(zoom,10)/100;
  const notify=useCallback((message:string)=>setNotice(message),[]);
  useEffect(()=>{if(notice){const id=setTimeout(()=>setNotice(""),4500);return()=>clearTimeout(id)}},[notice]);
  useEffect(()=>{
    let active=true;readProject().then(initial=>{if(active&&initial){setP(initial);setTime(frameTime(initial.frames,Math.min(1,initial.frames.length-1)));}}).catch(()=>{if(active)setSaved("未保存")}).finally(()=>{if(active)setHydrated(true)});
    return()=>{active=false};
  },[]);
  useEffect(()=>{
    if(!hydrated)return;if(skipInitialSave.current){skipInitialSave.current=false;return;}
    let current=true;setSaved("保存中");
    saveChain.current=saveChain.current.catch(()=>{}).then(()=>writeProject(p)).then(()=>{if(current)setSaved("已保存")}).catch(()=>{if(current)setSaved("未保存")});
    return()=>{current=false};
  },[p,hydrated]);
  useEffect(()=>{if(!area.current)return;const el=area.current;const obs=new ResizeObserver(([entry])=>setBox([entry.contentRect.width,entry.contentRect.height]));obs.observe(el);return()=>obs.disconnect()},[home]);
  useEffect(()=>{timeRef.current=time},[time]);
  useEffect(()=>{
    if(!playing)return;let id=0;const start=performance.now(),offset=timeRef.current;
    const tick=(now:number)=>{const elapsed=offset+(now-start)/1000;if(elapsed>=duration&&!loop){setTime(duration);setPlaying(false);return;}setTime(loop?elapsed%duration:elapsed);id=requestAnimationFrame(tick)};
    id=requestAnimationFrame(tick);return()=>cancelAnimationFrame(id);
  },[playing,duration,loop]);
  function play(){if(exporting.current||!duration)return;if(!playing&&t>=duration-.001){timeRef.current=0;setTime(0)}setPlaying(v=>!v);}
  function select(i:number,showMotion=true){setPlaying(false);setTime(frameTime(p.frames,Math.max(0,Math.min(p.frames.length-1,i))));if(showMotion)setTab("motion");}
  function seek(seconds:number){setPlaying(false);setTime(Math.min(duration,Math.max(0,seconds)))}
  function patch(v:Partial<Project>){setP(prev=>({...prev,...v}));}
  function changeFrame(delta:Partial<Key>){
    setPlaying(false);setTime(frameTime(p.frames,index));setP(prev=>({...prev,frames:prev.frames.map((k,i)=>i===index?{...k,...delta}:k)}));
  }
  function addFrame(){
    const id=crypto.randomUUID(), frames=p.frames.map(k=>({...k}));
    const insert=index+1, prior=frames[index];
    if(!prior.duration)prior.duration=1;
    frames.splice(insert,0,{...f,id,duration:insert===frames.length?0:Math.max(.2,f.duration||1)});
    patch({frames});setPlaying(false);setTime(frameTime(frames,insert));setTab("motion");
  }
  function navigate(toHome:boolean){if(toHome&&stage.current?.ready()){setCover(stage.current.capture(624,351)?.toDataURL("image/jpeg",.88));}setPlaying(false);setKind(null);setHome(toHome);setWorkspace(true);if(toHome)setStageReady(false);history.replaceState(null,"",toHome?"#home":location.pathname+location.search);}
  useEffect(()=>{if(location.hash==="#home")setHome(true)},[]);
  function popup(which:Popup,rect?:Anchor){setPlaying(false);setAnchor(rect);setKind(k=>k===which?null:which);}
  function full(){if(!viewport.current)return;if(document.fullscreenElement)void document.exitFullscreen();else if(immersive)setImmersive(false);else if(viewport.current.requestFullscreen)void viewport.current.requestFullscreen().catch(()=>setImmersive(true));else setImmersive(true);}
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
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
    if(!/^(image|video)\//.test(file.type))throw new Error("请选择图片或视频文件");
    setStageReady(false);setStageError("");patch({media:file});setHome(false);setPlaying(false);setKind(null);setLayer("screen");
  }
  async function importProject(type:"figma"|"github",url:string){
    const u=new URL(url);
    if(u.protocol!=="https:"||!(type==="figma"?["www.figma.com","figma.com"]:["github.com","www.github.com"]).includes(u.hostname))throw new Error("请输入有效的项目链接");
    patch({source:{type,url:u.href}});setHome(false);
    notify("已保存项目链接。可从 Codex 传入选中的画面，或在项目素材中导入。");
  }
  async function doExport(format:"mp4"|"png"|"jpeg",name:string){
    if(!stage.current||exporting.current)throw new Error("请等候预览载入后再次导出。");
    setPlaying(false);exporting.current=true;
    try{const {exportProject}=await import("./export");await exportProject(p,stage.current,t,format,name);}finally{exporting.current=false;}
  }
  const commonFlow=<StudioFlows kind={kind} onClose={()=>{if(!exporting.current)setKind(null)}} model={p.device} color={p.color} onDevice={(device,color)=>{if(device!==p.device)setStageReady(false);setStageError("");patch({device,color});setLayer("device");setTab("pose");}}
    onUpload={upload} onApplySample={()=>{if(p.media)setStageReady(false);patch({media:null});setHome(false);setKind(null);}}
    onImportProject={importProject} onExport={doExport} shot={index} time={t} width={w} height={h} projectName={p.name}
    asset={{name:p.media?.name??"After Hours.png",detail:media.detail,preview:p.media?.type.startsWith("video/")?undefined:media.url}} anchor={anchor}/>;
  return <MotionConfig reducedMotion="user">
    {home?<ProjectHome imageSrc={cover} onOpen={()=>navigate(false)} onImport={a=>popup("import",a)} projectName={p.name} width={w} height={h}/>:<div className="offset-studio">
      <Header workspace={workspace} onHome={()=>navigate(true)} onWork={()=>{navigate(false);setTab("pose")}} onExport={a=>popup("export",a)}/>
      <main className="studio-grid">
        <Rail project={p} sourceUrl={media.url} detail={media.detail} layer={layer} onLayer={setLayer} onTab={setTab} onPopup={popup}/>
        <section className={"studio-viewport"+(immersive?" immersive":"")} ref={viewport} aria-label="画布预览">
          <PreviewHeader name={p.name} saved={saved} aspect={p.aspect} zoom={zoom} onZoom={setZoom}/>
          <div className="preview-well"><div className="preview-available" ref={area}>
            <div className="render-mat" style={{width:fitWidth*factor,height:fitWidth/ratio*factor}}>
              <PhoneStage ref={stage} modelId={p.device} media={p.media??"/scenes/poster.jpg"} shotId={sample.shotId} view={sample.view}
                color={p.color||undefined} fold={sample.fold} background={p.scene.palette===0?"copper":PALETTES[p.scene.palette].color}
                sceneSettings={{key:p.scene.key/100,ambient:p.scene.ambient/100,focus:p.scene.focus,range:p.scene.range,blur:p.scene.blur/100}}
                mediaTime={t} playing={playing} interaction={tool==="pointer"?"none":tool}
                onReady={()=>{setStageReady(true);setStageError("")}} onError={setStageError} onViewChange={stageViewChanged}/>
              {!stageReady&&!p.media&&!stageError&&<img className="render-loading" alt="" src={"/scenes/"+POSES[f.pose].key+".jpg"}/>}
            </div>
          </div></div>
          <div className="stage-tools"><button type="button" className="tools-circle" onClick={play} title={playing?"暂停":"播放"} aria-label={playing?"暂停预览":"播放预览"}>{playing?<span className="pause-mark"/>:<Icon name="stage-img1" size={16}/>}</button>
            <div className="tools-pill">{tools.map(([key,name,icon])=><button key={key} title={name} aria-label={name} aria-pressed={key===tool} onClick={()=>setTool(key)}><Icon name={icon} size={key==="orbit"?20:17}/></button>)}
              <button title="重置视图" aria-label="重置视图" onClick={()=>{changeFrame(makePosePatch(f.pose));setZoom("适合");}}><Icon name="stage-imgIconFocus"/></button></div>
            <button className="tools-circle" title="全屏" aria-label="全屏" onClick={full}><Icon name="stage-imgIconExpand"/></button>
          </div>
        </section>
        <Inspector modelId={p.device} frame={f} index={index} last={index===p.frames.length-1} scene={p.scene} onScene={scene=>patch({scene})} tab={tab} onTab={setTab} aspect={p.aspect} onAspect={aspect=>patch({aspect})}
          onFrame={changeFrame} onPose={pose=>changeFrame(makePosePatch(pose))} fold={p.device==="iphoneduo"?f.fold??1:undefined} onFold={fold=>changeFrame({fold})}/>
        <Timeline modelId={p.device} frames={p.frames.map(k=>shotImages[k.id]?{...k,thumbnail:shotImages[k.id]}:k)} index={index} time={t} playing={playing} loop={loop} onSelect={select} onSeek={seek} onPlay={play} onLoop={()=>setLoop(!loop)} onAdd={addFrame}/>
      </main>
    </div>}
    {!home&&<ShotThumbnails project={p} onImages={setShotImages}/>}
    {commonFlow}{notice&&<div className="studio-notice" role="status">{notice}</div>}
  </MotionConfig>;
}
