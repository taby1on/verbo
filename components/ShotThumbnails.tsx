"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import PhoneStage, {type PhoneStageHandle} from "../bridge/PhoneStage";
import {DEFAULT_SCENE, PALETTES, POSES, frameTime} from "./Panels";
import {frameView, sizes, type Project} from "./project";

export type ShotImages = Record<string,string>;

// Keep the authored key art for unedited presets. Render user changes from the
// same 3D pipeline, separately from the visible playhead and its media decoder.
export function ShotThumbnails({project,onImages}:{project:Project;onImages:(images:ShotImages)=>void}){
  const stage=useRef<PhoneStageHandle>(null),cache=useRef(new Map<string,string>());
  const [request,setRequest]=useState(0),[ready,setReady]=useState(0);
  const specifications=useMemo(()=>{
    const p=project, customScene=p.aspect!=="16:9"||JSON.stringify(p.scene)!==JSON.stringify(DEFAULT_SCENE);
    return p.frames.map((f,i)=>{
      const pose=POSES[f.pose],time=p.media?.type.startsWith("video/")?frameTime(p.frames,i):0;
      const changed=!!p.media||customScene||!!p.color||f.fold!==undefined||f.scale!==100||f.offset.some(Boolean)||f.rotation.some((n,j)=>n!==pose.rotation[j]);
      const key=JSON.stringify([p.device,p.color,p.scene,p.aspect,pose.key,f.rotation,f.offset,f.scale,f.fold,time]);
      return {id:f.id,key,changed,time,frame:{shotId:pose.key,fold:f.fold??1,view:frameView(f,sizes[p.aspect])}};
    });
  },[project]);
  useEffect(()=>{cache.current.clear();},[project.media]);
  useEffect(()=>{
    setReady(0);setRequest(0);
    const existing=()=>Object.fromEntries(specifications.filter(s=>s.changed&&cache.current.has(s.key)).map(s=>[s.id,cache.current.get(s.key)!]));
    onImages(existing());
    if(!specifications.some(s=>s.changed&&!cache.current.has(s.key)))return;
    const timer=setTimeout(()=>setRequest(n=>n+1),350);return()=>clearTimeout(timer);
  },[specifications,onImages]);
  useEffect(()=>{
    if(!request||!ready||!stage.current?.ready())return;
    let active=true;const api=stage.current;
    (async()=>{
      const [w,h]=sizes[project.aspect],width=Math.round(240*Math.min(1,w/h)),height=Math.round(width*h/w);
      for(const s of specifications){
        if(!active)return;
        if(!s.changed||cache.current.has(s.key))continue;
        api.applyFrame({...s.frame,playing:false,mediaTime:s.time});
        if(project.media?.type.startsWith("video/"))await api.seekMedia(s.time);
        if(!active)return;
        const image=api.capture(width,height)?.toDataURL("image/jpeg",.86);
        if(image)cache.current.set(s.key,image);
        await new Promise(r=>setTimeout(r,0));
      }
      if(active){
        const used=new Set(specifications.map(s=>s.key));
        for(const key of cache.current.keys())if(!used.has(key))cache.current.delete(key);
        onImages(Object.fromEntries(specifications.filter(s=>s.changed&&cache.current.has(s.key)).map(s=>[s.id,cache.current.get(s.key)!])));setRequest(0);
      }
    })().catch(()=>{if(active)setRequest(0)});
    return()=>{active=false};
  },[request,ready,specifications,project,onImages]);
  if(!request)return null;
  const scene=project.scene,[w,h]=sizes[project.aspect];
  return <div aria-hidden="true" inert style={{position:"fixed",left:"-10000px",top:0,width:240,height:240*h/w,pointerEvents:"none"}}>
    <PhoneStage ref={stage} modelId={project.device} media={project.media??"/scenes/poster.jpg"} color={project.color||undefined}
      background={scene.palette===0?"copper":PALETTES[scene.palette].color} sceneSettings={{key:scene.key/100,ambient:scene.ambient/100,focus:scene.focus,range:scene.range,blur:scene.blur/100}}
      onReady={()=>setReady(v=>v+1)} onError={()=>setRequest(0)} interaction="none"/>
  </div>;
}
