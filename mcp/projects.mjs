import fs from "node:fs/promises";
import {createWriteStream} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {pipeline} from "node:stream/promises";
import {catalogVersion, defaultDevice, libraryDirectory, readLibraryCatalog} from "../bridge/model-library.mjs";
import {CANVAS_SIZES, CURVES, DEFAULT_FRAMES, DEFAULT_RENDER_OPTIONS, DEFAULT_SCENE, FRAME_RATES,
  PALETTES, POSES, QUALITIES, RESOLUTIONS, makePosePatch} from "../shared/editor-presets.mjs";
import {decodeVerbHeader, encodeVerbHeader, VERB_HEADER_SIZE} from "../shared/verb-header.mjs";
import {parseVerbManifest} from "../shared/verb-manifest.mjs";

const poster=fileURLToPath(new URL("../public/scenes/poster.jpg",import.meta.url));
const catalogFile=new URL("../public/phone-stage/catalog.json",import.meta.url);
const extensions={
  ".png":"image/png",".jpg":"image/jpeg",".jpeg":"image/jpeg",".gif":"image/gif",
  ".webp":"image/webp",".avif":"image/avif",".svg":"image/svg+xml",".bmp":"image/bmp",
  ".mp4":"video/mp4",".m4v":"video/mp4",".mov":"video/quicktime",".webm":"video/webm",
  ".ogv":"video/ogg",
};
export function screenMediaType(filename) {
  return extensions[path.extname(filename).toLowerCase()];
}
async function devices() {
  let catalog;
  try {
    catalog=JSON.parse(await fs.readFile(catalogFile,"utf8"));
    if(catalog.schemaVersion!==catalogVersion || !Array.isArray(catalog.models) || !catalog.models.length)
      throw Error("The staged device catalog is outdated or empty. Run npm run build to prepare the installed iPhone models.");
  } catch(error) {
    if(error.code!=="ENOENT") throw error;
    catalog=await readLibraryCatalog(await libraryDirectory());
  }
  return catalog.models.map(({id,name})=>({id,name}));
}
export async function getCatalog() {
  return {
    devices:await devices(),poses:POSES,palettes:PALETTES.map((palette,index)=>({index,...palette})),
    canvasSizes:CANVAS_SIZES,defaultScene:DEFAULT_SCENE,easing:CURVES,
    renderOptions:{resolutions:RESOLUTIONS,frameRates:FRAME_RATES,qualities:QUALITIES,defaults:DEFAULT_RENDER_OPTIONS},
    supportedMediaExtensions:Object.keys(extensions),
  };
}

function options(current,patch={}) {
  const merged={...current,...patch};
  if (!RESOLUTIONS.includes(merged.resolution) || !FRAME_RATES.includes(merged.fps) || !QUALITIES.includes(merged.quality))
    throw Error("Choose a render resolution, frame rate and quality from the catalog.");
  return merged;
}

function authorFrames(inputs) {
  if (!Array.isArray(inputs) || !inputs.length) throw Error("Supply at least one camera keyframe.");
  return inputs.map((input,index)=>{
    const key=input.pose??"front";
    const pose=POSES.findIndex(p=>p.key===key);
    if (pose<0) throw Error("Unknown camera pose: "+key);
    return {
      ...makePosePatch(pose), id:"K"+String(index+1).padStart(2,"0"), duration:inputs.length===1 || index<inputs.length-1?1:0,ease:"smooth",
      ...input,pose,
    };
  });
}

async function readAt(file,position,length) {
  const bytes=Buffer.allocUnsafe(length);
  let filled=0;
  while(filled<length){
    const {bytesRead}=await file.read(bytes,filled,length-filled,position+filled);
    if(!bytesRead)throw Error("Truncated .verb project.");
    filled+=bytesRead;
  }
  return bytes;
}
async function readManifest(file) {
  const stat=await file.stat();
  if(!stat.isFile())throw Error("Select a regular .verb file.");
  const header=await readAt(file,0,VERB_HEADER_SIZE);
  const length=decodeVerbHeader(header,stat.size);
  const json=await readAt(file,VERB_HEADER_SIZE,length);
  const mediaOffset=VERB_HEADER_SIZE+length;
  return {manifest:parseVerbManifest(json.toString("utf8"),stat.size-mediaOffset),mediaOffset};
}
export async function readProjectManifest(source) {
  const file=await fs.open(source,"r");
  try {return await readManifest(file);} finally {await file.close();}
}

function summary(doc) {
  const {thumbnail,...rest}=doc;
  return {
    ...rest,renderOptions:{...DEFAULT_RENDER_OPTIONS,...doc.renderOptions},
    frames:doc.frames.map(f=>({...f,pose:POSES[f.pose].key})),
    frameCount:doc.frames.length,durationSeconds:doc.frames.reduce((sum,f)=>sum+f.duration,0),
  };
}
export async function inspectProject(source) {
  const {manifest}=await readProjectManifest(source);
  return summary(manifest);
}

// Reject obvious extension mismatches before embedding large files. The browser
// checks actual decodability using its installed image and video codecs on open.
function matchesHeader(type, bytes) {
  const text=bytes.toString("latin1");
  switch (type) {
    case "image/png": return bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex"));
    case "image/jpeg": return bytes[0]===0xff && bytes[1]===0xd8 && bytes[2]===0xff;
    case "image/gif": return text.startsWith("GIF87a") || text.startsWith("GIF89a");
    case "image/bmp": return text.startsWith("BM");
    case "image/webp": return text.startsWith("RIFF") && text.slice(8,12)==="WEBP";
    case "video/webm": return bytes.subarray(0,4).equals(Buffer.from("1a45dfa3","hex"));
    case "video/ogg": return text.startsWith("OggS");
    case "image/avif": return text.slice(4,8)==="ftyp" && /avif|avis/.test(text.slice(8));
    case "video/mp4":
    case "video/quicktime": return ["ftyp","moov","mdat","free","wide","skip","pnot","uuid"].includes(text.slice(4,8));
    // XML can legally start with a long comment or use UTF-16 encoding.
    case "image/svg+xml": return true;
    default: return false;
  }
}
async function mediaInfo(file,filename) {
  const st=await file.stat();
  if(!st.isFile() || !st.size)throw Error("Choose a nonempty screen image or video.");
  const extension=path.extname(filename).toLowerCase(), type=screenMediaType(filename);
  if(!type)throw Error("Unsupported screen media extension: "+extension);
  const head=Buffer.alloc(Math.min(512,st.size));
  const {bytesRead}=await file.read(head,0,head.length,0);
  if(!matchesHeader(type,head.subarray(0,bytesRead)))throw Error("The source is not a valid "+type+" file.");
  return {name:path.basename(filename),size:st.size,type,lastModified:Math.trunc(st.mtimeMs)};
}

async function publish(destination,manifest,input,mediaOffset) {
  if(path.extname(destination).toLowerCase()!==".verb")throw Error("Choose a .verb destination.");
  const before=await input.stat({bigint:true});
  const metadata=Buffer.from(JSON.stringify(manifest));
  const header=encodeVerbHeader(metadata.byteLength);
  // Write a complete private temporary file, then atomically publish without replacing any file.
  const parent=path.dirname(destination);
  await fs.mkdir(parent,{recursive:true});
  const folder=await fs.mkdtemp(path.join(parent,".verbo-project-"));
  const tmp=path.join(folder,"package");
  try {
    await fs.writeFile(tmp,Buffer.concat([header,metadata]),{mode:0o600});
    const payload=input.createReadStream({start:mediaOffset,end:mediaOffset+manifest.media.size-1,autoClose:false});
    await pipeline(payload,createWriteStream(tmp,{flags:"a"}));
    const [st,after]=await Promise.all([fs.stat(tmp),input.stat({bigint:true})]);
    if(before.mtimeNs!==after.mtimeNs || before.size!==after.size || st.size!==header.length+metadata.length+manifest.media.size)throw Error("The source media changed during packaging.");
    try {await fs.link(tmp,destination);}
    catch(e){if(e.code==="EEXIST")throw Error("Destination already exists. Choose a new .verb filename.");throw e;}
  } finally {await fs.rm(folder,{recursive:true,force:true});}
}

async function editedDoc(previous, patch, media) {
  const frames=patch.frames===undefined?(previous?.frames??DEFAULT_FRAMES):authorFrames(patch.frames);
  const installed=await devices();
  const device=patch.device??previous?.device??defaultDevice(installed);
  if(!installed.some(d=>d.id===device))throw Error("Unknown device: "+device+". List the device catalog.");
  const scene={...(previous?.scene??DEFAULT_SCENE),...patch.scene};
  const settings=options({...DEFAULT_RENDER_OPTIONS,...previous?.renderOptions},patch.renderOptions);
  const visualChange=["aspect","device","color","scene","frames","mediaPath"].some(k=>patch[k]!==undefined);
  const doc={
    name:patch.name??previous?.name??"Untitled",aspect:patch.aspect??previous?.aspect??"16:9",
    device,color:patch.color??previous?.color??"",frames,scene,renderOptions:settings,media,
    source:previous?.source,thumbnail:visualChange?undefined:previous?.thumbnail,
  };
  // Use the same canonical manifest validation as the browser importer before writing new archives.
  return parseVerbManifest(JSON.stringify(doc),media.size);
}

export async function createProject({destination,mediaPath,...patch}) {
  const media=mediaPath??poster;
  const file=await fs.open(media,"r");
  try {
    const info=await mediaInfo(file,media);
    if(!mediaPath){info.name="After Hours.jpg";info.lastModified=0;}
    const doc=await editedDoc(undefined,patch,info);
    await publish(destination,doc,file,0);
    return summary(doc);
  } finally {await file.close();}
}
export async function updateProject({source,destination,...patch}) {
  const original=await fs.open(source,"r");
  let replacement;
  try {
    const {manifest,mediaOffset}=await readManifest(original);
    let media=manifest.media;
    if(patch.mediaPath!==undefined){
      replacement=await fs.open(patch.mediaPath,"r");
      media=await mediaInfo(replacement,patch.mediaPath);
    }
    const doc=await editedDoc(manifest,patch,media);
    await publish(destination,doc,replacement??original,replacement?0:mediaOffset);
    return summary(doc);
  } finally {
    try{await replacement?.close();}finally{await original.close();}
  }
}
