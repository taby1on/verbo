import { CANVAS_SIZES, CURVES, PALETTES, POSES } from "./editor-presets.mjs";

const invalid = () => new Error("Invalid .verb project");
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = Number.isFinite;
const tuple = (value,size) => Array.isArray(value) && value.length === size && value.every(finite);

function frameData(frame) {
  if (!object(frame)) throw invalid();
  const {id,pose,rotation,offset,scale,duration,ease,bezier,fold} = frame;
  if (typeof id !== "string" || !id || !Number.isInteger(pose) || !POSES[pose] ||
      !tuple(rotation,3) || !tuple(offset,2) || !finite(scale) || scale <= 0 ||
      !finite(duration) || duration < 0 || typeof ease !== "string" || !Object.hasOwn(CURVES,ease) ||
      (bezier !== undefined && !tuple(bezier,4)) ||
      (fold !== undefined && (!finite(fold) || fold < 0 || fold > 1))) throw invalid();
  return {id,pose,rotation,offset,scale,duration,ease,bezier,fold};
}

function sourceData(value) {
  if (value === undefined) return undefined;
  if (!object(value) || !["github","figma"].includes(value.type) || typeof value.url !== "string") throw invalid();
  const hosts = value.type === "figma" ? ["figma.com","www.figma.com"] : ["github.com","www.github.com"];
  let url;
  try {url = new URL(value.url);} catch {throw invalid();}
  if (url.protocol !== "https:" || !hosts.includes(url.hostname)) throw invalid();
  return {type:value.type,url:url.href};
}

// Both the web importer and the agent read this allowlist; user media remains a separate binary payload.
export function parseVerbManifest(input, payloadSize) {
  let doc;
  try {doc = JSON.parse(input);} catch {throw invalid();}
  if (!object(doc) || typeof doc.name !== "string" || !doc.name.trim() ||
      typeof doc.device !== "string" || !/^[a-zA-Z0-9_-]+$/.test(doc.device) ||
      typeof doc.color !== "string" || (doc.color !== "" && !/^#[a-f0-9]{6}$/i.test(doc.color)) ||
      typeof doc.aspect !== "string" || !Object.hasOwn(CANVAS_SIZES,doc.aspect) ||
      !object(doc.scene) || !Array.isArray(doc.frames) || !doc.frames.length) throw invalid();
  const frames=doc.frames.map(frameData);
  if (new Set(frames.map(f=>f.id)).size !== frames.length) throw invalid();
  const {palette,key,ambient,focus,range,blur}=doc.scene;
  if (!Number.isInteger(palette) || !PALETTES[palette] || ![key,ambient,focus,range,blur].every(finite)) throw invalid();
  const m=doc.media;
  if (!object(m) || typeof m.name !== "string" || !m.name || typeof m.type !== "string" ||
      !/^(image|video)\/[a-z0-9.+-]+$/i.test(m.type.split(";")[0].trim()) || !finite(m.lastModified) ||
      !Number.isSafeInteger(m.size) || m.size <= 0 || m.size !== payloadSize) throw invalid();
  const thumbnail = typeof doc.thumbnail === "string" && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/.test(doc.thumbnail)
    ? doc.thumbnail : undefined;
  return {
    name:doc.name.trim(),device:doc.device,color:doc.color,aspect:doc.aspect,frames,
    scene:{palette,key,ambient,focus,range,blur},renderOptions:doc.renderOptions,
    source:sourceData(doc.source), media:{name:m.name,type:m.type,size:m.size,lastModified:m.lastModified},thumbnail,
  };
}
