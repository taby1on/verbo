import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {createProject,inspectProject,readProjectManifest,updateProject} from "./projects.mjs";

async function fixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),"verbo-project-test-"));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return name=>path.join(root,name);
}
async function mediaBytes(source) {
  const {mediaOffset}=await readProjectManifest(source);
  return (await fs.readFile(source)).subarray(mediaOffset);
}

test("native project preserves camera settings and media through independent revisions",async t=>{
  const file=await fixture(t), original=file("draft.verb"), revised=file("revision.verb");
  const created=await createProject({destination:original,name:"相机",aspect:"9:16",frames:[
    {pose:"front",duration:0.5,ease:"accelerate"},
    {pose:"detail",offset:[12,-35],scale:145,bezier:[.2,.1,.8,.99],fold:.3},
  ]});
  assert.equal(created.durationSeconds,.5);
  assert.equal(created.media.name,"After Hours.jpg");
  assert.equal(created.frames[1].pose,"detail");
  assert.equal((await readProjectManifest(original)).manifest.frames[1].pose,2);
  const updated=await updateProject({source:original,destination:revised,renderOptions:{fps:60},scene:{blur:0},name:"Edited"});
  assert.equal(updated.renderOptions.quality,"high");
  assert.equal(updated.renderOptions.fps,60);
  assert.equal(updated.scene.blur,0);
  assert.deepEqual(updated.frames,created.frames);
  assert.deepEqual(await mediaBytes(original),await mediaBytes(revised));
  assert.deepEqual(await inspectProject(original),created);
  const newImage=file("replacement.png");
  const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3LkAAAAASUVORK5CYII=","base64");
  await fs.writeFile(newImage,png);
  const newProject=file("new-media.verb");
  const replaced=await updateProject({source:revised,destination:newProject,mediaPath:newImage});
  assert.equal(replaced.media.type,"image/png");
  assert.equal(replaced.media.name,"replacement.png");
  assert.deepEqual(await mediaBytes(newProject),png);
});

test("concurrent creates never overwrite and invalid input leaves no artifact",async t=>{
  const file=await fixture(t), target=file("same.verb");
  const results=await Promise.allSettled(["one","two"].map(name=>createProject({destination:target,name})));
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(results.filter(r=>r.status==="rejected").length,1);
  const winner=await inspectProject(target);
  await assert.rejects(updateProject({source:target,destination:target,name:"overwrite"}),/already exists/i);
  assert.deepEqual(await inspectProject(target),winner);
  await assert.rejects(createProject({destination:file("bad.verb"),frames:[{pose:"nonexistent"}]}),/Unknown camera pose/);
  await assert.rejects(fs.access(file("bad.verb")));
  const truncated=file("truncated.verb");
  await fs.writeFile(truncated,(await fs.readFile(target)).subarray(0,-1));
  await assert.rejects(inspectProject(truncated),/Invalid .verb/);
  const invalid=file("broken.jpg");
  await fs.writeFile(invalid,"plain text");
  await assert.rejects(createProject({destination:file("bad-media.verb"),mediaPath:invalid}),/not a valid image/);
  await assert.rejects(fs.access(file("bad-media.verb")));
});
