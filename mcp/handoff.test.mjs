import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {text} from "node:stream/consumers";
import {once} from "node:events";

test("an editing link serves the selected file once after the agent has exited", async t => {
  const repo=await fs.mkdtemp(path.join(os.tmpdir(),"verbo-handoff-"));
  t.after(()=>fs.rm(repo,{recursive:true,force:true}));
  const file=path.join(repo,"sample.verb");
  await fs.writeFile(file,"example-project");
  const studio="https://editor.example.test";
  const code="import {projectLink} from "+JSON.stringify(new URL("./handoff.mjs",import.meta.url).href)+
    "; console.log(JSON.stringify(await projectLink(process.argv[1],process.argv[2])))";
  const agent=spawn(process.execPath,["--input-type=module","-e",code,file,studio]);
  const [[exit],out,err]=await Promise.all([once(agent,"exit"),text(agent.stdout),text(agent.stderr)]);
  if(exit!==0 && /listen EPERM/.test(err)) return t.skip("This sandbox disallows loopback ports");
  assert.equal(exit,0,err);
  const {url}=JSON.parse(out);
  const {origin,hash}=new URL(url);
  assert.equal(origin,studio);
  const match=/^#verbo-open=(\d+)\.([0-9a-f]{64})$/.exec(hash);
  const endpoint="http://127.0.0.1:"+match[1]+"/project";
  const read=origin=>fetch(endpoint,{method:"POST",headers:{Origin:origin,Authorization:"Bearer "+match[2]}});
  assert.equal((await read("https://other.example.test")).status,403);
  const response=await read(studio);
  assert.equal(response.headers.get("access-control-allow-origin"),studio);
  assert.equal(await response.text(),"example-project");
  const replay=await read(studio).catch(()=>null);
  assert.ok(!replay || !replay.ok);
});
