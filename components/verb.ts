import type { Project, Key } from "./project";
import { normalizeRenderOptions } from "./render-options";

import { parseVerbManifest } from "../shared/verb-manifest.mjs";
import { VERB_HEADER_SIZE, decodeVerbHeader, encodeVerbHeader } from "../shared/verb-header.mjs";
const MIME = "application/vnd.verbo.project";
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
  const header = encodeVerbHeader(metadata.byteLength);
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
  const header = new Uint8Array(await file.slice(0, VERB_HEADER_SIZE).arrayBuffer());
  const start = VERB_HEADER_SIZE + decodeVerbHeader(header,file.size);
  const doc = parseVerbManifest(await file.slice(VERB_HEADER_SIZE,start).text(),file.size-start);
  const {media,source,thumbnail}=doc;
  const screen = new File([file.slice(start)], media.name, {type:media.type,lastModified:media.lastModified});
  await ensureAvailableDevice(doc.device);
  await verifyScreen(screen);
  return {
    version: 1, id: crypto.randomUUID(), updatedAt: Date.now(), name: doc.name.trim(),
    device: doc.device, color: doc.color, aspect: doc.aspect, frames: doc.frames.map(frameData),
    scene: doc.scene, renderOptions: normalizeRenderOptions(doc.renderOptions),
    thumbnail, source, media: screen,
  };
}
