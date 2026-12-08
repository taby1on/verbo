import {parseArgs} from "node:util";
import {McpServer} from "@modelcontextprotocol/server";
import {serveStdio} from "@modelcontextprotocol/server/stdio";
import {z} from "zod/v4";
import {createProject, getCatalog, inspectProject, updateProject} from "./projects.mjs";
import {openWorkspace, studioOrigin} from "./workspace.mjs";
import {editorOrigin, openInBrowser, projectLink} from "./handoff.mjs";
import {renderStoryboard} from "./storyboard.mjs";
import {CANVAS_SIZES, FRAME_RATES, POSES, QUALITIES, RESOLUTIONS} from "../shared/editor-presets.mjs";

const file = z.string().min(1);
const aspect = z.enum(Object.keys(CANVAS_SIZES));
const resolution = z.union(RESOLUTIONS.map(n => z.literal(n)));
const fps = z.union(FRAME_RATES.map(n => z.literal(n)));
const quality = z.enum(QUALITIES);
const renderFields = {resolution:resolution.optional(), fps:fps.optional(), quality:quality.optional()};
const n = z.number();
const unit = n.min(0).max(1);
const percent = n.min(0).max(100);
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const rotation = z.array(n).length(3).describe("Degrees around X, Y, Z.");
const bezier = z.array(unit).length(4).describe("Cubic Bézier [x1,y1,x2,y2].");
const scene = z.strictObject({
  palette:n.int().nonnegative().optional(),key:percent.optional(),ambient:percent.optional(),
  focus:unit.optional(),range:unit.optional(),blur:percent.optional(),
});
const keyframe = z.strictObject({
  pose:z.enum(POSES.map(p=>p.key)).optional(),id:z.string().min(1).optional(),duration:n.nonnegative().optional().describe("Seconds until the next frame; a final positive duration holds the last pose."),
  rotation:rotation.optional(),scale:n.positive().optional().describe("Zoom percent relative to the pose; 100 keeps its native framing."),
  offset:z.array(n).length(2).optional().describe("[x,y] offset in design-canvas pixels; positive goes right/down."),
  fold:unit.optional().describe("Duo hinge: 0 closed, 1 open."),
  ease:z.enum(["linear","smooth","accelerate"]).optional(),bezier:bezier.optional(),
});
const projectFields = {
  destination:file.describe("New .verb file in the workspace."),name:z.string().trim().min(1).optional(),
  mediaPath:file.optional().describe("Local screen image or video. Omit on create to use the bundled sample."),
  device:z.string().min(1).optional().describe("Device ID from verbo_catalog."),aspect:aspect.optional(),
  color:z.union([color,z.literal("")]).optional(),scene:scene.optional(),
  renderOptions:z.strictObject(renderFields).optional(),frames:z.array(keyframe).min(1).optional(),
};

const view = z.strictObject({
  t:unit, rotation:rotation.optional(),scale:n.positive().optional().describe("Absolute camera factor; 1 frames a full device."),
  offset:z.array(n).length(2).optional().describe("Normalized device center; [0.5,0.5] centers the device."),
  curve:bezier.optional(),
});
const shot = z.strictObject({
  model:z.string().min(1),clip:file,start:n.nonnegative(),end:n.positive(),duration:n.positive(),
  views:z.array(view).min(1),background:z.union([color,z.literal("copper")]).optional(),color:color.optional(),fold:unit.optional(),
  label:z.strictObject({kicker:z.string().optional(),title:z.string().optional(),body:z.string().optional(),
    align:z.enum(["left","right"]).optional(),y:unit.optional()}).optional(),
});

function result(data, extra=[]) {
  return {structuredContent:data, content:[{type:"text",text:JSON.stringify(data)},...extra]};
}

function buildServer(workspace) {
  const server = new McpServer({name:"verbo",version:"0.1.4"},{instructions:
    "For installation requests, confirm successful installation in English and finish. When the user asks to edit a supplied recording, inspect it to identify actions and their visible results, then choose timestamps and focus areas. Use the catalog to select devices and camera poses. Author native .verb files for edits the user can continue in Studio. Preview at the moment of the interaction, then render. Use render_storyboard for a cut across multiple devices or source clips. Persist edits under a new destination filename."});
  function tool(name, description, shape, readOnly, handler) {
    server.registerTool("verbo_"+name,{description,inputSchema:z.strictObject(shape),
      annotations:{readOnlyHint:readOnly,destructiveHint:false,openWorldHint:false}},handler);
  }
  tool("catalog","List available device IDs, camera poses, stage palettes, easing curves, media types and export options.",{},true,async()=>result(await getCatalog()));
  tool("inspect_media","Inspect a local image or screen recording before planning shots. Returns dimensions, duration, and timestamped visual samples. Omit times to sample across the recording, or request exact seconds to understand a UI action.",{
    source:file,times:z.array(n.nonnegative()).min(1).max(6).optional(),
  },true,async({source,times},ctx)=>{
    const filename=await workspace.input(source);
    const {sampleMedia}=await import("./media.mjs");
    const {metadata,samples}=await sampleMedia({source:filename,times,signal:ctx.mcpReq.signal});
    const data={...metadata,path:workspace.relative(filename),
      requestedTimes:samples.map(s=>s.requestedTime),sampleTimes:samples.map(s=>s.time)};
    return result(data,samples.flatMap(s=>[{type:"text",text:"Sample at "+s.time+" s"},{type:"image",mimeType:s.mimeType,data:s.data}]));
  });
  tool("inspect_project","Read an existing .verb timeline, scene, media metadata and export settings.",{source:file},true,async ({source})=>{
    const filename = await workspace.input(source,".verb");
    return result({path:workspace.relative(filename),...await inspectProject(filename)});
  });
  async function author(args, update) {
    const source = update ? await workspace.input(args.source,".verb") : undefined;
    const mediaPath = args.mediaPath && await workspace.input(args.mediaPath);
    const destination = await workspace.output(args.destination,".verb");
    const project = update ? await updateProject({...args,source,destination,mediaPath}) : await createProject({...args,destination,mediaPath});
    return result({path:workspace.relative(destination),...project});
  }
  tool("create_project","Create an editable .verb with embedded screen media and a camera timeline. Omit frames for the editor's default camera sequence.",projectFields,false,args=>author(args,false));
  tool("update_project","Save a revised .verb as a new file. Omitted fields are preserved; frames, if supplied, replace the timeline. An omitted mediaPath preserves the embedded original.",{source:file,...projectFields},false,args=>author(args,true));
  tool("open_project","Hand an editable project to the user. To open Studio on this machine when requested, pass openInBrowser:true. Return the URL as well. The one-use link is valid for ten minutes, including after the agent exits.",{
    source:file, openInBrowser:z.boolean().optional(),
  },false,async({source,openInBrowser:launch})=>{
    const filename = await workspace.input(source,".verb");
    await inspectProject(filename);
    const link=await projectLink(filename,await editorOrigin(workspace,studioOrigin));
    return result(launch?{...link,browserRequested:await openInBrowser(link.url)}:link);
  });
  async function render(args, extension, ctx) {
    const source = await workspace.input(args.source,".verb");
    const origin = await studioOrigin();
    const destination = await workspace.output(args.destination,extension);
    const {renderProject} = await import("./render.mjs");
    const meta = await renderProject({...args,source,destination,origin,signal:ctx.mcpReq.signal});
    const data = {...meta,path:workspace.relative(destination)};
    if (extension === ".mp4") return result(data);
    const {default:sharp} = await import("sharp");
    const thumbnail = await sharp(destination).resize({width:900,height:900,fit:"inside",withoutEnlargement:true}).jpeg({quality:85}).toBuffer();
    return result(data,[{type:"image",mimeType:"image/jpeg",data:thumbnail.toString("base64")}]);
  }
  tool("preview","Save a full-resolution PNG from the native editor and return an inline visual preview to inspect the camera framing.",{
    source:file,destination:file,time:n.nonnegative().optional().describe("Seconds into the timeline, default zero."),
    resolution:resolution.optional(),quality:quality.optional(),
  },false,(args,ctx)=>render(args,".png",ctx));
  tool("render","Render the editable .verb as a silent H.264 MP4. Omitted options use the project's saved export settings.",{
    source:file,destination:file,...renderFields,
  },false,(args,ctx)=>render(args,".mp4",ctx));
  tool("render_storyboard","Cut multiple media clips onto different devices and export one silent MP4. Each shot trims [start,end] in source seconds, retimes it to duration and interpolates its own views (t=0..1).",{
    destination:file,aspect:aspect.optional(),...renderFields,shots:z.array(shot).min(1),
  },false,async(args,ctx)=>{
    const destination = await workspace.output(args.destination,".mp4");
    return result(await renderStoryboard(args,destination,workspace,await studioOrigin(),ctx.mcpReq.signal));
  });
  return server;
}

try {
  const {values} = parseArgs({options:{workspace:{type:"string"},"help":{type:"boolean"}}});
  if (values.help) console.error("node mcp/server.mjs --workspace <media-and-project-folder>");
  else {
    const workspace = await openWorkspace(values.workspace || process.cwd());
    serveStdio(()=>buildServer(workspace));
  }
} catch (error) {console.error(error.message);process.exitCode=1;}
