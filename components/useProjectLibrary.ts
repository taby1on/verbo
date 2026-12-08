"use client";
import {loadDeviceCatalog} from "./device-catalog";
import {useCallback, useEffect, useRef, useState} from "react";
import {ensureStarterProject,listProjects,newProject,readProject,renameProject,setActiveProject,writeProject,type Project,type ProjectSummary} from "./project";

type SaveState="saved"|"saving"|"failed";

export function useProjectLibrary() {
  const [project,setProject]=useState<Project>(()=>newProject());
  const [projects,setProjects]=useState<ProjectSummary[]>([]);
  const [ready,setReady]=useState(false);
  const [saveState,setSaveState]=useState<SaveState>("saved");
  const [storageError,setStorageError]=useState("");
  const [busy,setBusy]=useState(false);
  const latestQueued=useRef<Project | null>(null);
  const fallback=useRef(project);
  const bootstrap=useRef<Promise<[Project,ProjectSummary[]]> | null>(null);
  const queue=useRef<Promise<void>>(Promise.resolve());
  const navigating=useRef(false);

  function enqueue<T>(operation:()=>Promise<T>) {
    const result=queue.current.then(operation);
    queue.current=result.then(()=>{},()=>{});
    return result;
  }
  useEffect(()=>{
    let live=true;
    bootstrap.current??=(async()=>{
      let current=await readProject();
      if(!current){
        const {defaultDevice}=await loadDeviceCatalog();
        fallback.current={...fallback.current,device:defaultDevice};
        await ensureStarterProject(fallback.current);
        current=await readProject();
        if(!current)throw Error("Project not found");
      }
      return [current,await listProjects()] as [Project,ProjectSummary[]];
    })();
    bootstrap.current.then(([current,all])=>{
      if(!live)return;
      latestQueued.current=current;
      setProject(current);setProjects(all);setReady(true);
    }).catch(error=>{
      if(live){latestQueued.current=fallback.current;setStorageError(error instanceof Error?error.message:String(error));setSaveState("failed");setReady(true);}
    });
    return ()=>{live=false;};
  },[]);
  useEffect(()=>{
    if(!ready || latestQueued.current===project)return;
    let live=true;
    latestQueued.current=project;setSaveState("saving");
    enqueue(()=>writeProject(project)).then(()=>{
      if(live){setSaveState("saved");setStorageError("");}
    }).catch(error=>{if(live){setSaveState("failed");setStorageError(String(error.message||error));}});
    return ()=>{live=false;};
  },[ready,project]);

  const edit=useCallback((update:(old:Project)=>Project)=>{
    if(navigating.current)return;
    setProject(old=>({...update(old),updatedAt:Date.now()}));
  },[]);

  const updateThumbnail=useCallback((id:string,updatedAt:number,thumbnail:string)=>{
    if(navigating.current)return;
    setProject(old=>old.id===id && old.updatedAt===updatedAt && old.thumbnail!==thumbnail?{...old,thumbnail}:old);
  },[]);

  async function transition<T>(action:()=>Promise<T>): Promise<T|undefined> {
    if(navigating.current)return;
    navigating.current=true;setBusy(true);
    try {return await enqueue(action);}
    finally {navigating.current=false;setBusy(false);}
  }
  function adopt(saved:Project) {
    latestQueued.current=saved;
    setProject(saved);setSaveState("saved");setStorageError("");
  }
  async function showLibrary(thumbnail?:string) {
    return transition(async()=>{
      const saved=thumbnail?{...project,thumbnail}:project;
      await writeProject(saved);
      setProjects(await listProjects());
      adopt(saved);
      return true;
    });
  }
  // Imported packages have their own IDs, even when they originated from this library.
  async function enterProject(load:()=>Promise<Project|undefined>) {
    return transition(async()=>{
      const next=await load();
      if(!next)throw Error("Project not found");
      const current={...next,updatedAt:Date.now()};
      await writeProject(current);
      await setActiveProject(current.id);
      adopt(current);
      return current;
    });
  }
  async function rename(id:string,name:string) {
    await transition(async()=>{
      await renameProject(id,name);
      const all=await listProjects();
      setProjects(all);
      const renamed=all.find(row=>row.id===project.id);
      if(renamed&&id===project.id)adopt({...project,name:renamed.name,updatedAt:renamed.updatedAt});
    });
  }
  return {project,projects,ready,saveState,storageError,busy,edit,updateThumbnail,enterProject,showLibrary,rename};
}
