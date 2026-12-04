import {cp, copyFile, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {makeTablet, tablets} from './tablets.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.resolve(here, '../public/phone-stage');
const library = process.env.OFFSET_MODEL_LIBRARY && path.resolve(process.env.OFFSET_MODEL_LIBRARY);
const devices = [
  ['iphone18pro','iPhone 18 Pro',325,688,30,19],
  ['iphone18promax','iPhone 18 Pro Max',355,748,32,20],
  ['iphoneair','iPhone Air',332,707,32,12],
  ['iphone17','iPhone 17',319,680,29,17],
  ['iphone17pro','iPhone 17 Pro',326,689,30,20],
  ['iphone17promax','iPhone 17 Pro Max',355,748,32,20],
  ['iphone17e','iPhone 17e',311,665,28,17],
  ['iphoneduo','iPhone Duo',590,645,26,13],
].map(([id,name,width,height,radius,depth]) => ({id,name,width,height,radius,depth,foldable:id==='iphoneduo'}));

async function readJSON(file){return JSON.parse(await readFile(file,'utf8'));}
async function saveJSON(file,value){await writeFile(file,JSON.stringify(value));}

async function installDevice(device){
  const relative='devices/'+device.id;
  const directory=path.join(target,relative);
  await mkdir(directory,{recursive:true});
  await writeFile(path.join(directory,'device.glb'),makeTablet(device));
  const screens=device.foldable?['ScreenLeft','ScreenRight']:['Screen'];
  const metadata={
    name:device.name,frontDirection:[0,0,1],upDirection:[0,1,0],
    screenBindings:screens.map(mesh=>({mesh,material:'Display',group:'screen',label:'屏幕'})),
  };
  if(device.foldable)metadata.fold={animation:'Open',closedTime:0,openTime:1,rigidHinges:true};
  await saveJSON(path.join(directory,'device.json'),metadata);
  return {id:device.id,name:device.name,model:relative+'/device.glb',metadata:relative+'/device.json'};
}

function relativeAsset(value){
  const relative=path.posix.normalize(value);
  if(relative==='..'||relative.startsWith('../')||path.isAbsolute(relative))throw Error('Invalid catalog path: '+value);
  return relative;
}

async function installLibrary(){
  const original=await readJSON(path.join(library,'catalog.json'));
  const models=[];
  for(const entry of original.models){
    const model=relativeAsset(entry.model),metadata=relativeAsset(entry.metadata);
    const destination=path.join(target,model);
    await mkdir(path.dirname(destination),{recursive:true});
    if(entry.format==='usdc-legacy'){
      await cp(path.join(library,path.dirname(model)),path.dirname(destination),{recursive:true});
    }else{
      await copyFile(path.join(library,model),destination);
    }
    const {id,name,frontDirection,upDirection,screenGroups,screenBindings,fold}=await readJSON(path.join(library,metadata));
    await mkdir(path.dirname(path.join(target,metadata)),{recursive:true});
    await saveJSON(path.join(target,metadata),{id,name,frontDirection,upDirection,screenGroups,screenBindings,fold});
    models.push({id:entry.id,name:entry.name,model,metadata,format:entry.format});
  }
  return models;
}

// Rebuild the generated directory so switching back to public assets removes previous private models.
await rm(target,{recursive:true,force:true});
await cp(path.join(here,'runtime'),target,{recursive:true});
await copyFile(path.join(here,'stage-runtime.mjs'),path.join(target,'stage-runtime.mjs'));
await mkdir(path.join(target,'vendor/gsap'),{recursive:true});
await copyFile(path.resolve(here,'../node_modules/gsap/dist/gsap.min.js'),path.join(target,'vendor/gsap/gsap.min.js'));
const models=library?await installLibrary():await Promise.all(devices.map(installDevice));
const generatedTablets=await Promise.all(tablets.filter(t=>!models.some(m=>m.id===t.id)).map(installDevice));
await saveJSON(path.join(target,'catalog.json'),{schemaVersion:1,models:[...models,...generatedTablets]});
