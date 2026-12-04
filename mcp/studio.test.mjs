import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import fs from "node:fs/promises";
import {createServer} from "node:http";
import os from "node:os";
import path from "node:path";
import {test} from "node:test";
import {setTimeout as delay} from "node:timers/promises";
import {promisify} from "node:util";

test("installed agents open the same persistent local editor across launches and rebuilds", async t => {
  const occupied = createServer((req,res) => res.end("another service"));
  try {
    await new Promise((resolve,reject) => occupied.once("error",reject).listen(0,"127.0.0.1",resolve));
  } catch (error) {
    if (error.code === "EPERM") return t.skip("Loopback ports are unavailable in this sandbox");
    throw error;
  }
  t.after(() => occupied.close());
  const repo = await fs.mkdtemp(path.join(os.tmpdir(),"Verbo product "));
  t.after(() => fs.rm(repo,{force:true,recursive:true}));
  const root = path.join(repo,".verbo","runtime");
  const portFile = path.join(repo,".verbo","studio-port");
  const buildFile = path.join(root,".next","BUILD_ID");
  for (const dir of ["mcp",".next","node_modules/next"]) await fs.mkdir(path.join(root,dir),{recursive:true});
  for (const name of ["workspace.mjs","studio.mjs","studio-host.mjs"])
    await fs.copyFile(new URL(name,import.meta.url),path.join(root,"mcp",name));
  await fs.writeFile(path.join(root,"node_modules/next/package.json"),JSON.stringify({type:"module",exports:"./index.js"}));
  await fs.writeFile(path.join(root,"node_modules/next/index.js"),`
    export default function next() {
      return {
        prepare: () => new Promise(resolve => setTimeout(resolve,250)),
        getRequestHandler: () => async (req,res) => res.end("Studio " + process.pid),
      };
    }
  `);
  await fs.writeFile(buildFile,"first-build");
  const busyPort = occupied.address().port;
  await fs.writeFile(portFile, String(busyPort));
  const invoke = async () => {
    const {stdout} = await promisify(execFile)(process.execPath, ["--input-type=module","-e",
      'import {studioOrigin} from "./mcp/workspace.mjs"; console.log(await studioOrigin());'],
      {cwd:root,env:{...process.env,OFFSET_STUDIO_ORIGIN:""},timeout:12000});
    return stdout.trim();
  };
  const [origin, parallel] = await Promise.all([invoke(),invoke()]);
  assert.equal(origin,parallel);
  assert.notEqual(new URL(origin).port,String(busyPort));
  // Child exits have already occurred. Only the detached editor can serve this.
  const original = await (await fetch(origin)).text();
  assert.match(original,/^Studio \d+$/);
  await new Promise(resolve => occupied.close(resolve));
  assert.equal(await invoke(),origin);
  assert.equal(await (await fetch(origin)).text(),original);
  await fs.writeFile(buildFile,"second-build");
  assert.equal(await invoke(),origin);
  assert.notEqual(await (await fetch(origin)).text(),original);
  assert.equal((await fs.readFile(portFile,"utf8")).trim(),new URL(origin).port);
  await fs.unlink(buildFile);
  for (let i=0; i<50; i++) {
    try { await fetch(origin); } catch { return; }
    await delay(100);
  }
  assert.fail("Removing the runtime did not release the editor port");
});
