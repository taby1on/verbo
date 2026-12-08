import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {Client} from "@modelcontextprotocol/client";
import {StdioClientTransport} from "@modelcontextprotocol/client/stdio";

test("an MCP client discovers tools, edits native projects and respects workspace boundaries", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "verbo-mcp-test-"));
  const workspace = path.join(root, "workspace");
  const client = new Client({name:"verbo-integration-test",version:"1.0.0"});
  t.after(async () => {
    try { await client.close(); }
    finally { await fs.rm(root, {recursive:true, force:true}); }
  });
  await fs.mkdir(workspace);
  const server = fileURLToPath(new URL("./server.mjs", import.meta.url));
  await client.connect(new StdioClientTransport({
    command:process.execPath, args:[server,"--workspace",workspace], cwd:root,
  }));
  const call = (name,args) => client.callTool({name:"verbo_"+name, arguments:args});
  async function invoke(name,args) {
    const result = await call(name,args);
    assert.ok(!result.isError, JSON.stringify(result.content));
    assert.ok(result.structuredContent, "tool did not return structured data");
    return result.structuredContent;
  }
  async function expectError(name,args,pattern) {
    const result = await call(name,args);
    assert.equal(result.isError,true);
    assert.match(result.content.find(part=>part.type==="text")?.text ?? "", pattern);
  }

  const {tools} = await client.listTools();
  for (const action of ["catalog","inspect_media","create_project","inspect_project","update_project","open_project","preview","render","render_storyboard"])
    assert.ok(tools.some(tool=>tool.name==="verbo_"+action), "missing tool "+action);
  const catalog = await invoke("catalog",{});
  assert.ok(catalog.devices.length>0);
  const created = await invoke("create_project",{name:"Draft",destination:"one.verb",frames:[
    {pose:"front",duration:1.5},{pose:"detail",scale:135,duration:0},
  ]});
  assert.ok(catalog.devices.some(device=>device.id===created.device));
  assert.equal(created.path,"one.verb");
  assert.equal(created.durationSeconds,1.5);
  const revised = await invoke("update_project",{source:"one.verb",destination:"two.verb",name:"Edited",renderOptions:{fps:60}});
  const inspected = await invoke("inspect_project",{source:"two.verb"});
  assert.deepEqual(inspected,revised);
  assert.equal(inspected.name,"Edited");
  assert.equal(inspected.renderOptions.fps,60);
  assert.deepEqual(inspected.frames,created.frames);
  assert.deepEqual(inspected.media,created.media);
  await expectError("create_project",{destination:"one.verb",name:"Replacement"},/already exists/i);
  assert.deepEqual(await invoke("inspect_project",{source:"one.verb"}),created);

  const outside = path.join(root,"other");
  await fs.mkdir(outside);
  await fs.copyFile(path.join(workspace,"one.verb"), path.join(outside,"external.verb"));
  await fs.symlink(outside,path.join(workspace,"linked"),"junction");
  await expectError("inspect_project",{source:"linked/external.verb"},/outside.*workspace/i);
  await expectError("create_project",{destination:"linked/escaped.verb"},/outside.*workspace/i);
  await assert.rejects(fs.stat(path.join(outside,"escaped.verb")),{code:"ENOENT"});
});
