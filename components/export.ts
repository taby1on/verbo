import type { PhoneStageHandle } from "../bridge/PhoneStage";
import { atTime, type Project } from "./project";
import { timelineDuration } from "./Panels";
import { DEFAULT_RENDER_OPTIONS, normalizeRenderOptions, renderDimensions, encodingSettings, type RenderOptions } from "./render-options";

function download(blob:Blob, filename:string) {
  const url=URL.createObjectURL(blob), a=document.createElement("a");
  a.download=filename;a.href=url;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export async function exportProject(project:Project, stage:PhoneStageHandle, time:number, format:"mp4"|"png"|"jpeg", name:string, options:RenderOptions=DEFAULT_RENDER_OPTIONS) {
  if(!stage.ready())throw new Error("3D 预览正在载入，请稍后重试。");
  const settings=normalizeRenderOptions(options);
  const [w,h]=renderDimensions(project.aspect,settings.resolution);
  const {fps}=settings,{bitrate,supersample}=encodingSettings(w,h,settings);
  const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext("2d",{alpha:false});if(!ctx)throw new Error("浏览器无法创建导出画布");
  const draw=async(t:number)=>{
    const f=atTime(project.frames,t,project.aspect);
    stage.applyFrame({shotId:f.shotId,view:f.view,fold:f.fold,playing:false,mediaTime:t});
    if(project.media?.type.startsWith("video/"))await stage.seekMedia(t);
    const rendered=stage.capture();
    if(!rendered)throw new Error("设备画面尚未就绪");
    ctx.drawImage(rendered,0,0,w,h);
  };
  const filename=name.replace(/\.(mp4|png|jpe?g)$/i,"")+"."+(format==="jpeg"?"jpg":format);
  stage.beginCapture(w,h,supersample);
  try{
    if(format!=="mp4"){
      await draw(time);const blob=await new Promise<Blob|null>(r=>canvas.toBlob(r,"image/"+format,.95));
      if(!blob)throw new Error("图片编码失败");download(blob,filename);return;
    }
    const {Output,Mp4OutputFormat,BufferTarget,CanvasSource,canEncodeVideo}=await import("mediabunny");
    const codec="avc";
    if(!await canEncodeVideo(codec,{width:w,height:h,bitrate,frameRate:fps}))throw new Error("当前请求的分辨率或帧率不受浏览器的 H.264 编码器支持。请降低分辨率或帧率。");
    const output=new Output({format:new Mp4OutputFormat({fastStart:"in-memory"}),target:new BufferTarget()});
    const track=new CanvasSource(canvas,{codec,bitrate,keyFrameInterval:1});output.addVideoTrack(track,{frameRate:fps});await output.start();
    try{
      const frames=Math.max(1,Math.ceil(timelineDuration(project.frames)*fps));
      for(let i=0;i<frames;i++){await draw(i/fps);await track.add(i/fps,1/fps);if(i%5===0)await new Promise(r=>setTimeout(r,0));}
      await output.finalize();
    }catch(error){await output.cancel().catch(()=>{});throw error;}
    if(!output.target.buffer)throw new Error("未能生成视频");download(new Blob([output.target.buffer],{type:"video/mp4"}),filename);
  }finally{
    stage.endCapture();
    const f=atTime(project.frames,time,project.aspect);stage.applyFrame({shotId:f.shotId,view:f.view,fold:f.fold,playing:false,mediaTime:time});
    if(project.media?.type.startsWith("video/"))await stage.seekMedia(time);
  }
}
