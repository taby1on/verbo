import fs from "node:fs/promises";
import path from "node:path";
import {createRequire} from "node:module";
import {chromium} from "playwright-core";
import {screenMediaType} from "./projects.mjs";

const require = createRequire(import.meta.url);
const decoder = path.join(path.dirname(require.resolve("mediabunny")), "mediabunny.min.mjs");

// Executed by Playwright inside an offline, ephemeral Chrome profile.
async function decodeSamples({mimeType, times}) {
  const file = document.querySelector("input").files[0];
  const scaled = (w,h) => {
    const ratio = Math.min(1,720/Math.max(w,h));
    return [Math.max(1,Math.round(w*ratio)), Math.max(1,Math.round(h*ratio))];
  };
  function sample(image, width, height, time, requestedTime) {
    const canvas = document.createElement("canvas");
    [canvas.width,canvas.height] = scaled(width,height);
    const ctx = canvas.getContext("2d",{alpha:false});
    ctx.fillStyle = "white";
    ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return {time,requestedTime,mimeType:"image/jpeg",data:canvas.toDataURL("image/jpeg",.87).split(",")[1]};
  }

  if (mimeType.startsWith("image/")) {
    if (times && (times.length!==1 || times[0]!==0)) throw Error("A still image can be sampled once at time 0.");
    const url = URL.createObjectURL(file), image = new Image();
    try {
      image.src = url;
      await image.decode();
      const width=image.naturalWidth,height=image.naturalHeight;
      return {metadata:{type:"image",mimeType,width,height,durationSeconds:0},
        samples:[sample(image,width,height,0,0)]};
    } finally { URL.revokeObjectURL(url); }
  }

  const {Input,ALL_FORMATS,BlobSource,CanvasSink} = await import("/decoder.mjs");
  const input = new Input({formats:ALL_FORMATS,source:new BlobSource(file)});
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw Error("The selected file has no video track.");
    const [width,height,codedWidth,codedHeight,rotation,codec,first,end] = await Promise.all([
      track.getDisplayWidth(),track.getDisplayHeight(),track.getCodedWidth(),track.getCodedHeight(),
      track.getRotation(),track.getCodec(),track.getFirstTimestamp(),track.computeDuration(),
    ]);
    const durationSeconds = end-first;
    if (!(durationSeconds>0 && Number.isFinite(durationSeconds))) throw Error("No finite video duration is available.");
    if (times?.some(t=>t>=durationSeconds)) throw Error("Each sample time must be shorter than the video duration ("+durationSeconds+" s).");
    if (!await track.canDecode()) throw Error("This browser cannot decode the video's "+(codec??"unknown")+" codec.");
    const requested=times??[0,.33,.66,.96].map(r=>r*durationSeconds);
    const [targetWidth,targetHeight]=scaled(width,height);
    const sink=new CanvasSink(track,{width:targetWidth,height:targetHeight,fit:"contain",poolSize:1});
    const samples=[];
    for (const t of requested) {
      const decoded=await sink.getCanvas(first+t);
      if (!decoded) throw Error("No video frame could be decoded at "+t+" s.");
      const actual=Math.max(0,decoded.timestamp-first);
      samples.push(sample(decoded.canvas,targetWidth,targetHeight,actual,t));
    }
    return {metadata:{type:"video",mimeType,width,height,codedWidth,codedHeight,rotation,codec,durationSeconds},samples};
  } finally {input.dispose();}
}

export async function sampleMedia({source,times,signal}) {
  if (times!==undefined && (!Array.isArray(times) || times.length<1 || times.length>6 ||
      times.some(t=>!Number.isFinite(t)||t<0))) throw Error("Choose between one and six nonnegative sample times in seconds.");
  const mimeType=screenMediaType(source);
  if (!mimeType) throw Error("Choose a supported local screen image or video from the catalog.");
  const info=await fs.stat(source);
  if (!info.isFile()||!info.size) throw Error("Choose a nonempty regular media file.");
  const deadline=AbortSignal.timeout(120000);
  const stop=signal?AbortSignal.any([deadline,signal]):deadline;
  stop.throwIfAborted();
  const chrome=process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:"chrome"};
  let browser;
  const cancel=()=>{void browser?.close().catch(()=>{});};
  try {
    browser=await chromium.launch({...chrome,headless:true});
    stop.addEventListener("abort",cancel,{once:true});
    stop.throwIfAborted();
    const context=await browser.newContext({offline:true,serviceWorkers:"block"});
    // This local origin supplies a secure WebCodecs context. Every request is
    // fulfilled from memory/disk or blocked; no server is contacted or started.
    const origin="http://localhost";
    await context.route("**/*",route=>{
      switch(route.request().url()){
        case origin+"/": return route.fulfill({contentType:"text/html",body:'<input type="file">'});
        case origin+"/decoder.mjs": return route.fulfill({contentType:"text/javascript",path:decoder});
        default: return route.abort();
      }
    });
    const page=await context.newPage();
    await page.goto(origin);
    await page.locator("input").setInputFiles(source);
    const result=await page.evaluate(decodeSamples,{mimeType,times});
    return {...result,metadata:{...result.metadata,name:path.basename(source),size:info.size}};
  } catch(e) {
    stop.throwIfAborted();
    throw e;
  } finally {
    stop.removeEventListener("abort",cancel);
    await browser?.close();
  }
}
