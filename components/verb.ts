import { PALETTES, POSES, type SceneSettings } from "./Panels";
import type { Project, Key } from "./project";
import { normalizeRenderOptions } from "./render-options";

// v1: 4-byte VERB magic, little-endian uint32 version and manifest byte length,
// UTF-8 JSON, then the original screen media bytes. Blob slices keep video out of JS memory.
const MAGIC = [0x56, 0x45, 0x52, 0x42];
const VERSION = 1;
const HEADER_SIZE = 12;
const MIME = "application/vnd.verbo.project";
const manifestLimit = 32 * 1024 * 1024;
const formatError = () => new Error("Invalid .verb project");
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const tuple = (v: unknown, length: number) => Array.isArray(v) && v.length === length && v.every(finite);
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const aspect = (v: unknown): v is Project["aspect"] => v === "16:9" || v === "4:3" || v === "9:16" || v === "1:1";

function validFrame(v: unknown): v is Key {
  if (!object(v)) return false;
  return typeof v.id === "string" && !!v.id && finite(v.pose) && Number.isInteger(v.pose) && v.pose >= 0 && v.pose < POSES.length
    && tuple(v.rotation, 3) && tuple(v.offset, 2) && finite(v.scale) && v.scale > 0
    && finite(v.duration) && v.duration >= 0 && ["linear", "smooth", "accelerate"].some(e => e === v.ease)
    && (v.bezier === undefined || tuple(v.bezier, 4))
    && (v.fold === undefined || (finite(v.fold) && v.fold >= 0 && v.fold <= 1));
}

function validScene(v: unknown): v is SceneSettings {
  if (!object(v)) return false;
  return finite(v.palette) && Number.isInteger(v.palette) && v.palette >= 0 && v.palette < PALETTES.length
    && ["key", "ambient", "focus", "range", "blur"].every(key => finite(v[key]));
}

function validSource(value: unknown): Project["source"] {
  if (value === undefined) return undefined;
  if (!object(value) || (value.type !== "github" && value.type !== "figma") || typeof value.url !== "string") throw formatError();
  const hosts = value.type === "figma" ? ["figma.com", "www.figma.com"] : ["github.com", "www.github.com"];
  let url: URL;
  try { url = new URL(value.url); } catch { throw formatError(); }
  if (url.protocol !== "https:" || !hosts.includes(url.hostname)) throw formatError();
  return { type: value.type, url: url.href };
}

function frameData({id, pose, rotation, offset, scale, duration, ease, bezier, fold}: Key): Key {
  return {id, pose, rotation, offset, scale, duration, ease, bezier, fold};
}

async function sampleFile() {
  const response = await fetch("/scenes/poster.jpg");
  if (!response.ok) throw new Error("Could not include the sample image in the project");
  const data = await response.blob();
  if (data.type !== "image/jpeg" || !data.size) throw new Error("Sample image unavailable");
  return new File([data], "After Hours.jpg", {type:"image/jpeg",lastModified:0});
}

export async function createVerb(p: Project): Promise<Blob> {
  const media = p.media ?? await sampleFile();
  const document = {
    name: p.name, device: p.device, color: p.color, aspect: p.aspect, frames: p.frames.map(frameData),
    scene: p.scene, renderOptions: p.renderOptions, source: p.source, thumbnail: p.thumbnail,
    media: {name:media.name, type:media.type, size:media.size, lastModified:media.lastModified},
  };
  const metadata = new TextEncoder().encode(JSON.stringify(document));
  if (metadata.byteLength > manifestLimit) throw new Error("Project metadata is too large");
  const header = new Uint8Array(HEADER_SIZE);
  header.set(MAGIC);
  const view = new DataView(header.buffer);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, metadata.byteLength, true);
  return new Blob([header, metadata, media], {type:MIME});
}

async function ensureAvailableDevice(device: string) {
  let models: unknown;
  try {
    const response = await fetch("/phone-stage/catalog.json");
    if (response.ok) models = (await response.json()).models;
  } catch { /* A network error and a missing catalog share the same recovery path. */ }
  if (!Array.isArray(models)) throw new Error("Could not load the device catalog.");
  if (!models.some(entry => entry?.id === device)) {
    throw new Error("This project uses a device that is unavailable in this studio.");
  }
}

async function verifyScreen(file: File) {
  const url = URL.createObjectURL(file);
  const error = new Error("The project contains damaged or unsupported media.");
  try {
    if (file.type.startsWith("image/")) {
      const image = new Image();
      image.src = url;
      await image.decode();
    } else {
      const video = document.createElement("video");
      try {
        await new Promise<void>((resolve, reject) => {
          const timeout = setTimeout(() => reject(error), 30000);
          video.onloadeddata = () => {
            clearTimeout(timeout);
            if (video.videoWidth && video.videoHeight) resolve(); else reject(error);
          };
          video.onerror = () => { clearTimeout(timeout); reject(error); };
          video.preload = "auto";
          video.muted = true;
          video.src = url;
        });
      } finally {
        video.onerror = null;
        video.onloadeddata = null;
        video.removeAttribute("src");
        video.load();
      }
    }
  } catch { throw error; }
  finally { URL.revokeObjectURL(url); }
}

export async function readVerb(file: File): Promise<Project> {
  const header = new Uint8Array(await file.slice(0, HEADER_SIZE).arrayBuffer());
  if (header.length !== HEADER_SIZE || !MAGIC.every((byte,i) => header[i] === byte)) throw formatError();
  const view = new DataView(header.buffer);
  if (view.getUint32(4,true) !== VERSION) throw new Error("Unsupported .verb version");
  const length = view.getUint32(8,true);
  const start = HEADER_SIZE + length;
  if (!length || length > manifestLimit || start > file.size) throw formatError();
  let doc: unknown;
  try { doc = JSON.parse(await file.slice(HEADER_SIZE, start).text()); }
  catch { throw formatError(); }
  if (!object(doc) || typeof doc.name !== "string" || !doc.name.trim()
    || typeof doc.device !== "string" || !/^[a-zA-Z0-9_-]+$/.test(doc.device)
    || typeof doc.color !== "string" || (doc.color !== "" && !/^#[a-f0-9]{6}$/i.test(doc.color))
    || !aspect(doc.aspect) || !validScene(doc.scene) || !Array.isArray(doc.frames) || !doc.frames.length
    || !doc.frames.every(validFrame) || new Set(doc.frames.map(f => f.id)).size !== doc.frames.length) throw formatError();
  const media = doc.media;
  if (!object(media) || typeof media.name !== "string" || !media.name || typeof media.type !== "string"
    || !/^(image|video)\/[a-z0-9.+-]+$/i.test(media.type.split(";")[0].trim()) || !finite(media.lastModified)
    || media.size !== file.size - start || media.size === 0) throw formatError();
  const source = validSource(doc.source);
  const screen = new File([file.slice(start)], media.name, {type:media.type,lastModified:media.lastModified});
  await ensureAvailableDevice(doc.device);
  await verifyScreen(screen);
  const thumbnail = typeof doc.thumbnail === "string" && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/.test(doc.thumbnail) ? doc.thumbnail : undefined;
  const { palette, key, ambient, focus, range, blur } = doc.scene;
  return {
    version: 1, id: crypto.randomUUID(), updatedAt: Date.now(), name: doc.name.trim(),
    device: doc.device, color: doc.color, aspect: doc.aspect, frames: doc.frames.map(frameData),
    scene: { palette, key, ambient, focus, range, blur }, renderOptions: normalizeRenderOptions(doc.renderOptions),
    thumbnail, source, media: screen,
  };
}
