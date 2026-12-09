"use client";
import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { SettingsButton, useLocale } from "./i18n";
import type { Aspect, Tab } from "./Panels";
import { sizes, type Project } from "./project";

export function Icon({name,size=17}: {name:string; size?:number}) {
  return <img className="studio-icon" alt="" aria-hidden="true" src={"/shell/"+name+".svg"} width={size} height={size} draggable={false}/>;
}
export type Anchor={left:number;top:number;right:number;bottom:number};
export const anchorOf=(el:HTMLElement):Anchor=>{const {left,top,right,bottom}=el.getBoundingClientRect();return {left,top,right,bottom};};
export type Layer="device"|"screen"|"environment";
export const deviceLabels: Record<string,string>={iphoneair:"Air",iphone18pro:"18 Pro",iphone18promax:"18 Pro Max",iphoneduo:"Duo",iphone17:"17",iphone17e:"17e",iphone17pro:"17 Pro",iphone17promax:"17 Pro Max",ipadpro11:"Pro 11″",ipadpro13:"Pro 13″",ipadmini:"mini"};
export function Header({workspace,onHome,onWork,onExport}:{workspace:boolean;onHome:()=>void;onWork:()=>void;onExport:(a:Anchor)=>void}){
  const [hover,setHover]=useState("");const reduce=useReducedMotion();
  const {t,locale} = useLocale();
  const links = [
    {label: t("主页", "Home"), icon: "top-img", action: onHome, selected: !workspace},
    {label: t("工作区", "Workspace"), icon: "top-img1", action: onWork, selected: workspace},
  ];
  return <header className="studio-nav flex items-center justify-between">
    <nav aria-label={t("主导航", "Main navigation")} className="flex items-center gap-2">
      {links.map(({label,icon,action,selected}) => {
        const active = selected || hover === icon;
        const width = icon === "top-img" ? 78 : locale === "en" ? 112 : 85;
        return <motion.button type="button" key={icon} aria-label={label} aria-current={selected ? "page" : undefined}
          onHoverStart={() => setHover(icon)} onHoverEnd={() => setHover("")} onFocus={() => setHover(icon)} onBlur={() => setHover("")}
          animate={{width:active ? width : 36}} transition={{duration:reduce ? 0 : .32,ease:[.2,.84,.2,1]}}
          onClick={action} className={"studio-nav-pill"+(active?" chosen":"")}>
          <Icon name={icon}/><span aria-hidden="true">{active ? label : ""}</span>
        </motion.button>;
      })}
      <SettingsButton/>
    </nav>
    <button className="studio-export-button" aria-label={t("导出", "Export")} title={t("导出", "Export")} onClick={e=>onExport(anchorOf(e.currentTarget))}><Icon name="top-imgIcon"/></button>
  </header>;
}
type OutputMeta = {outputSize?: readonly [number,number];fps?:number};
type RailProps=OutputMeta & {project:Project;layer:Layer;sourceUrl:string;detail:string;onLayer:(l:Layer)=>void;onTab:(t:Tab)=>void;onPopup:(type:"device"|"project"|"import",a:Anchor)=>void};
export function Rail({project,layer,sourceUrl,detail,onLayer,onTab,onPopup,outputSize,fps=30}:RailProps){
  const {t}=useLocale();
  const [w,h]=outputSize??sizes[project.aspect], name=project.media?.name??"After Hours";
  const isVideo=project.media?.type.startsWith("video/");
  return <aside className="studio-rail">
    <div className="studio-heading"><h2>{t("项目素材","Project assets")}</h2><button className="studio-import" title={t("导入素材","Import media")} aria-label={t("导入素材","Import media")} onClick={e=>onPopup("import",anchorOf(e.currentTarget))}><Icon name="side-img"/><span>{t("导入","Import")}</span></button></div>
    <div className="asset-list"><button className="asset-row" onClick={e=>{onLayer("screen");onPopup("import",anchorOf(e.currentTarget))}}>
      {isVideo?<video src={sourceUrl} muted preload="metadata"/>:<img alt="" src={sourceUrl}/>}<span><b>{name}</b><small>{detail}</small></span></button>
      <button className="source-import" onClick={e=>onPopup("project",anchorOf(e.currentTarget))}><Icon name="side-imgIconPlus" size={15}/>{t("导入 Figma/GitHub 项目","Link Figma / GitHub")}</button>
      {project.source&&<a className="project-source" href={project.source.url} target="_blank" rel="noreferrer">{project.source.type==="github"?"GitHub":"Figma"} {t("项目","project")} ↗</a>}
    </div>
    <div className="studio-heading"><h2>{t("场景图层","Scene layers")}</h2></div>
    <div className="layer-list">{(["device","screen","environment"] as Layer[]).map((l,i)=><button key={l} className={"layer"+(l===layer?" selected":"")} onClick={e=>{onLayer(l);if(l==="device")onPopup("device",anchorOf(e.currentTarget));else if(l==="screen")onPopup("import",anchorOf(e.currentTarget));else onTab("scene");}}>
      <Icon name={["side-imgIconBox","side-imgIconImage","side-imgIconSun"][i]} size={16}/><span>{[t("设备模型","Device"),t("屏幕内容","Screen content"),t("摄影棚环境","Studio")][i]}</span>{!i&&<><small>{deviceLabels[project.device]??project.device}</small><Icon name="side-img2" size={13}/></>}
    </button>)}</div>
    <div className="rail-output"><div><Icon name="side-imgIconMonitor" size={15}/>{t("输出画布","Output canvas")}</div><dl><dt>{w} × {h}</dt><dd>{project.aspect}</dd><dt>{t("帧率","Frame rate")}</dt><dd>{fps} fps</dd></dl></div>
  </aside>
}
export function PreviewHeader({name,saved,aspect,zoom,zoomOpen,onOpenZoom,outputSize,fps=30}:OutputMeta & {name:string;saved:string;aspect:Aspect;zoom:string;zoomOpen:boolean;onOpenZoom:(button:HTMLButtonElement)=>void}){
  const {t}=useLocale();
  const [w,h]=outputSize??sizes[aspect];
  return <div className="preview-heading"><div className="breadcrumbs"><Icon name="stage-imgIconFolderOpen"/><span>{t("工作区","Workspace")}</span><Icon name="stage-imgIconChevronRight" size={13}/><b>{name}</b><small><Icon name="stage-imgIconCheck" size={13}/>{saved}</small></div>
    <div className="preview-meta"><Icon name="stage-imgIconFrame"/><strong>{t("画布预览","Canvas preview")}</strong><code>{aspect}　/　{w} × {h}　/　{fps} fps</code></div>
    <button type="button" className="preview-zoom" aria-label={t("预览比例","Preview zoom")} aria-haspopup="listbox"
      aria-describedby="studio-zoom-value" aria-expanded={zoomOpen} aria-controls={zoomOpen?"studio-zoom-options":undefined}
      onClick={e=>onOpenZoom(e.currentTarget)} onKeyDown={e=>{
        if(e.key==="ArrowDown"||e.key==="ArrowUp"){e.preventDefault();onOpenZoom(e.currentTarget);}
      }}>
      <span id="studio-zoom-value">{zoom==="适合"?t("适合","Fit"):zoom}</span><Icon name="stage-imgIconChevronDown" size={13}/>
    </button>
  </div>;
}
