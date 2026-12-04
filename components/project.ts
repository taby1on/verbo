import type { Aspect, PanelFrame, SceneSettings } from "./Panels";
import { CURVES, DEFAULT_FRAMES, DEFAULT_SCENE, POSES, frameTime, timelineDuration } from "./Panels";

export type Key = PanelFrame & { fold?: number };
export type Project = {
  version: 1; name: string; device: string; color: string; aspect: Aspect;
  frames: Key[]; scene: SceneSettings; media: File | null;
  source?: {type: "figma" | "github"; url: string};
};
export function newProject(): Project {
  return {version:1,name:"After Hours",device:"iphoneair",color:"",aspect:"16:9",
    frames:structuredClone(DEFAULT_FRAMES),scene:{...DEFAULT_SCENE},media:null};
}
export const sizes: Record<Aspect,[number,number]> = {
  "16:9":[1920,1080],"9:16":[1080,1920],"4:3":[1440,1080],"1:1":[1080,1080],
};
const compositions = [
  [.98,.5,.49],[.99,.5,.48],[1.55,.53,.58],[.96,.47,.5],[1.05,.49,.5],[.99,.5,.49],
];
export function frameView(f: Key, size: [number,number]) {
  const [factor,x,y]=compositions[f.pose];
  return {rotation:f.rotation,scale:factor*f.scale/100,offset:[x+f.offset[0]/size[0],y+f.offset[1]/size[1]] as [number,number]};
}
function bezier(t:number, x1:number,y1:number,x2:number,y2:number) {
  const at=(p:number,a:number,b:number)=>3*(1-p)*(1-p)*p*a+3*(1-p)*p*p*b+p*p*p;
  let lo=0,hi=1;
  for(let i=0;i<18;i++){const m=(lo+hi)/2;if(at(m,x1,x2)<t)lo=m;else hi=m;}
  return at((lo+hi)/2,y1,y2);
}
export function atTime(frames:Key[],seconds:number,aspect:Aspect) {
  const t=Math.max(0,Math.min(seconds,timelineDuration(frames)));
  let index=0;
  while(index<frames.length-1 && frameTime(frames,index+1)<=t+0.000001) index++;
  const f=frames[index], next=frames[index+1]??f, a=frameView(f,sizes[aspect]), b=frameView(next,sizes[aspect]);
  const raw=next===f||f.duration<=0?0:Math.min(1,(t-frameTime(frames,index))/f.duration);
  const curve=f.bezier??CURVES[f.ease];
  const p=raw<=0?0:f.ease==="linear"&&!f.bezier?raw:bezier(raw,curve[0],curve[1],curve[2],curve[3]);
  const mix=(x:number,y:number)=>x+(y-x)*p;
  return {index,shotId:POSES[f.pose].key,view:{
    rotation:a.rotation.map((n,i)=>n+(((b.rotation[i]-n+540)%360)-180)*p) as [number,number,number],
    scale:mix(a.scale,b.scale),offset:[mix(a.offset[0],b.offset[0]),mix(a.offset[1],b.offset[1])] as [number,number]},
    fold:mix(f.fold??1,next.fold??1)};
}
function database():Promise<IDBDatabase>{
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open("offset-studio-projects",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("projects");
    request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error);
  });
}
const mediaKeys=new WeakMap<File,string>();
export async function readProject():Promise<Project|undefined>{
  const db=await database();return new Promise((resolve,reject)=>{
    const tx=db.transaction("projects"),store=tx.objectStore("projects"),doc=store.get("workspace");
    let project:Project|undefined;
    doc.onsuccess=()=>{
      const p=doc.result;if(p?.version!==1||!p.frames?.length)return;
      project=p;
      const key=p.mediaKey??(p.screenStored?"screen":null);
      if(key){
        const screen=store.get(key);
        screen.onsuccess=()=>{
          const media:File|null=screen.result??null;
          if(media)mediaKeys.set(media,key);
          project={...p,media};
        };
      }
    };
    tx.oncomplete=()=>{db.close();resolve(project)};
    tx.onabort=()=>{db.close();reject(tx.error)};
  });
}
export async function writeProject(project:Project){
  const db=await database();return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction("projects","readwrite"),store=tx.objectStore("projects"),prev=store.get("workspace");
    const file=project.media;
    const key=file?mediaKeys.get(file)??"screen/"+crypto.randomUUID():null;
    if(file&&key){
      mediaKeys.set(file,key);
      const existing=store.getKey(key);
      existing.onsuccess=()=>{if(existing.result===undefined)store.put(file,key)};
    }
    prev.onsuccess=()=>{
      const last=prev.result?.mediaKey??(prev.result?.screenStored?"screen":null);
      if(last&&last!==key)store.delete(last);
      store.put({...project,media:null,screenStored:false,mediaKey:key},"workspace");
    };
    tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>{db.close();reject(tx.error)};
  });
}
