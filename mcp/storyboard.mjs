import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {spawn} from "node:child_process";
import {getCatalog} from "./projects.mjs";

const cli = fileURLToPath(new URL("../scripts/render-storyboard.cjs", import.meta.url));

async function runStoryboard(args, origin, signal) {
  signal?.throwIfAborted();
  await new Promise((resolve, reject) => {
    const group = process.platform !== "win32";
    const worker = spawn(process.execPath, [cli, ...args], {
      shell:false, detached:group, env:{...process.env, OFFSET_STUDIO_ORIGIN:origin}, stdio:["ignore","ignore","pipe"],
    });
    const abort = () => {
      try { if (group) process.kill(-worker.pid,"SIGTERM"); else worker.kill(); } catch { /* Already exited. */ }
    };
    let log = "";
    worker.stderr.setEncoding("utf8").on("data", s => {log = (log + s).slice(-2600);});
    worker.once("error", reject);
    worker.once("close", code => {
      signal?.removeEventListener("abort", abort);
      if (signal?.aborted) reject(signal.reason);
      else if (code === 0) resolve();
      else reject(Error(log.trim() || "Storyboard rendering failed. Check Chrome and FFMPEG_PATH."));
    });
    signal?.addEventListener("abort", abort, {once:true});
    if (signal?.aborted) abort();
  });
}

export async function renderStoryboard({shots,aspect="16:9",resolution=1080,fps=30,quality="high"}, destination, workspace, origin, signal) {
  const catalog = await getCatalog();
  const scenes = [];
  let totalFrames = 0;
  for (const shot of shots) {
    if (!catalog.devices.some(d => d.id === shot.model)) throw Error("Unknown device: " + shot.model);
    const clip = await workspace.input(shot.clip);
    if (!catalog.supportedMediaExtensions.includes(path.extname(clip).toLowerCase())) throw Error("Choose screen media for each shot.");
    if (shot.end <= shot.start) throw Error("Each clip end must follow its start.");
    const keys = shot.views;
    if (keys[0].t !== 0 || (keys.length > 1 && keys.at(-1).t !== 1) || keys.some((v,i) => i && v.t<=keys[i-1].t)) {
      throw Error("Camera keyframes must increase from t=0 to t=1, or use a single t=0 still.");
    }
    const count = Math.round(shot.duration * fps);
    if (!count) throw Error("Each shot must last at least one output frame.");
    totalFrames += count;
    scenes.push({...shot,clip});
  }
  const [x,y] = aspect.split(":").map(Number);
  const scale = resolution / Math.min(x,y);
  const width = 2*Math.round(x*scale/2), height = 2*Math.round(y*scale/2);
  const job = await fs.mkdtemp(path.join(path.dirname(destination),".verbo-storyboard-"));
  try {
    const spec = path.join(job,"storyboard.json"), temporary = path.join(job,"video.mp4");
    await fs.writeFile(spec,JSON.stringify({width,height,fps,quality,shots:scenes}),{mode:0o600});
    await runStoryboard([spec,temporary],origin,signal);
    signal?.throwIfAborted();
    await fs.link(temporary,destination);
    return {path:workspace.relative(destination),format:"mp4",width,height,fps,frames:totalFrames,duration:totalFrames/fps,shots:scenes.length};
  } finally {await fs.rm(job,{recursive:true,force:true});}
}
