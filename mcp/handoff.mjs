import {fork, spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {createServer} from "node:http";
import {randomBytes} from "node:crypto";
import {open} from "node:fs/promises";
import {pipeline} from "node:stream/promises";

// A link grants access to one already-open project file, for one Studio import.
async function serveProject(file, studio) {
  const handle = await open(file, "r");
  const token = randomBytes(32).toString("hex");
  const expires = Date.now() + 10 * 60 * 1000;
  let used = false, timer;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.origin !== studio || req.url !== "/project" ||
        req.headers.host !== "127.0.0.1:" + server.address()?.port || Date.now() >= expires) {
      res.writeHead(403).end(); return;
    }
    res.setHeader("Access-Control-Allow-Origin", studio);
    if (req.method === "OPTIONS") {
      res.writeHead(204, {"Access-Control-Allow-Methods":"POST", "Access-Control-Allow-Headers":"Authorization"}).end();
      return;
    }
    if (req.method !== "POST" || used || req.headers.authorization !== "Bearer " + token) {
      res.writeHead(403).end(); return;
    }
    used = true;
    try {
      res.writeHead(200, {"Content-Type":"application/vnd.verbo.project","Content-Length":(await handle.stat()).size});
      await pipeline(handle.createReadStream({autoClose:false}), res);
    } catch { res.destroy(); }
    finally { server.close(); }
  });
  server.on("close", () => { clearTimeout(timer); void handle.close().catch(()=>{}); });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  } catch (error) { await handle.close(); throw error; }
  timer = setTimeout(() => { server.close(); server.closeAllConnections(); }, expires - Date.now());
  timer.unref();
  return {url:studio + "/#verbo-open=" + server.address().port + "." + token, expiresAt:new Date(expires).toISOString()};
}

if (process.argv[2] === "--handoff-worker" && process.send) {
  process.once("message", async ({file,studio}) => {
    try {
      const link = await serveProject(file, studio);
      process.send?.({link}, () => { if (process.connected) process.disconnect(); });
    } catch(error) {
      process.send?.({error:error.message}, () => process.exit(1));
    }
  });
}

// A short-lived worker keeps the link usable after the calling agent exits.
export function projectLink(file, studio) {
  return new Promise((resolve,reject)=>{
    const child = fork(fileURLToPath(import.meta.url), ["--handoff-worker"], {
      detached:true, stdio:["ignore","ignore","ignore","ipc"], execArgv:[],
    });
    const timeout=setTimeout(()=>{child.kill();reject(Error("Timed out preparing the project link."));},12000);
    const finish=()=>{clearTimeout(timeout);child.unref();};
    child.once("error",error=>{finish();reject(error);});
    child.once("exit",()=>{finish();reject(Error("The project handoff closed before it was ready."));});
    child.once("message",({link,error})=>{
      finish();
      if(error) reject(Error(error));
      else resolve(link);
    });
    child.send({file,studio});
  });
}

export async function editorOrigin(workspace,localStudio) {
  let settings;
  try {settings=await workspace.input(".verbo/editor.json");}
  catch(error) {if(error.code==="ENOENT") return localStudio();throw error;}
  const {readFile}=await import("node:fs/promises");
  const {origin}=JSON.parse(await readFile(settings,"utf8"));
  const url=new URL(origin);
  if(url.protocol!=="https:" || url.origin!==origin) throw Error("Expected a trusted HTTPS editor origin in .verbo/editor.json.");
  return url.origin;
}

export function openInBrowser(url) {
  const [command,...args]=process.platform==="darwin"?["open",url]:
    process.platform==="win32"?["rundll32.exe","url.dll,FileProtocolHandler",url]:["xdg-open",url];
  return new Promise(resolve=>{
    const child=spawn(command,args,{stdio:"ignore",detached:true});
    child.once("error",()=>resolve(false));
    child.once("exit",code=>resolve(code===0));
    // Some Linux openers own the browser process until the user closes it.
    const timer=setTimeout(()=>{child.unref();resolve(false);},5000);
    child.once("close",()=>clearTimeout(timer));
  });
}
