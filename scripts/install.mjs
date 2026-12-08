#!/usr/bin/env node
// Standalone bootstrap: this file can be downloaded and run from a product repo.
import {execFileSync, spawn} from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {parseArgs} from "node:util";
import {setTimeout as delay} from "node:timers/promises";

const release = "mcp-v0.1.3";
const repository = "https://github.com/taby1on/verbo.git";
const {values} = parseArgs({options:{
  client:{type:"string",default:"codex"}, source:{type:"string"}, ref:{type:"string"},
  "editor-url":{type:"string"}, help:{type:"boolean"},
}});

function git(cwd,...args) {
  return execFileSync("git",["-C",cwd,...args],{encoding:"utf8",stdio:["ignore","pipe","pipe"]}).trimEnd();
}
function run(command,args,cwd) {
  return new Promise((resolve,reject)=>{
    const child=spawn(command,args,{cwd,stdio:"inherit",env:{...process.env,NEXT_TELEMETRY_DISABLED:"1"}});
    child.once("error",reject);
    child.once("exit",(code,signal)=>code===0?resolve():reject(Error(command+" failed ("+(signal??code)+").")));
  });
}
async function npm(args,cwd) {
  // Windows provides npm as a .cmd shim. The arguments here are fixed installer commands.
  if(process.platform==="win32") await run("cmd.exe",["/d","/c","npm.cmd",...args],cwd);
  else await run("npm",args,cwd);
}
async function stat(file) {
  try {return await fs.lstat(file);} catch(e) {if(e.code!=="ENOENT") throw e;}
}
async function existingRuntime(runtime) {
  const s=await stat(runtime);
  if(!s) return false;
  if(!s.isDirectory()) throw Error("Expected an installed directory at "+runtime);
  try {
    const [record,build]=await Promise.all([
      fs.readFile(path.join(runtime,".verbo-install.json"),"utf8"), fs.readFile(path.join(runtime,".next","BUILD_ID"),"utf8"),
    ]);
    const {kind,revision}=JSON.parse(record);
    if(kind!=="verbo-mcp" || !/^[a-f0-9]{40,64}$/.test(revision) || !build.trim()) throw Error();
    for(const name of ["mcp/server.mjs","scripts/agent-config.mjs","node_modules/next/package.json"]) {
      await fs.access(path.join(runtime,name));
    }
    const catalog=JSON.parse(await fs.readFile(path.join(runtime,"public/phone-stage/catalog.json"),"utf8"));
    return {revision, current:catalog.schemaVersion===2 && Boolean(catalog.models?.length)};
  } catch {
    throw Error("The existing .verbo/runtime is incomplete or belongs to another installation. Move it aside and rerun the installer. Saved .verb projects can stay in the repo.");
  }
}

// Keep a customized checkout as a recovery copy. Only installer-owned output is disposable.
async function standardInstallation(runtime,revision,replacement) {
  try {
    if(git(runtime,"rev-parse","HEAD")!==revision) return false;
    if(git(runtime,"stash","list") || git(runtime,"branch","--format=%(refname)").split("\n").length>1) return false;
    const status=git(runtime,"status","--porcelain","--ignored=matching","--untracked-files=normal").split("\n");
    const generated=new Set(["", "?? .verbo-install.json", "!! .next/", "!! node_modules/",
      "!! public/phone-stage/", "!! next-env.d.ts", "!! tsconfig.tsbuildinfo"]);
    if(status.includes("?? AGENTS.md")) {
      const original=await fs.readFile(path.join(runtime,"AGENTS.md"));
      if(original.equals(await fs.readFile(path.join(replacement,"AGENTS.md")))) generated.add("?? AGENTS.md");
    }
    return status.every(line=>generated.has(line));
  } catch {return false;}
}

async function activate(directory,staging) {
  const runtime=path.join(directory,"runtime");
  // mkdir is exclusive. A second installer cannot rotate the checkout during the swap.
  const lock=path.join(directory,".activate-runtime");
  const deadline=Date.now()+10_000;
  while(true) {
    try {await fs.mkdir(lock); break;}
    catch(error) {
      if(error.code!=="EEXIST") throw error;
      if(Date.now()>=deadline) throw Error("Another Verbo install is activating. Retry after it finishes. If it was interrupted, remove the empty "+lock+" directory and retry.");
      await delay(100);
    }
  }
  let backup;
  try {
    const existing=await existingRuntime(runtime);
    if(existing?.current) return existing.revision;
    if(existing) {
      backup=await fs.mkdtemp(path.join(directory,".previous-runtime-"));
      await fs.rename(runtime,path.join(backup,"runtime"));
    }
    try {await fs.rename(staging,runtime);}
    catch(error) {
      if(backup) await fs.rename(path.join(backup,"runtime"),runtime);
      throw error;
    }
    if(backup) {
      if(await standardInstallation(path.join(backup,"runtime"),existing.revision,runtime)) await fs.rm(backup,{recursive:true,force:true});
      else console.log("Kept the previous customized installation in "+backup);
    }
    return (await existingRuntime(runtime)).revision;
  } finally {await fs.rmdir(lock);}
}

async function prepare(directory,source,ref) {
  const runtime=path.join(directory,"runtime");
  const existing=await existingRuntime(runtime);
  if(existing?.current) return existing.revision;
  const temporary=await fs.mkdtemp(path.join(directory,".install-"));
  const staging=path.join(temporary,"runtime");
  try {
    const args=["clone","--depth","1","--no-local","--single-branch"];
    if(ref) args.push("--branch",ref);
    await run("git",[...args,"--",source,staging],directory);
    const revision=git(staging,"rev-parse","HEAD");
    await fs.access(path.join(staging,"scripts","agent-config.mjs"));
    console.log("Installing Verbo's dependencies and building its web editor…");
    await npm(["ci","--include=dev","--no-audit","--no-fund","--registry=https://registry.npmjs.org"],staging);
    await npm(["run","build"],staging);
    await fs.writeFile(path.join(staging,".verbo-install.json"),JSON.stringify({kind:"verbo-mcp",revision})+"\n",{flag:"wx"});
    const built=await existingRuntime(staging);
    if(!built?.current) throw Error("This build does not contain the full iPhone model catalog.");
    return await activate(directory,staging);
  } finally {await fs.rm(temporary,{recursive:true,force:true});}
}
function configuredOrigin(value) {
  const url=new URL(value);
  if(url.protocol!=="https:" || url.username || url.password || url.pathname!=="/" || url.search || url.hash) {
    throw Error("--editor-url requires the HTTPS origin of a deployed Verbo editor.");
  }
  return url.origin;
}
async function install() {
  if(values.help) {
    console.log("Run inside the product Git repository: node install.mjs [--client codex|claude|both] [--editor-url https://your-verbo-host] [--source <local-verbo-checkout>] [--ref <tag-or-branch>]");
    return;
  }
  if(!["codex","claude","both"].includes(values.client)) throw Error("Choose --client codex, claude, or both.");
  if(Number(process.versions.node.split(".")[0])<22) throw Error("Verbo requires Node.js 22 or newer.");
  const editor=values["editor-url"] && configuredOrigin(values["editor-url"]);
  const source=values.source?await fs.realpath(values.source):repository;
  let workspace;
  try {workspace=await fs.realpath(git(process.cwd(),"rev-parse","--show-toplevel"));}
  catch {throw Error("Run this installer inside the Git repository where you want to use Verbo.");}
  const directory=path.join(workspace,".verbo");
  await fs.mkdir(directory,{mode:0o700}).catch(e=>{if(e.code!=="EEXIST")throw e;});
  if(!(await fs.lstat(directory)).isDirectory()) throw Error("Expected a real .verbo directory in this repo.");
  const ignore=path.join(directory,".gitignore");
  // Exclude this machine's runtime and settings without editing the product's .gitignore.
  try {await fs.writeFile(ignore,"*\n",{flag:"wx"});}
  catch(e) {if(e.code!=="EEXIST") throw e;}
  try {git(workspace,"check-ignore","--no-index","--",".verbo/runtime/mcp/server.mjs");} catch {
    throw Error("Add .verbo/ to your repo's Git ignore rules to keep the installed runtime local.");
  }
  const revision=await prepare(directory,source,values.ref??(values.source?undefined:release));
  const {configureAgents}=await import(pathToFileURL(path.join(directory,"runtime","scripts","agent-config.mjs")).href);
  const {configured,existing}=await configureAgents({workspace,client:values.client});
  if(editor) {
    const dest=path.join(directory,"editor.json");
    const tmp=await fs.mkdtemp(path.join(directory,".install-"));
    try {
      await fs.writeFile(path.join(tmp,"editor.json"),JSON.stringify({origin:editor})+"\n",{mode:0o600});
      await fs.rename(path.join(tmp,"editor.json"),dest);
    } finally {await fs.rm(tmp,{recursive:true,force:true});}
  }
  if(configured.length) console.log("Configured: "+configured.join(", "));
  if(existing.length) console.log("Already configured: "+existing.join(", "));
  const clientName={codex:"Codex",claude:"Claude Code",both:"Codex and Claude Code"}[values.client];
  console.log("Verbo "+revision.slice(0,12)+" is installed for "+clientName+" in "+workspace+".");
}
install().catch(error=>{console.error("Verbo installation: "+error.message);process.exitCode=1;});
