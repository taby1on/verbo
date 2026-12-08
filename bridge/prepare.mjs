import {cp, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {catalogVersion, defaultDevice, libraryDirectory, readLibraryCatalog} from './model-library.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(here, '../public/phone-stage');
const library = await libraryDirectory();
const source = await readLibraryCatalog(library);

function relativeAsset(value) {
  const relative = path.posix.normalize(value);
  if (relative === '.' || relative === '..' || relative.startsWith('../') ||
      path.isAbsolute(relative) || /[:\\?#]/.test(relative)) throw Error('Invalid catalog path: ' + value);
  return relative;
}

async function stageModel(entry, stage) {
  const model = relativeAsset(entry.model);
  const metadata = relativeAsset(entry.metadata);
  const filename = path.join(library, model);
  const destination = path.join(stage, model);
  await mkdir(path.dirname(destination), {recursive:true});
  if (entry.format === 'usdc-legacy') {
    if (path.dirname(model) === '.') throw Error('A USD model needs its own directory for texture dependencies.');
    await cp(path.dirname(filename), path.dirname(destination), {recursive:true});
  } else {
    const bytes = await readFile(filename);
    if (bytes.length < 20 || bytes.toString('ascii', 0, 4) !== 'glTF' || bytes.readUInt32LE(4) !== 2 ||
        bytes.readUInt32LE(8) !== bytes.length || bytes.toString('ascii', 16, 20) !== 'JSON') {
      throw Error('Invalid GLB for ' + entry.id);
    }
    const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
    if (gltf.asset?.generator === 'Offset Studio procedural device') {
      throw Error('The installed library contains a retired placeholder for ' + entry.id + '. Use the full device asset.');
    }
    await writeFile(destination, bytes);
  }
  const {id,name,frontDirection,upDirection,screenGroups,screenBindings,fold} =
    JSON.parse(await readFile(path.join(library, metadata), 'utf8'));
  await mkdir(path.dirname(path.join(stage, metadata)), {recursive:true});
  await writeFile(path.join(stage, metadata), JSON.stringify({id,name,frontDirection,upDirection,screenGroups,screenBindings,fold}));
  return {id:entry.id, name:entry.name, model, metadata, format:entry.format};
}

// Stage the entire scene before swapping it in, including removal of assets from older builds.
const temporary = await mkdtemp(path.resolve(here, '../.verbo-stage-'));
const staged = path.join(temporary, 'next');
const previous = path.join(temporary, 'previous');
let rotated = false;
try {
  await cp(path.join(here,'runtime'), staged, {recursive:true});
  await copyFile(path.join(here,'stage-runtime.mjs'), path.join(staged,'stage-runtime.mjs'));
  await mkdir(path.join(staged,'vendor/gsap'), {recursive:true});
  await copyFile(path.resolve(here,'../node_modules/gsap/dist/gsap.min.js'), path.join(staged,'vendor/gsap/gsap.min.js'));

  const models = [];
  for (const entry of source.models) models.push(await stageModel(entry, staged));
  const catalog = {schemaVersion:catalogVersion, defaultDevice:defaultDevice(models), models};
  try {
    await copyFile(path.join(library, 'CREDITS.md'), path.join(staged, 'CREDITS.md'));
    catalog.credits = 'CREDITS.md';
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await writeFile(path.join(staged,'catalog.json'), JSON.stringify(catalog));

  try {
    await rename(target, previous);
    rotated = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    await rename(staged, target);
  } catch (error) {
    if (rotated) await rename(previous, target);
    throw error;
  }
} finally {
  await rm(temporary,{recursive:true,force:true});
}
