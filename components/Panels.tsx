'use client';

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import './Panels.css';

export type Tab = 'pose' | 'scene' | 'motion';
export type Aspect = '16:9' | '9:16' | '4:3' | '1:1';
export type Ease = 'linear' | 'smooth' | 'accelerate';
export type Curve = [number, number, number, number];
type Rotation = [number, number, number];
export type PanelFrame = {
  id: string; pose: number; rotation: Rotation; offset: [number, number];
  scale: number; duration: number; ease: Ease; bezier?: Curve; thumbnail?: string;
};
export type SceneSettings = {palette: number; key: number; ambient: number; focus: number; range: number; blur: number};
export const DEFAULT_SCENE: SceneSettings = {palette: 0, key: 72, ambient: 38, focus: .4, range: .85, blur: 34};
export const PALETTES = [
  {name:'琥珀棚光', en:'AMBER STUDIO', color:'#d49b67'},
  {name:'冷灰棚光', en:'COOL GREY', color:'#9da3b2'},
  {name:'鼠尾草绿', en:'SAGE STUDIO', color:'#6c7f72'},
  {name:'暖白棚光', en:'IVORY STUDIO', color:'#dbd6c8'},
];
export const POSES: {name:string; key:string; rotation:Rotation}[] = [
  {name:'正面', key:'front', rotation:[3,3,0]}, {name:'悬浮', key:'hero', rotation:[-11,-25,17]},
  {name:'特写', key:'detail', rotation:[-22,-39,-19]}, {name:'掠过', key:'glide', rotation:[28,43,29]},
  {name:'侧面', key:'edge', rotation:[9,-64,6]}, {name:'落幅', key:'rest', rotation:[-15,18,-9]},
];
export const CURVES:Record<Ease,Curve> = {linear:[0,0,1,1], smooth:[88/246,0,122/246,1], accelerate:[.55,0,1,.45]};
export function makePosePatch(pose:number): Pick<PanelFrame,'pose'|'rotation'|'offset'|'scale'> {
  return {pose, rotation:[...POSES[pose].rotation], offset:[0,0], scale:100};
}
export const DEFAULT_FRAMES: PanelFrame[] = POSES.map((_,i)=>({
  ...makePosePatch(i), id:'K'+String(i+1).padStart(2,'0'), duration:i===POSES.length-1?0:1, ease:'smooth'
}));
export function frameTime(frames:PanelFrame[],index:number) {
  return frames.slice(0,index).reduce((t,frame)=>t+frame.duration,0);
}
export function timelineDuration(frames: PanelFrame[]) { return frameTime(frames,frames.length); }
const clamp = (v:number,min:number,max:number) => Math.min(max,Math.max(min,v));
function Icon({name,size=17}:{name:string;size?:number}) {
  return <img className="op-icon" alt="" draggable={false} src={'/panels/'+name+'.svg'} width={size} height={size}/>;
}
function Heading({icon,children}:{icon:string; children:React.ReactNode}) {
  return <h3 className="op-heading"><Icon name={icon}/>{children}</h3>;
}
const DEVICE_ATLAS = ['iphoneair','iphone18pro','iphone18promax','iphoneduo','iphone17','iphone17pro','iphone17promax','ipadpro11','ipadpro13','ipadmini'];

function Thumb({pose,thumbnail,modelId}:{pose:number;thumbnail?:string;modelId?:string}) {
  const key=POSES[pose].key;
  const cell=DEVICE_ATLAS.indexOf(modelId??'iphoneair');
  return <span className="op-thumb" aria-hidden="true">
    {cell>0 && !thumbnail
      ? <span className="op-model-sprite" style={{
          backgroundImage:'url(/panels/'+key+'-models.jpg)',
          backgroundPosition:(cell%2)*100+'% '+Math.floor(cell/2)*25+'%',
        }}/>
      : <><img alt="" draggable={false} src={thumbnail || '/scenes/'+key+'.jpg'}/>
        {!thumbnail && <img alt="" draggable={false} src={'/panels/air-'+key+'.svg'}/>}</>}
  </span>;
}

function NumberField({label,prefix,value,unit='',min,max,step=1,digits,onChange}:{
  label:string;prefix:string;value:number;unit?:string;min:number;max:number;step?:number;digits?:number;onChange:(v:number)=>void;
}) {
  const [draft,setDraft]=useState<string|null>(null);
  const format=(v:number)=>(digits===undefined?String(v):v.toFixed(digits));
  function commit() {
    if(draft!==null && draft.trim()!=='' && Number.isFinite(Number(draft)))onChange(clamp(Number(draft),min,max));
    setDraft(null);
  }
  return <label className="op-field">
    <span>{prefix}</span>
    <input type="text" inputMode="decimal" aria-label={label} autoComplete="off" spellCheck={false}
      value={draft===null?format(value).replace('-','−')+unit:draft}
      onFocus={e=>{setDraft(format(value)); const input=e.currentTarget;requestAnimationFrame(()=>input.select());}}
      onChange={e=>setDraft(e.target.value.replace('−','-'))} onBlur={commit}
      onKeyDown={e=>{
        if(e.key==='Enter'){e.currentTarget.blur();return;}
        if(e.key==='ArrowUp'||e.key==='ArrowDown'){
          e.preventDefault(); const v=clamp((Number(draft)||0)+(e.key==='ArrowUp'?step:-step),min,max);
          setDraft(format(+v.toFixed(3))); onChange(+v.toFixed(3));
        }
      }}
    />
  </label>;
}

function Range({label,value,min=0,max=100,step=1,unit='%',digits=0,onChange}:{
  label:string;value:number;min?:number;max?:number;step?:number;unit?:string;digits?:number;onChange:(v:number)=>void;
}) {
  const id=useId();
  return <div className="op-range" style={{'--progress':((value-min)*100/(max-min))+'%'} as CSSProperties}>
    <div><label htmlFor={id}>{label}</label><output htmlFor={id}>{value.toFixed(digits)}{unit}</output></div>
    <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={e=>onChange(Number(e.target.value))}/>
  </div>;
}

type InspectorProps={
  tab:Tab;onTab:(tab:Tab)=>void;frame:PanelFrame;index:number;scene:SceneSettings;
  onScene:(s:SceneSettings)=>void;aspect:Aspect;onAspect:(a:Aspect)=>void;
  onFrame:(patch:Partial<PanelFrame>)=>void;onPose:(pose:number)=>void;
  fold?:number;onFold?:(v:number)=>void;last?:boolean;modelId?:string;
};

function PoseInspector({frame,onFrame,onPose,aspect,onAspect,fold,onFold,modelId}:InspectorProps) {
  return <>
    <section className="op-section op-pose-section">
      <Heading icon="rotate">设备姿态</Heading><p className="op-muted op-preset-caption">预设</p>
      <div className="op-presets">{POSES.map((p,i)=><button key={p.key} className="op-preset" aria-pressed={frame.pose===i} onClick={()=>onPose(i)}>
        <Thumb pose={i} modelId={modelId}/><span className="op-preset-name">{p.name}</span>
      </button>)}</div>
    </section>
    <section className="op-section op-transform">
      <Heading icon="axis">空间变换</Heading><p className="op-muted">旋转</p>
      <div className="op-fields">{(['X','Y','Z'] as const).map((key,i)=>
        <NumberField key={key} label={'旋转 '+key} prefix={key} min={-360} max={360} value={frame.rotation[i]} unit="°"
          onChange={v=>{const rotation:Rotation=[...frame.rotation];rotation[i]=v;onFrame({rotation});}}/>
      )}</div>
      <p className="op-muted op-position-caption">位移</p>
      <div className="op-fields">{(['X','Y'] as const).map((key,i)=>
        <NumberField key={key} label={'位移 '+key} prefix={key} min={-4096} max={4096} value={frame.offset[i]} unit=" px"
          onChange={v=>{const offset:[number,number]=[...frame.offset];offset[i]=v;onFrame({offset});}}/>
      )}</div>
      <Range label="缩放" value={frame.scale} min={25} max={170} onChange={scale=>onFrame({scale})}/>
      {fold!==undefined&&onFold && <Range label="折叠角度" value={Math.round(fold*180)} min={0} max={180} step={.1} unit="°" onChange={v=>onFold(v/180)}/>}
    </section>
    <section className="op-section op-aspect"><Heading icon="frame">画布比例</Heading>
      <div className="op-aspect-buttons">{(['16:9','9:16','4:3','1:1'] as const).map(a=><button aria-pressed={a===aspect} onClick={()=>onAspect(a)} key={a}>{a}</button>)}</div>
    </section>
  </>;
}

function SceneInspector({scene,onScene}:InspectorProps) {
  const active=PALETTES[scene.palette]||PALETTES[0];
  const patch=(v:Partial<SceneSettings>)=>onScene({...scene,...v});
  return <>
    <section className="op-section op-studio"><Heading icon="sun">摄影棚背景</Heading>
      <h4>{active.name}</h4><p>{active.en}</p>
      <div className="op-swatches">{PALETTES.map((p,i)=><button key={p.color} title={p.name} aria-label={p.name} aria-pressed={scene.palette===i} onClick={()=>patch({palette:i})}><span style={{background:p.color}}/></button>)}</div>
    </section>
    <section className="op-section op-scene-sliders"><Heading icon="sun">灯光</Heading>
      <Range label="主光强度" value={scene.key} onChange={key=>patch({key})}/>
      <Range label="环境光" value={scene.ambient} onChange={ambient=>patch({ambient})}/>
    </section>
    <section className="op-section op-scene-sliders"><Heading icon="aperture">镜头虚化</Heading>
      <Range label="对焦距离" value={scene.focus} max={1} step={.01} digits={2} unit=" m" onChange={focus=>patch({focus})}/>
      <Range label="清晰范围" value={scene.range} max={1} step={.01} digits={2} unit=" m" onChange={range=>patch({range})}/>
      <Range label="虚化强度" value={scene.blur} onChange={blur=>patch({blur})}/>
    </section>
  </>;
}

function CurveEditor({value,onChange}:{value:Curve;onChange:(b:Curve)=>void}) {
  const [width,height]=[246,66];
  const handle=useRef<0|2|null>(null);
  const pos=(e:PointerEvent<SVGSVGElement>)=>{
    const r=e.currentTarget.getBoundingClientRect();
    return [clamp(((e.clientX-r.left)*278/r.width-14)/width,0,1),clamp((77-(e.clientY-r.top)*95/r.height)/height,0,1)];
  };
  const px=(n:number)=>14+n*width, py=(n:number)=>77-n*height;
  const move=(point:number[],i:0|2)=>{
    const curve:Curve=[...value]; curve[i]=point[0];curve[i+1]=point[1];onChange(curve);
  };
  return <svg className="op-curve" viewBox="0 0 278 95" preserveAspectRatio="none" aria-label="缓动曲线编辑器" role="group"
    onPointerDown={e=>{
      const p=pos(e);
      const d=(i:number)=>Math.hypot((value[i]-p[0])*width,(value[i+1]-p[1])*height);
      handle.current=d(0)<=d(2)?0:2; e.currentTarget.setPointerCapture(e.pointerId); move(p,handle.current);
    }}
    onPointerMove={e=>{if(handle.current!==null)move(pos(e),handle.current);}}
    onLostPointerCapture={()=>{handle.current=null;}} onPointerUp={()=>{handle.current=null;}}>
    <path d="M14.5 14V76.5H264" fill="none" stroke="#343538"/>
    <path d={'M14 77 C'+px(value[0])+' '+py(value[1])+','+px(value[2])+' '+py(value[3])+',260 11'} fill="none" stroke="#f4c960" strokeWidth="2.5"/>
    <g className="op-curve-handles">
      <path d={'M14 77 L'+px(value[0])+' '+py(value[1])+' M260 11 L'+px(value[2])+' '+py(value[3])} fill="none" stroke="#999b9f" strokeDasharray="3 3"/>
      {([0,2] as const).map((i,k)=><circle key={i} cx={px(value[i])} cy={py(value[i+1])} r="4" fill="#f4f2ed" stroke="#f4c960"
        tabIndex={0} role="button" aria-label={'曲线控制点 '+(k+1)+'，方向键调整'}
        onKeyDown={e=>{const step=e.shiftKey?.1:.01;if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
          e.preventDefault();e.stopPropagation();const x=value[i]+(e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0);
          const y=value[i+1]+(e.key==='ArrowDown'?-step:e.key==='ArrowUp'?step:0); move([clamp(x,0,1),clamp(y,0,1)],i);
        }}/>)}
    </g>
  </svg>;
}

function MotionInspector({frame,index,onFrame,last,modelId}:InspectorProps) {
  const curve=frame.bezier||CURVES[frame.ease];
  return <>
    <section className="op-section op-current"><Heading icon="diamond">当前关键帧</Heading>
      <div className="op-frame-name"><strong>{'K'+String(index+1).padStart(2,'0')}</strong><span>{POSES[frame.pose].name}</span></div>
      <div className="op-current-image"><Thumb pose={frame.pose} thumbnail={frame.thumbnail} modelId={modelId}/></div>
    </section>
    <section className="op-section op-transition"><Heading icon="spline">{last?'结束停留':'过渡到下一帧'}</Heading>
      <div className="op-duration"><span>时长</span><NumberField label="关键帧时长" prefix="s" value={frame.duration} min={last?0:.1} max={60} step={.1} digits={1} onChange={duration=>onFrame({duration})}/></div>
      <p>缓动曲线</p><CurveEditor value={curve} onChange={bezier=>onFrame({bezier})}/>
      <div className="op-ease-buttons">{(['linear','smooth','accelerate'] as const).map((ease,i)=>
        <button key={ease} aria-pressed={ease===frame.ease&&!frame.bezier} onClick={()=>onFrame({ease,bezier:undefined})}>{['线性','平滑','加速'][i]}</button>)}</div>
    </section>
    <div className="op-shortcut"><Icon name="keyboard"/>← →　切换关键帧</div>
  </>;
}

export function Inspector(props:InspectorProps) {
  return <aside className="op-inspector" aria-label="属性检查器">
    <header className="op-inspector-heading">属性检查器<Icon name="settings"/></header>
    <nav className="op-tabs" aria-label="属性面板"><div>{(['pose','scene','motion'] as const).map((t,i)=>
      <button key={t} aria-pressed={props.tab===t} onClick={()=>props.onTab(t)}>{['姿态','场景','动画'][i]}</button>
    )}</div></nav>
    <div className="op-inspector-scroll" key={props.tab}>
      {props.tab==='pose'?<PoseInspector {...props}/>:props.tab==='scene'?<SceneInspector {...props}/>:<MotionInspector {...props}/>}
    </div>
  </aside>;
}

export type TimelineProps = {
  frames:PanelFrame[];index:number;time:number;playing:boolean;loop:boolean;modelId?:string;
  onSelect:(i:number)=>void;onSeek:(t:number)=>void;onPlay:()=>void;onLoop:()=>void;onAdd:()=>void;
};
export function Timeline({frames,index,time,playing,loop,onSelect,onSeek,onPlay,onLoop,onAdd,modelId}:TimelineProps) {
  const duration=timelineDuration(frames);
  const scroll=useRef<HTMLDivElement>(null), track=useRef<HTMLDivElement>(null), pointer=useRef(false);
  const [railWidth,setRailWidth]=useState(870);
  useEffect(()=>{
    const el=scroll.current;if(!el)return;
    const measure=()=>setRailWidth(Math.max(1,el.clientWidth-38));measure();
    const observer=new ResizeObserver(measure);observer.observe(el);return ()=>observer.disconnect();
  },[]);
  // One second occupies the width of one of the six reference cells at 1440px.
  const pxPerSec=Math.max(100,Math.min(185,railWidth/6));
  const starts=useMemo(()=>{
    let time=0;
    return frames.map(frame=>{const x=time*pxPerSec;time+=frame.duration;return x;});
  },[frames,pxPerSec]);
  const lastStart=starts[starts.length-1]||0;
  const width=Math.max(railWidth, duration*pxPerSec+4,lastStart+pxPerSec);
  const marker=clamp(time,0,duration)*pxPerSec;
  const seek=(e:PointerEvent<HTMLDivElement>)=>{const el=track.current;if(el)onSeek(clamp((e.clientX-el.getBoundingClientRect().left)/pxPerSec,0,duration));};
  useEffect(()=>{
    const el=scroll.current;if(!el)return;
    const right=el.scrollLeft+el.clientWidth-36;
    if(marker>right||marker<el.scrollLeft)el.scrollLeft=marker>right?marker-el.clientWidth/2:Math.max(0,marker-20);
  },[marker]);
  return <section className="op-timeline" aria-label="关键帧时间轴">
    <header><Heading icon="waypoints">关键帧时间轴</Heading>
      <span className="op-total"><Icon name="film" size={15}/>{duration.toFixed(2).padStart(5,'0')} s</span>
      <button className="op-add-key" onClick={onAdd}><Icon name="add-key" size={15}/>关键帧</button>
    </header>
    <div className="op-timeline-body">
      <div className="op-timeline-side">
        <div className="op-transport">
          <button className="op-back" aria-label="回到开头" onClick={()=>onSeek(0)}><Icon name="back" size={16}/></button>
          <button className="op-play" aria-label={playing?'暂停':'播放'} onClick={onPlay}>{playing?<span className="op-pause-icon"/>:<Icon name="play"/>}</button>
          <button className="op-loop" aria-label="循环播放" aria-pressed={loop} onClick={onLoop}><Icon name="repeat" size={16}/></button>
          <span className="op-time">{time.toFixed(2)} s</span>
        </div>
        <div className="op-track-name"><Icon name="diamond-amber" size={16}/>设备姿态</div>
      </div>
      <div className="op-track-scroll" ref={scroll}><div className="op-track" style={{width}} ref={track}>
        <div className="op-ruler" tabIndex={0} role="slider" aria-label="播放头" aria-valuemin={0} aria-valuemax={duration} aria-valuenow={Number(time.toFixed(2))}
          onPointerDown={e=>{pointer.current=true;e.currentTarget.setPointerCapture(e.pointerId);seek(e);}}
          onPointerMove={e=>{if(pointer.current)seek(e);}} onLostPointerCapture={()=>pointer.current=false}
          onKeyDown={e=>{const step=e.shiftKey?1:1/30;if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();e.stopPropagation();onSeek(clamp(time+(e.key==='ArrowLeft'?-step:step),0,duration));}}}>
          {Array.from({length:Math.floor(duration)+1},(_,i)=><span className="op-second" key={i} style={{left:i*pxPerSec,width:pxPerSec}}>
            {String(i).padStart(2,'0')} s<i/>{i<duration&&[1,2,3].filter(q=>i+q/4<=duration).map(q=><b key={q} style={{left:q*25+'%'}}/>)}</span>)}
        </div>
        {frames.map((f,i)=>{
          const space=i===frames.length-1?pxPerSec:f.duration*pxPerSec;
          const cardWidth=Math.max(4,Math.min(126,space- Math.min(19,space*.13)));
          return <button className="op-track-key" key={f.id} style={{left:starts[i],width:cardWidth}} aria-label={'K'+String(i+1).padStart(2,'0')+' '+POSES[f.pose].name}
            aria-pressed={index===i} onClick={()=>onSelect(i)}>
            <span className="op-key-preview"><Thumb pose={f.pose} thumbnail={f.thumbnail} modelId={modelId}/><span className="op-key-id">{'K'+String(i+1).padStart(2,'0')}</span></span>
            <span className="op-key-name">{POSES[f.pose].name}</span>
          </button>;
        })}
        <span className="op-playhead" style={{left:marker}} aria-hidden="true"/>
      </div></div>
    </div>
  </section>;
}
