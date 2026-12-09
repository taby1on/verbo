'use client';

import {forwardRef,useCallback,useEffect,useImperativeHandle,useRef,useState} from 'react';
import type {CSSProperties} from 'react';
import {useLocale} from '../components/i18n';

export type StageView = {rotation: [number,number,number]; scale:number; offset:[number,number]};
export type PresentedPose = {view:StageView;fold:number};
export type StagePreview = {
  getSnapshot():PresentedPose|null;
  subscribe(listener:()=>void):()=>void;
};
export type StageTransition = {from:string;to:string;progress:number;bezier?:[number,number,number,number];fromView?:Partial<StageView>;toView?:Partial<StageView>};
export type StageSceneSettings = {key?:number; ambient?:number; focus?:number; range?:number; blur?:number};
export type StageFrame = {
  shotId?:string;view?:Partial<StageView>;transition?:StageTransition|null;background?:string;color?:string;
  interaction?:'orbit'|'pan'|'zoom'|'none';fold?:number;sceneSettings?:StageSceneSettings;
  mediaTime?:number;playing?:boolean;previewCue?:number;
};
export type PhoneStageHandle = {
  ready(): boolean;
  beginCapture(width:number,height:number,supersample:number):void;
  endCapture():void;
  capture(width?:number,height?:number):HTMLCanvasElement|null;
  applyFrame(frame:StageFrame):void;
  seekMedia(seconds:number):Promise<void>;
};
type StageAPI = {
  preview:StagePreview;
  beginCapture(width:number,height:number,supersample:number):void;endCapture():void;
  apply(frame:StageFrame):void;capture(width?:number,height?:number):HTMLCanvasElement;
  setMedia(media:File|Blob|string|null):Promise<void>;seekMedia(seconds:number):Promise<void>;
};
type StageWindow = Window & {offsetStage?:StageAPI;offsetStageError?:string};
export type PhoneStageProps=StageFrame & {
  modelId?:string;media?:File|Blob|string|null;className?:string;style?:CSSProperties;
  onReady?:(preview:StagePreview)=>void;onError?:(message:string)=>void;onViewChange?:(view:StageView)=>void;
};
const aliases:Record<string,string>={air:'iphoneair',p18:'iphone18pro',p18max:'iphone18promax',duo:'iphoneduo',p17:'iphone17',p17pro:'iphone17pro',p17max:'iphone17promax',pad11:'ipadpro11',pad13:'ipadpro13',mini:'ipadmini'};

export const PhoneStage=forwardRef<PhoneStageHandle,PhoneStageProps>(function PhoneStage(
  {modelId,media='/scenes/poster.jpg',className,style,onReady,onError,onViewChange,...frame},ref
){
  const {t,errorText}=useLocale();
  const model=modelId && (aliases[modelId]||modelId);
  const iframe=useRef<HTMLIFrameElement>(null),runtime=useRef<StageAPI|null>(null);
  const [attached,setAttached]=useState<StageAPI|null>(null);
  const appliedMedia=useRef(false);
  const listeners=useRef<(()=>void)|null>(null);
  const [error,setError]=useState('');
  const latest=useRef({onReady,onError,onViewChange,frame,media});
  useEffect(()=>{latest.current={onReady,onError,onViewChange,frame,media};});
  const fail=useCallback((message:string)=>{setError(message);latest.current.onError?.(message);},[]);
  useImperativeHandle(ref,()=>({
    ready:()=>Boolean(runtime.current&&appliedMedia.current),
    beginCapture:(width,height,supersample)=>runtime.current?.beginCapture(width,height,supersample),
    endCapture:()=>runtime.current?.endCapture(),
    capture:(width,height)=>runtime.current?.capture(width,height)??null,
    applyFrame:changes=>runtime.current?.apply({...changes,previewCue:0}),
    seekMedia:seconds=>runtime.current?.seekMedia(seconds)??Promise.resolve(),
  }),[]);
  useEffect(()=>{
    return ()=>{listeners.current?.();listeners.current=null;runtime.current=null;appliedMedia.current=false;};
  },[model]);
  useEffect(()=>{
    const lightingShortcut=(e:KeyboardEvent)=>{
      if(e.repeat||e.defaultPrevented||e.code!=='KeyL'||!e.shiftKey||e.altKey||!(e.metaKey||e.ctrlKey))return;
      const child=iframe.current?.contentWindow;if(!child||!runtime.current||iframe.current?.closest('[inert]'))return;
      e.preventDefault();
      child.document.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,cancelable:true,
        code:'KeyL',key:'L',shiftKey:true,ctrlKey:e.ctrlKey,metaKey:e.metaKey}));
    };
    window.addEventListener('keydown',lightingShortcut);return()=>window.removeEventListener('keydown',lightingShortcut);
  },[]);
  const handleLoad=()=>{
    listeners.current?.();appliedMedia.current=false;
    const win=iframe.current?.contentWindow as StageWindow|null;
    if(!win)return;
    const ready=()=>{
      if(win.offsetStageError){fail(win.offsetStageError);return;}
      const api=win.offsetStage;if(!api)return;
      runtime.current=api;setError('');api.apply(latest.current.frame);setAttached(api);
    };
    const change=(e:Event)=>latest.current.onViewChange?.((e as CustomEvent<StageView>).detail);
    win.addEventListener('stage-initialized',ready);
    win.addEventListener('stage-view-change',change);
    listeners.current=()=>{
      win.removeEventListener('stage-initialized',ready);
      win.removeEventListener('stage-view-change',change);
    };
    ready();
  };
  // Send undefined optional fields too, so clearing a pose, color or transition
  // restores its default after a user edits another shot.
  useEffect(()=>{
    runtime.current?.apply({shotId:frame.shotId,view:frame.view,transition:frame.transition,background:frame.background,color:frame.color,
      interaction:frame.interaction,fold:frame.fold,previewCue:frame.previewCue,sceneSettings:frame.sceneSettings,mediaTime:frame.mediaTime,playing:frame.playing});
  });
  useEffect(()=>{
    if(!attached||attached!==runtime.current)return;
    let cancelled=false;appliedMedia.current=false;setError('');
    const source=typeof media==='string'?new URL(media,document.baseURI).href:media;
    attached.setMedia(source).then(()=>{
      if(cancelled||runtime.current!==attached)return;
      attached.apply(latest.current.frame);appliedMedia.current=true;latest.current.onReady?.(attached.preview);
    }).catch((e:unknown)=>{
      if(!cancelled&&runtime.current===attached)fail(e instanceof Error?e.message:String(e));
    });
    return ()=>{cancelled=true;appliedMedia.current=false;};
  },[model,media,attached,fail]);
  return <div className={className} style={{position:'relative',width:'100%',height:'100%',overflow:'hidden',...style}}>
    <iframe ref={iframe} key={model} title={t('3D 设备预览','3D device preview')} src={'/phone-stage/stage.html'+(model?'?model='+encodeURIComponent(model):'')}
      onLoad={handleLoad} allow="autoplay" style={{border:0,display:'block',width:'100%',height:'100%',background:'transparent'}}/>
    {error&&<span role="alert" style={{position:'absolute',inset:'auto 8px 8px',color:'#f5ede4',background:'#251f20e8',borderRadius:5,padding:'6px 9px',fontSize:12}}>{errorText(error)}</span>}
  </div>;
});
export default PhoneStage;
