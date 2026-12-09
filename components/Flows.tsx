"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, FormEvent, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import { useLocale } from "./i18n";
import { FRAME_RATES, QUALITIES, RESOLUTIONS, type RenderOptions } from "./render-options";
import { loadDeviceCatalog } from "./device-catalog";
import "./Flows.css";

export type FlowKind = "import" | "project" | "device" | "export" | "zoom" | null;
export type FlowAnchor = Pick<DOMRect, "left" | "right" | "top" | "bottom">;
export type ExportFormat = "png" | "jpeg" | "mp4" | "verb";
type Source = "figma" | "github";
type FlowProps = {
  kind: FlowKind;
  zoom:string;
  onZoom:(value:string)=>void;
  zoomButton:RefObject<HTMLButtonElement|null>;
  onClose: () => void;
  model: string;
  color: string;
  onDevice: (model: string, color: string) => void;
  onUpload: (file: File) => void | Promise<void>;
  onApplySample: () => void;
  onImportProject: (source: Source, url: string) => void | Promise<void>;
  onExport: (format: ExportFormat, filename: string) => Promise<void>;
  renderOptions: RenderOptions;
  onRenderOptions: (value: RenderOptions) => void;
  shot: number; time: number; width: number; height: number;
  projectName?: string;
  asset?: { name: string; detail: string; preview?: string };
  anchor?: FlowAnchor | null;
};

function Icon({name, size}: {name: string; size: number}) {
  return <img className="of-icon" src={'/flows/' + name + '.svg'} alt="" width={size} height={size} draggable={false} />;
}

type Finish = {key: string; label: string; hex: string};
type Model = {id: string; label: string; name: string};
type Group = {label: string; key: string; models: Model[]; finishes: Finish[]; defaultFinish: string};
const finishNames:Record<string,string>={ice:"Ice blue",gold:"Gold",black:"Black",silver:"Silver",wine:"Burgundy",mist:"Mist",graphite:"Graphite",white:"White",navy:"Navy",lilac:"Lilac",sage:"Sage"};
const FINISHES: Record<string,Finish> = Object.fromEntries([
  ["ice","冰蓝","#c3e1ed"],["gold","浅金","#ded0b2"],["black","曜黑","#3f4043"],["silver","银白","#eaeae8"],
  ["wine","酒红","#793449"],["mist","雾蓝","#b5c0dc"],["graphite","石墨","#5b5e64"],["white","瓷白","#ece9e3"],
  ["navy","深蓝","#3e5269"],["lilac","淡紫","#cbb3d7"],["sage","鼠尾草","#b0bf97"]
].map(([key,label,hex])=>[key,{key,label,hex}]));
function group(key:string,label:string,models:string[][],colors:string[],defaultFinish:string):Group {
  return {key,label,models:models.map(([id,label,name])=>({id,label,name})),finishes:colors.map(x=>FINISHES[x]),defaultFinish};
}
const GROUPS = [
  group("p18","iPhone 18",[["iphone18pro","Pro","iPhone 18 Pro"],["iphone18promax","Max","iPhone 18 Pro Max"]],["wine","mist","graphite","white"],"wine"),
  group("duo","iPhone Duo",[["iphoneduo","Duo","iPhone Duo"]],["white","navy"],"white"),
  group("p17","iPhone 17",[["iphone17","17","iPhone 17"],["iphone17pro","Pro","iPhone 17 Pro"],["iphone17promax","Max","iPhone 17 Pro Max"],["iphone17e","17e","iPhone 17e"]],["lilac","mist","sage","black","white"],"lilac"),
  group("air","iPhone Air",[["iphoneair","Air","iPhone Air"]],["ice","gold","black","silver"],"silver"),
  group("pad","iPad",[["ipadpro11","11″","iPad Pro 11″"],["ipadpro13","13″","iPad Pro 13″"],["ipadmini","mini","iPad mini"]],["silver","graphite"],"silver")
];
function availableGroups(models: {id: string; name: string}[]) {
  const installed = new Map(models.map(model => [model.id,model.name]));
  const groups = GROUPS.map(family => ({
    ...family,
    models: family.models.filter(m => installed.has(m.id)).map(m => ({...m, name: installed.get(m.id)!})),
  })).filter(family => family.models.length);
  const known = new Set(groups.flatMap(g => g.models.map(m => m.id)));
  for (const model of models) {
    if (!known.has(model.id)) {
      groups.push({key:model.id, label:model.name, models:[{...model, label:model.name}], finishes:[], defaultFinish:""});
    }
  }
  return groups;
}
export function deviceName(id:string){return GROUPS.flatMap(group=>group.models).find(model=>model.id===id)?.name ?? id;}

function Heading({children,onClose}: {children:ReactNode;onClose:()=>void}) {
  const {t}=useLocale();
  return <div className="of-heading"><h2>{children}</h2><button title={t("关闭","Close")} aria-label={t("关闭","Close")} onClick={onClose} type="button"><Icon name="close" size={16}/></button></div>;
}
function Segments<T extends string>({label,value,items,onSelect}: {label:string;value:T;items:[T,string][];onSelect:(id:T)=>void}) {
  return <div className="of-segments" role="group" aria-label={label}>{items.map(([key,text])=><button key={key} type="button" aria-pressed={key===value} onClick={()=>onSelect(key)}>{text}</button>)}</div>;
}
function Device({model,color,onDevice,onClose}:Pick<FlowProps,"model"|"color"|"onDevice"|"onClose">){
  const {t,errorText}=useLocale();
  const [groups,setGroups]=useState<Group[]>();
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    loadDeviceCatalog().then(({models})=>{if(active)setGroups(availableGroups(models));})
      .catch(e=>{if(active)setError(String(e.message));});
    return ()=>{active=false;};
  },[]);
  const family=groups?.find(g=>g.models.some(m=>m.id===model));
  const selected=family?.models.find(m=>m.id===model);
  const finish=family?.finishes.find(f=>f.hex.toLowerCase()===color.toLowerCase()) ?? FINISHES[family?.defaultFinish ?? ""];
  return <><Heading onClose={onClose}>{t("设备模型","Device model")}</Heading>
    {!groups && <p className="of-sub" role={error?"alert":"status"}>{error?errorText(error):t("正在载入机型…","Loading devices…")}</p>}
    {groups && <div className="of-device-cols">
      <div className="of-families" role="group" aria-label={t("设备系列","Device family")}>{groups.map(item=>
        <button key={item.key} aria-pressed={item===family} onClick={()=>{if(item!==family)onDevice(item.models[0].id,FINISHES[item.defaultFinish]?.hex ?? "");}}>{item.label}</button>)}</div>
      <div className="of-config">{!family?<p>{t("请选择可用的机型以替换","Select an installed device to replace")} {deviceName(model)}.</p>:<>
        {family.models.length>1?<><label>{family.key==="pad"?t("尺寸","Size"):t("型号","Model")}</label>
          <Segments label={t("型号","Model")} value={model} items={family.models.map(m=>[m.id,m.label])} onSelect={id=>onDevice(id,finish?.hex ?? "")}/></>:<h3>{selected?.name}</h3>}
        {family.finishes.length>0&&<><label>{t("机身配色","Finish")}</label><div className="of-finishes" role="group" aria-label={t("机身配色","Finish")}>{family.finishes.map(f=>
          <button key={f.key} aria-pressed={f.key===finish?.key} onClick={()=>{onDevice(model,f.hex);onClose();}}><span><Icon name={family.key+"-"+f.key} size={27}/></span>{t(f.label,finishNames[f.key])}</button>)}</div></>}
      </>}</div>
    </div>}
    {selected && <footer className="of-device-foot"><span>{t("当前设备","Device")}</span><b>{selected.name}{finish && " · "+t(finish.label,finishNames[finish.key])}</b></footer>}
  </>;
}

function ImportFile({asset,onUpload,onApplySample,onClose}:Pick<FlowProps,"asset"|"onUpload"|"onApplySample"|"onClose">) {
  const {t,errorText}=useLocale();
  const input=useRef<HTMLInputElement>(null);
  const [selected,select]=useState<File | null>(null);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  function choose(file?:File) {
    if(!file)return;
    if(!/^(image|video)\//.test(file.type)){setError(t("请选择图片或视频文件","Choose an image or video file"));return;}
    select(file);setError("");
  }
  async function apply() {
    setBusy(true);setError("");
    try {
      if(selected) await onUpload(selected);
      else if(!asset || asset.preview === "/scenes/poster.jpg") onApplySample();
      onClose();
    }catch(e){setError(errorText(e,t("素材读取失败","Couldn’t read the media")));setBusy(false)}
  }
  return <><Heading onClose={onClose}>{t("导入素材","Import media")}</Heading>
    <input type="file" ref={input} hidden accept="image/*,video/*" onChange={e=>choose(e.target.files?.[0])}/>
    <button className="of-drop" onClick={()=>input.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(e.dataTransfer.files[0])}}><Icon name="drop" size={27}/><span><b>{selected?.name || t("选择图片或视频","Choose an image or video")}</b><small>{selected?t("更换","Replace"):t("或拖放文件到这里","or drop a file here")}</small></span></button>
    <p className="of-sub">{selected?t("已选素材","Selected media"):t("项目素材","Project media")}</p>
    {selected?<button className="of-file-apply" disabled={busy} onClick={apply}>{busy?t("正在应用…","Applying…"):t("应用到屏幕","Apply to screen")}</button>:
      <div className="of-file-row">{(!asset || asset.preview) && <img src={asset?.preview || "/scenes/poster.jpg"} alt=""/>}<span><b>{asset?.name || "After Hours.png"}</b><small>{asset?.detail || "PNG  ·  620 × 1320"}</small></span><button disabled={busy} onClick={apply}>{t("应用","Apply")}</button></div>}
    {error && <p role="alert" className="of-error">{error}</p>}
  </>;
}

const SOURCES:Record<Source,{name:string;label:string;placeholder:string;example:string}> = {
  figma:{name:"Figma",label:"文件链接",placeholder:"figma.com/design/…",example:"https://www.figma.com/design/your-file-id/Project?node-id=0-1"},
  github:{name:"GitHub",label:"仓库地址",placeholder:"github.com/owner/repo",example:"https://github.com/example/after-hours"}
};
function normalizeLink(source:Source,value:string):URL | undefined {
  try{
    const u=new URL(/^https?:\/\//i.test(value.trim())?value.trim():"https://"+value.trim());
    if(u.protocol!=="https:"||u.username||u.password||u.port)return;
    const pieces=u.pathname.split("/").filter(Boolean);
    if(source==="figma" && /^(www\.)?figma\.com$/.test(u.hostname) && /^(design|file|proto)$/.test(pieces[0]) && pieces[1])return u;
    if(source==="github" && u.hostname==="github.com" && pieces.length>=2)return u;
  }catch{}
}
function ProjectImport({onImportProject,onClose}:Pick<FlowProps,"onImportProject"|"onClose">) {
  const {t,errorText}=useLocale();
  const [source,setSource]=useState<Source>("figma");
  const [inputs,setInputs]=useState({figma:"",github:""}),[busy,setBusy]=useState(false),[done,setDone]=useState(""),[error,setError]=useState("");
  const info=SOURCES[source],value=inputs[source],link=normalizeLink(source,value),inputId=useId();
  async function add(e:FormEvent){
    e.preventDefault();if(!link||busy)return; setBusy(true);setError("");
    try{await onImportProject(source,link.href);const parts=link.pathname.split("/").filter(Boolean);
      setDone(decodeURIComponent((source==="figma"?parts[2]||parts[1]:parts[1])||info.name).replace(/-/g," "));}
    catch(e){setError(errorText(e,t("链接未能添加","Couldn’t add the link")))}finally{setBusy(false)}
  }
  if(done)return <><Heading onClose={onClose}>{t("项目已添加","Reference added")}</Heading><div className="of-link-receipt"><Icon name="project-folder" size={17}/><span><b>{done}</b><small>{info.name} · {t("项目链接","Project link")}</small></span></div><button className="of-confirm" onClick={onClose}>{t("完成","Done")}</button></>;
  return <form onSubmit={add}><Heading onClose={onClose}>{t("导入项目链接","Import a project link")}</Heading>
    <Segments label={t("导入来源","Source")} value={source} items={[["figma","Figma"],["github","GitHub"]]} onSelect={s=>{setSource(s);setError("")}}/>
    <div className="of-url-label"><label htmlFor={inputId}>{t(info.label,source==="figma"?"File link":"Repository URL")}</label><button type="button" onClick={()=>setInputs({...inputs,[source]:info.example})}>{t("使用示例","Use example")}</button></div>
    <input className="of-url" id={inputId} autoComplete="off" spellCheck={false} value={value} placeholder={info.placeholder} onChange={e=>setInputs({...inputs,[source]:e.target.value})}/>
    <button className="of-confirm" disabled={!link||busy} type="submit">{busy?t("正在添加…","Adding…"):t("导入项目","Add reference")}</button>{error&&<p role="alert" className="of-error">{error}</p>}
  </form>;
}

function Export({onClose,onExport,shot,time,width,height,projectName="After Hours",renderOptions,onRenderOptions}:
  Pick<FlowProps,"onClose"|"onExport"|"shot"|"time"|"width"|"height"|"projectName"|"renderOptions"|"onRenderOptions">) {
  const {t,errorText}=useLocale();
  const [type,setType]=useState<"video"|"frame"|"project">("video"),[still,setStill]=useState<"png"|"jpeg">("png");
  const [busy,setBusy]=useState(false),[receipt,setReceipt]=useState<{name:string;detail:string}|null>(null),[error,setError]=useState("");
  const format=type==="video"?"mp4":type==="project"?"verb":still;
  const tag="K"+String(shot+1).padStart(2,"0"), size=width+" × "+height;
  const basename=(projectName.trim()||"Project").replace(/[\u0000-\u001f<>:"/\\|?*]/g,"_");
  const filename=(type==="frame"?basename+"-"+tag:basename)+"."+(format==="jpeg"?"jpg":format);
  async function run(){
    if(busy)return;
    setError("");setBusy(true);
    try{
      await onExport(format,filename);
      const detail=type==="project"?t("可编辑的 .verb 工程","Editable .verb project"):
        [format.toUpperCase(),size,type==="video"?renderOptions.fps+" FPS":tag].join("   /   ");
      setReceipt({name:filename,detail});
    }catch(e){setError(errorText(e,t("导出失败，请重试","Export failed. Try again.")))}
    finally{setBusy(false)}
  }
  const qualityNames = {standard:t("标准","Standard"),high:t("高","High"),maximum:t("最高","Maximum")};
  if(receipt)return <div className="of-receipt" role="status"><Heading onClose={onClose}><Icon name="check" size={18}/>{t("导出完成","Export complete")}</Heading><p>{receipt.name}</p><small>{receipt.detail}</small></div>;
  return <><Heading onClose={onClose}>{t("导出作品","Export")}</Heading>
    <fieldset disabled={busy}><Segments label={t("交付类型","Export type")} value={type}
      items={[["video",t("视频","Video")],["frame",t("当前帧","Frame")],["project",t("工程","Project")]]}
      onSelect={v=>{setType(v);setError("")}}/>
    <div className="of-format"><span>{t("文件格式","Format")}</span>{type==="frame"?
      <Segments<"png"|"jpeg"> label={t("图片编码","Image format")} value={still} items={[["png","PNG"],["jpeg","JPEG"]]} onSelect={setStill}/>:
      <b>{type==="project"?".verb":"MP4  /  H.264"}</b>}</div>
    {type!=="project"&&<>
      <label className="of-option"><span>{t("分辨率","Resolution")}</span><select aria-label={t("分辨率","Resolution")} value={renderOptions.resolution} onChange={e=>onRenderOptions({...renderOptions,resolution:Number(e.target.value) as RenderOptions["resolution"]})}>
        {RESOLUTIONS.map(n=><option key={n} value={n}>{n===2160?"2160p · 4K":n+"p"}</option>)}</select></label>
      {type==="video"&&<label className="of-option"><span>{t("帧率","Frame rate")}</span><select aria-label={t("帧率","Frame rate")} value={renderOptions.fps} onChange={e=>onRenderOptions({...renderOptions,fps:Number(e.target.value) as RenderOptions["fps"]})}>
        {FRAME_RATES.map(n=><option key={n} value={n}>{n} fps</option>)}</select></label>}
      <label className="of-option"><span>{t("画质","Quality")}</span><select aria-label={t("画质","Quality")} value={renderOptions.quality} onChange={e=>onRenderOptions({...renderOptions,quality:e.target.value as RenderOptions["quality"]})}>
        {QUALITIES.map(q=><option key={q} value={q}>{qualityNames[q]}</option>)}</select></label>
    </>}
    {type==="project"&&<p className="of-package-note">{t("包含屏幕素材、设备、镜头关键帧和导出设置，可在主页导入。","Includes screen media, device, camera keyframes and export settings. Open it from Home.")}</p>}
    <dl className="of-specs">{type!=="project"&&<><dt>{t("输出尺寸","Dimensions")}</dt><dd>{size}</dd></>}
      {type==="frame"&&<><dt>{t("当前帧","Frame")}</dt><dd>{tag+" · "+time.toFixed(2)+" s"}</dd></>}
      <dt>{t("文件名","Filename")}</dt><dd>{filename}</dd></dl>
    <button className="of-confirm" disabled={busy} onClick={run}>{busy?t("正在导出…","Exporting…"):type==="video"?t("导出视频","Export video"):type==="frame"?t("导出当前帧","Export frame"):t("下载工程","Download project")}</button>
    </fieldset>{error&&<p role="alert" className="of-error">{error}</p>}
  </>;
}

const zoomLevels=["适合","50%","75%","100%","125%"];

function ZoomOptions({zoom,onZoom,onClose}:Pick<FlowProps,"zoom"|"onZoom"|"onClose">) {
  const {t}=useLocale();
  return zoomLevels.map((level,index)=>
    <button key={level} type="button" role="option" aria-selected={level===zoom} tabIndex={-1}
      onClick={()=>{onZoom(level);onClose();}} onKeyDown={e=>{
        const last=zoomLevels.length-1;
        let next=index;
        switch(e.key){
          case "ArrowDown": next=Math.min(last,index+1);break;
          case "ArrowUp": next=Math.max(0,index-1);break;
          case "Home": next=0;break;
          case "End": next=last;break;
          default:return;
        }
        e.preventDefault();e.stopPropagation();
        e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="option"]')[next]?.focus();
      }}>
      <span>{level==="适合"?t("适合","Fit"):level}</span>
      {level===zoom&&<Icon name="check" size={14}/>}
    </button>);
}

function position(kind:NonNullable<FlowKind>,anchor:FlowAnchor|null|undefined,w:number,h:number):CSSProperties {
  const width=Math.min(w-24,kind==="zoom"?132:kind==="device"?362:316), max=(v:number,min:number,upper:number)=>Math.max(min,Math.min(v,upper));
  let x=14,y=284, height=210;
  if(kind==="zoom" && anchor){
    height=zoomLevels.length*32+12;
    x=anchor.right-width;
    y=anchor.bottom+6;
    if(y+height>h-8 && anchor.top>=height+14)y=anchor.top-height-6;
  }
  if(kind==="export"){x=w-width-20;y=59;height=386}
  if(kind==="import"){x=16;y=120;height=198;if(anchor){x=anchor.left>w/2?anchor.right-width:16;y=anchor.bottom+10}}
  if(kind==="project"&&anchor){x=anchor.left+2;y=anchor.bottom+10}
  if(kind==="device"){x=240;y=305;height=242;if(anchor){x=anchor.right+36;y=(anchor.top+anchor.bottom)/2-77}}
  return {left:max(x,12,w-width-12),top:max(y,8,h-height-8),width,maxHeight:h-16};
}
const popIn={
  zoom:{scale:.96,x:0,y:-3},device:{scale:.82,x:-14,y:13.86},import:{scale:.84,x:26.88,y:-9},
  project:{scale:.84,x:15.04,y:-9},export:{scale:.84,x:47.68,y:-8}
};
export function StudioFlows(props:FlowProps) {
  const {t}=useLocale();
  const reduced=useReducedMotion();
  const [size,setSize]=useState([1440,944]);
  const [zoomAnchor,setZoomAnchor]=useState<FlowAnchor|null>(null);
  const dialog=useRef<HTMLDivElement>(null),close=useRef(props.onClose);
  useEffect(()=>{close.current=props.onClose},[props.onClose]);
  useLayoutEffect(()=>{
    if(!props.kind)return;
    const isZoom=props.kind==="zoom";
    const trigger=isZoom?props.zoomButton.current:(document.activeElement instanceof HTMLElement?document.activeElement:null);
    const update=()=>{
      setSize([window.innerWidth,window.innerHeight]);
      if(isZoom && trigger)setZoomAnchor(trigger.getBoundingClientRect());
    };
    update();
    const selected=isZoom?dialog.current?.querySelector<HTMLElement>('[aria-selected="true"]'):null;
    if(selected)selected.focus({preventScroll:true});
    const focus=selected?undefined:window.requestAnimationFrame(()=>dialog.current?.focus({preventScroll:true}));
    let restoreFocus=true;
    function key(e:KeyboardEvent){
      if(e.key==="Escape"){e.stopPropagation();close.current();return}
      if(e.key!=="Tab"||!dialog.current)return;
      if(isZoom){
        restoreFocus=false;
        trigger?.focus({preventScroll:true});
        close.current();
        return;
      }
      const targets=Array.from(dialog.current.querySelectorAll<HTMLElement>("button:not(:disabled),select:not(:disabled),input:not([hidden]):not(:disabled)"));
      const first=targets[0],last=targets.at(-1);
      if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last?.focus()}
      if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
    }
    window.addEventListener("resize",update);
    if(isZoom)window.addEventListener("scroll",update,true);
    document.addEventListener("keydown",key,true);
    return ()=>{
      if(focus!==undefined)window.cancelAnimationFrame(focus);
      window.removeEventListener("resize",update);
      if(isZoom)window.removeEventListener("scroll",update,true);
      document.removeEventListener("keydown",key,true);
      if(restoreFocus)trigger?.focus({preventScroll:true});
    };
  },[props.kind,props.zoomButton]);
  if(!props.kind)return null;
  const kind=props.kind;
  const isZoom=kind==="zoom";
  const label={
    zoom:t("预览比例","Preview zoom"),device:t("设备模型","Device model"),export:t("导出作品","Export"),
    project:t("导入项目链接","Import a project link"),import:t("导入素材","Import media")
  }[kind];
  const popup=<div className="of-scrim" onPointerDown={e=>{if(e.target===e.currentTarget)props.onClose()}}>
    <motion.div ref={dialog} key={kind} tabIndex={-1} className={"of-popup of-"+kind}
      id={isZoom?"studio-zoom-options":undefined} role={isZoom?"listbox":"dialog"}
      aria-label={label} aria-modal={isZoom?undefined:true}
      initial={reduced?false:{opacity:.05,...popIn[kind]}} animate={{scale:1,x:0,y:0,opacity:1}}
      transition={{duration:reduced ? 0 : isZoom ? .14 : .34,delay:reduced ? 0 : .01,ease:[.18,.88,.24,1.31]}}
      style={{...position(kind,isZoom?zoomAnchor:props.anchor,size[0],size[1]),transformOrigin:isZoom?"top right":"top left"}}>
      {isZoom?<ZoomOptions {...props}/>:kind==="export"?<Export {...props}/>:kind==="device"?<Device {...props}/>:kind==="project"?<ProjectImport {...props}/>:<ImportFile {...props}/>}
    </motion.div>
  </div>;
  return isZoom && document.fullscreenElement?createPortal(popup,document.fullscreenElement):popup;
}
