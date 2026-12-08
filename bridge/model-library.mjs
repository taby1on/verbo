import {access, readFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const catalogVersion = 2;
const bundledLibrary = fileURLToPath(new URL('./bundled-library/', import.meta.url));

export async function libraryDirectory() {
  if (process.env.OFFSET_MODEL_LIBRARY) return path.resolve(process.env.OFFSET_MODEL_LIBRARY);
  const personal = path.join(homedir(), '.verbo', 'models');
  try {
    await access(personal);
    return personal;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return bundledLibrary;
  }
}

export async function readLibraryCatalog(directory) {
  const filename = path.join(directory, 'catalog.json');
  const catalog = JSON.parse(await readFile(filename, 'utf8'));
  if (!Array.isArray(catalog.models) || !catalog.models.length) {
    throw new Error('No iPhone models are installed in ' + filename);
  }
  const ids = new Set();
  for (const entry of catalog.models) {
    if (!entry?.id || !entry.name || !entry.model || !entry.metadata || ids.has(entry.id)) {
      throw new Error('Invalid or duplicate device in ' + filename);
    }
    ids.add(entry.id);
  }
  return catalog;
}

export function defaultDevice(models) {
  return models.find(entry => entry.id === 'iphoneair')?.id ?? models[0].id;
}
