"use client";
import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import type { Aspect, Tab } from "./Panels";
import { sizes, type Project } from "./project";

export function Icon({name,size=17}: {name:string; size?:number}) {
  return <img className="studio-icon" alt="" aria-hidden="true" src={"/shell/"+name+".svg"} width={size} height={size} draggable={false}/>;
}
export type Anchor={left:number;top:number;right:number;bottom:number};
export const anchorOf=(el:HTMLElement):Anchor=>{const {left,top,right,bottom}=el.getBoundingClientRect();return {left,top,right,bottom};};
export type Layer="device"|"screen"|"environment";
export const deviceLabels: Record<string,string>={iphoneair:"Air",iphone18pro:"18 Pro",iphone18promax:"18 Pro Max",iphoneduo:"Duo",iphone17:"17",iphone17pro:"17 Pro",iphone17promax:"17 Pro Max",ipadpro11:"Pro 11″",ipadpro13:"Pro 13″",ipadmini:"mini"};
export function Header({workspace,onHome,onWork,onExport}:{workspace:boolean;onHome:()=>void;onWork:()=>void;onExport:(a:Anchor)=>void}){
  const [hover,setHover]=useState("");const reduce=useReducedMotion();
  return <header className="studio-nav flex items-center justify-between">
    <nav aria-label="主导航" className="flex items-center gap-2">{[["主页","top-img",onHome],["工作区","top-img1",onWork]].map(([label,icon,fn])=>{
      const active=(workspace&&label==="工作区")||hover===label;
      return <motion.button type="button" key={String(label)} aria-label={String(label)} onHoverStart={()=>setHover(String(label))} onHoverEnd={()=>setHover("")} onFocus={()=>setHover(String(label))} onBlur={()=>setHover("")} animate={{width:active?(label==="主页"?74:85):36}} transition={{duration:reduce?0:.32,ease:[.2,.84,.2,1]}} onClick={fn as ()=>void} className={"studio-nav-pill"+(active?" chosen":"")}><Icon name={String(icon)}/><span aria-hidden="true">{active?String(label):""}</span></motion.button>;
    })}</nav><button className="studio-export-button" aria-label="导出" title="导出" onClick={e=>onExport(anchorOf(e.currentTarget))}><Icon name="top-imgIcon"/></button>
  </header>
}
type RailProps={project:Project;layer:Layer;sourceUrl:string;detail:string;onLayer:(l:Layer)=>void;onTab:(t:Tab)=>void;onPopup:(type:"device"|"project"|"import",a:Anchor)=>void};
export function Rail({project,layer,sourceUrl,detail,onLayer,onTab,onPopup}:RailProps){
  const [w,h]=sizes[project.aspect], name=project.media?.name??"After Hours";
  const isVideo=project.media?.type.startsWith("video/");
  return <aside className="studio-rail">
    <div className="studio-heading"><h2>项目素材</h2><button className="studio-import" title="导入素材" aria-label="导入素材" onClick={e=>onPopup("import",anchorOf(e.currentTarget))}><Icon name="side-img"/><span>导入</span></button></div>
    <div className="asset-list"><button className="asset-row" onClick={e=>{onLayer("screen");onPopup("import",anchorOf(e.currentTarget))}}>
      {isVideo?<video src={sourceUrl} muted preload="metadata"/>:<img alt="" src={sourceUrl}/>}<span><b>{name}</b><small>{detail}</small></span></button>
      <button className="source-import" onClick={e=>onPopup("project",anchorOf(e.currentTarget))}><Icon name="side-imgIconPlus" size={15}/>导入 Figma/GitHub 项目</button>
      {project.source&&<a className="project-source" href={project.source.url} target="_blank" rel="noreferrer">{project.source.type==="github"?"GitHub":"Figma"} 项目 ↗</a>}
    </div>
    <div className="studio-heading"><h2>场景图层</h2></div>
    <div className="layer-list">{(["device","screen","environment"] as Layer[]).map((l,i)=><button key={l} className={"layer"+(l===layer?" selected":"")} onClick={e=>{onLayer(l);if(l==="device")onPopup("device",anchorOf(e.currentTarget));else if(l==="screen")onPopup("import",anchorOf(e.currentTarget));else onTab("scene");}}>
      <Icon name={["side-imgIconBox","side-imgIconImage","side-imgIconSun"][i]} size={16}/><span>{["设备模型","屏幕内容","摄影棚环境"][i]}</span>{!i&&<><small>{deviceLabels[project.device]??project.device}</small><Icon name="side-img2" size={13}/></>}
    </button>)}</div>
    <div className="rail-output"><div><Icon name="side-imgIconMonitor" size={15}/>输出画布</div><dl><dt>{w} × {h}</dt><dd>{project.aspect}</dd><dt>帧率</dt><dd>30 fps</dd></dl></div>
  </aside>
}
export function PreviewHeader({name,saved,aspect,zoom,onZoom}:{name:string;saved:string;aspect:Aspect;zoom:string;onZoom:(v:string)=>void}){
  const [w,h]=sizes[aspect];
  return <div className="preview-heading"><div className="breadcrumbs"><Icon name="stage-imgIconFolderOpen"/><span>工作区</span><Icon name="stage-imgIconChevronRight" size={13}/><b>{name}</b><small><Icon name="stage-imgIconCheck" size={13}/>{saved}</small></div>
    <div className="preview-meta"><Icon name="stage-imgIconFrame"/><strong>画布预览</strong><code>{aspect}　/　{w} × {h}　/　30 fps</code></div>
    <label className="preview-zoom"><select value={zoom} onChange={e=>onZoom(e.target.value)} aria-label="预览比例">{["适合","50%","75%","100%","125%"].map(k=><option key={k}>{k}</option>)}</select><Icon name="stage-imgIconChevronDown" size={13}/></label>
  </div>;
}
