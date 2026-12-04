// VERB v1: magic, uint32 version, uint32 UTF-8 JSON length, JSON, media bytes.
const magic = [0x56,0x45,0x52,0x42];
export const VERB_HEADER_SIZE = 12;
const version = 1;
const maxManifestBytes = 32 * 1024 * 1024;

/** @param {number} manifestSize */
export function encodeVerbHeader(manifestSize) {
  if (!Number.isSafeInteger(manifestSize) || manifestSize < 1 || manifestSize > maxManifestBytes) {
    throw new Error("Project metadata is too large");
  }
  const bytes = new Uint8Array(VERB_HEADER_SIZE);
  bytes.set(magic);
  const view = new DataView(bytes.buffer);
  view.setUint32(4,version,true);
  view.setUint32(8,manifestSize,true);
  return bytes;
}

/** @param {Uint8Array} bytes @param {number} fileSize */
export function decodeVerbHeader(bytes,fileSize) {
  if (bytes.length !== VERB_HEADER_SIZE || !magic.every((b,i)=>bytes[i]===b)) throw new Error("Invalid .verb project");
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if (view.getUint32(4,true) !== version) throw new Error("Unsupported .verb version");
  const length = view.getUint32(8,true);
  if (!length || length > maxManifestBytes || VERB_HEADER_SIZE + length >= fileSize) throw new Error("Invalid .verb project");
  return length;
}
