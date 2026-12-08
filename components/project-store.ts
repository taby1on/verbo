import type { Project } from "./project";
import { normalizeRenderOptions } from "./render-options";

type StoredProject = Omit<Project, "media"> & { mediaRevision: string | null };
export type ProjectSummary = Pick<Project, "id" | "name" | "updatedAt" | "thumbnail" | "device" | "aspect" | "renderOptions"> & {
  firstFrame: Project["frames"][number];
  frameCount: number;
  duration: number;
};

const DB_NAME = "offset-studio-projects";
const LIBRARY = "library";
const FILES = "projects"; // Also contains the v1 "workspace" and media records during upgrade.
const ACTIVE = "active-project";
const mediaKey = (id: string) => "media/" + id;
const fileRevision = new WeakMap<File, string>();
let connection: Promise<IDBDatabase> | undefined;

function discardLegacyPreviews(project: StoredProject): StoredProject {
  const {thumbnail: _cover, ...rest} = project;
  return {...rest, frames: project.frames.map(({thumbnail: _preview, ...frame}) => frame)};
}

function database(): Promise<IDBDatabase> {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 3);
    let blocked = false;
    open.onblocked = () => {
      blocked = true;
      connection = undefined;
      reject(new Error("Close older Offset Studio tabs, then reload this tab to upgrade your projects."));
    };
    open.onupgradeneeded = event => {
      const db = open.result;
      if (event.oldVersion === 2) {
        const records = open.transaction!.objectStore(LIBRARY).openCursor();
        records.onsuccess = () => {
          const cursor = records.result;
          if (!cursor) return;
          const project: StoredProject = cursor.value;
          if (project.thumbnail || project.frames.some(frame => frame.thumbnail)) cursor.update(discardLegacyPreviews(project));
          cursor.continue();
        };
        return;
      }
      const library = db.createObjectStore(LIBRARY, { keyPath: "id" });
      const files = event.oldVersion === 0 ? db.createObjectStore(FILES) : open.transaction!.objectStore(FILES);
      const legacy = files.get("workspace");
      legacy.onsuccess = () => {
        const old = legacy.result;
        if (old?.version !== 1 || !old.frames?.length) return;
        const key = old.mediaKey ?? (old.screenStored ? "screen" : null);
        function migrate(media?: File) {
          const id = crypto.randomUUID();
          const { mediaKey: _key, screenStored: _flag, media: _file, ...rest } = old;
          const doc: StoredProject = {
            ...rest, id, updatedAt: Date.now(), renderOptions: normalizeRenderOptions(old.renderOptions),
            mediaRevision: media ? crypto.randomUUID() : null,
          };
          library.add(discardLegacyPreviews(doc));
          if (media) files.put(media, mediaKey(id));
          files.put(id, ACTIVE);
          files.delete("workspace");
          if (key) files.delete(key);
        }
        if (key) {
          const getFile = files.get(key);
          getFile.onsuccess = () => {
            if (!getFile.result && !(old.media instanceof File)) {
              open.transaction?.abort();
              return;
            }
            migrate(getFile.result ?? old.media);
          };
        } else migrate(old.media);
      };
    };
    open.onerror = () => { connection = undefined; reject(open.error); };
    open.onsuccess = () => {
      const db = open.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => { db.close(); connection = undefined; };
      db.onclose = () => { connection = undefined; };
      resolve(db);
    };
  });
  return connection;
}

// All reads/writes for one operation share a transaction, including its original media.
async function transact<T>(mode: IDBTransactionMode, operation: (
  docs: IDBObjectStore, files: IDBObjectStore, finish: (value: T) => void, fail: (error: Error) => void
) => void): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([LIBRARY, FILES], mode);
    let value: T, failure: Error | undefined;
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(failure ?? tx.error ?? new Error("Project storage operation failed"));
    operation(tx.objectStore(LIBRARY), tx.objectStore(FILES), v => { value = v; }, e => { failure = e; tx.abort(); });
  });
}

export function listProjects(): Promise<ProjectSummary[]> {
  return transact("readonly", (docs, _files, finish) => {
    const entries: ProjectSummary[] = [];
    const request = docs.openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) { finish(entries.sort((a,b) => b.updatedAt-a.updatedAt || a.id.localeCompare(b.id))); return; }
      const p: StoredProject = cursor.value;
      entries.push({ id: p.id, name: p.name, device: p.device, updatedAt: p.updatedAt, thumbnail: p.thumbnail,
        renderOptions: p.renderOptions, aspect: p.aspect, firstFrame: p.frames[0], frameCount: p.frames.length, duration: p.frames.reduce((n,f) => n+f.duration, 0) });
      cursor.continue();
    };
  });
}

export function readProject(id?: string): Promise<Project | undefined> {
  return transact("readonly", (docs, files, finish, fail) => {
    function load(key?: string) {
      if (!key) { finish(undefined); return; }
      const request = docs.get(key);
      request.onsuccess = () => {
        const stored: StoredProject | undefined = request.result;
        if (!stored) { finish(undefined); return; }
        const { mediaRevision, ...project } = stored;
        if (!mediaRevision) { finish({ ...project, media: null }); return; }
        const media = files.get(mediaKey(stored.id));
        media.onsuccess = () => {
          const file: File | undefined = media.result;
          if (!file) { fail(new Error("Project media is missing")); return; }
          fileRevision.set(file, mediaRevision);
          finish({ ...project, media: file });
        };
      };
    }
    if (id) load(id);
    else {
      const active = files.get(ACTIVE);
      active.onsuccess = () => load(active.result);
    }
  });
}

function putSnapshot(docs: IDBObjectStore, files: IDBObjectStore, project: Project, previous?: StoredProject) {
  const {media, ...fields} = project;
  const revision = media ? fileRevision.get(media) ?? crypto.randomUUID() : null;
  if (media && revision) {
    fileRevision.set(media, revision);
    if (revision !== previous?.mediaRevision) files.put(media, mediaKey(project.id));
  } else if (previous?.mediaRevision) files.delete(mediaKey(project.id));
  docs.put({ ...fields, thumbnail: fields.thumbnail ?? previous?.thumbnail, mediaRevision: revision } satisfies StoredProject);
}

export function ensureStarterProject(starter: Project): Promise<void> {
  return transact("readwrite", (docs, files) => {
    const first = docs.openKeyCursor();
    first.onsuccess = () => {
      if (!first.result) {
        putSnapshot(docs, files, starter);
        files.put(starter.id, ACTIVE);
      } else {
        const firstId = first.result.primaryKey;
        const active = files.getKey(ACTIVE);
        active.onsuccess = () => { if (active.result === undefined) files.put(firstId, ACTIVE); };
      }
    };
  });
}

export function writeProject(project: Project): Promise<void> {
  return transact("readwrite", (docs, files) => {
    const current = docs.get(project.id);
    current.onsuccess = () => {
      const previous: StoredProject | undefined = current.result;
      // Another tab may already have committed a more recent edit.
      if (previous && project.updatedAt < previous.updatedAt) return;
      putSnapshot(docs, files, project, previous);
      const active = files.getKey(ACTIVE);
      active.onsuccess = () => { if (active.result === undefined) files.put(project.id, ACTIVE); };
    };
  });
}

export function setActiveProject(id: string): Promise<void> {
  return transact("readwrite", (docs, files, _finish, fail) => {
    const key = docs.getKey(id);
    key.onsuccess = () => {
      if (key.result === undefined) fail(new Error("Project not found"));
      else files.put(id, ACTIVE);
    };
  });
}

export function renameProject(id: string, name: string): Promise<void> {
  const clean = name.trim();
  if (!clean) return Promise.reject(new Error("Project name is required"));
  return transact("readwrite", (docs, _files, _finish, fail) => {
    const request = docs.get(id);
    request.onsuccess = () => {
      const doc: StoredProject | undefined = request.result;
      if (!doc) { fail(new Error("Project not found")); return; }
      docs.put({ ...doc, name: clean, updatedAt: Math.max(Date.now(), doc.updatedAt) });
    };
  });
}
