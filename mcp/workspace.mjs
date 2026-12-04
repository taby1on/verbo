import fs from "node:fs/promises";
import path from "node:path";
import {installedRuntime, startInstalledStudio} from "./studio.mjs";

export async function openWorkspace(directory) {
  const root = await fs.realpath(path.resolve(directory));
  if (!(await fs.stat(root)).isDirectory()) throw Error("Choose a workspace directory.");
  function inside(filename) {
    const relative = path.relative(root, filename);
    if (relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
      throw Error("The path is outside the configured Verbo workspace.");
    }
    return filename;
  }
  function resolve(file, extension) {
    if (!file.trim() || file.includes("\0")) throw Error("A workspace filename is required.");
    const absolute = inside(path.resolve(root, file));
    if (extension && path.extname(absolute).toLowerCase() !== extension) throw Error("Expected a " + extension + " file.");
    return absolute;
  }
  async function input(file, extension) {
    const absolute = inside(await fs.realpath(resolve(file, extension)));
    if (!(await fs.stat(absolute)).isFile()) throw Error("Expected a regular file.");
    return absolute;
  }
  async function output(file, extension) {
    const absolute = resolve(file, extension);
    let parent = root;
    for (const segment of path.relative(root, path.dirname(absolute)).split(path.sep).filter(Boolean)) {
      const next = path.join(parent, segment);
      await fs.mkdir(next).catch(e => { if (e.code !== "EEXIST") throw e; });
      parent = inside(await fs.realpath(next));
      if (!(await fs.stat(parent)).isDirectory()) throw Error("The output parent must be a directory.");
    }
    const dest = path.join(parent, path.basename(absolute));
    const exists = await fs.lstat(dest).catch(e => { if (e.code !== "ENOENT") throw e; return null; });
    if (exists) throw Error("Destination already exists. Choose a new filename to preserve the previous version.");
    return dest;
  }
  return {input, output, relative: file => path.relative(root, file), root};
}

export async function studioOrigin() {
  const explicit = process.env.OFFSET_STUDIO_ORIGIN;
  if (installedRuntime && !explicit) return startInstalledStudio();
  const candidates = explicit ? [explicit] : ["http://127.0.0.1:3000", "http://127.0.0.1:4181"];
  for (const candidate of candidates) {
    const url = new URL(candidate);
    if (!["http:", "https:"].includes(url.protocol) || !["127.0.0.1","localhost","[::1]"].includes(url.hostname)
        || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw Error("OFFSET_STUDIO_ORIGIN must be a loopback HTTP(S) origin.");
    }
    try {
      const response = await fetch(new URL("/agent/render", url), {redirect:"error",signal:AbortSignal.timeout(2500)});
      if (response.ok && (await response.text()).includes('data-verbo-render="1"')) return url.origin;
    } catch { /* Try the other default port if a local service is offline. */ }
  }
  throw Error("Verbo Studio is unavailable. Run npm run dev in the Verbo checkout, or set OFFSET_STUDIO_ORIGIN to the running local Studio.");
}
