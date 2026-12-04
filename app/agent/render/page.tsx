"use client";

import {useEffect, useRef, useState} from "react";
import PhoneStage, {type PhoneStageHandle} from "../../../bridge/PhoneStage";
import {exportProject} from "../../../components/export";
import {timelineDuration} from "../../../components/Panels";
import type {Project} from "../../../components/project";
import {normalizeRenderOptions, renderDimensions, type RenderOptions} from "../../../components/render-options";
import {stageAppearance} from "../../../components/stage-appearance";
import {readVerb} from "../../../components/verb";

type Job = {project: Project; settings: RenderOptions; format: "mp4" | "png"; time: number; duration: number};

// A file selected in this isolated tab uses the same decoder and scene as the editor.
// The worker does not open the user's project library or write to its IndexedDB.
export default function RenderWorker() {
  const stage = useRef<PhoneStageHandle>(null);
  const started = useRef(false);
  const [job, setJob] = useState<Job>();
  const [state, setState] = useState("loading");
  const [result, setResult] = useState("");
  useEffect(() => { setState("ready"); }, []);

  function fail(error: unknown) {
    setResult(error instanceof Error ? error.message : String(error));
    setState("failed");
  }
  async function load(file: File) {
    try {
      setState("reading");
      const project = await readVerb(file);
      const args = new URLSearchParams(location.search);
      const settings = normalizeRenderOptions({
        resolution: Number(args.get("resolution") ?? project.renderOptions.resolution),
        fps: Number(args.get("fps") ?? project.renderOptions.fps),
        quality: args.get("quality") ?? project.renderOptions.quality,
      });
      const format = args.get("format") === "mp4" ? "mp4" : "png";
      const time = Number(args.get("time") ?? 0);
      const duration = timelineDuration(project.frames);
      if (!Number.isFinite(time) || time < 0 || time > duration)
        throw Error("Requested time must be between 0 and " + duration + " seconds.");
      setJob({project, settings, format, time, duration});
    } catch (error) { fail(error); }
  }
  async function render() {
    if (started.current || !job || !stage.current?.ready()) return;
    started.current = true;
    try {
      const {project, settings, format, time, duration} = job;
      const [width, height] = renderDimensions(project.aspect, settings.resolution);
      setState("rendering");
      await exportProject(project, stage.current, time, format, "render." + format, settings);
      const frames = format === "png" ? 1 : Math.max(1, Math.ceil(duration * settings.fps));
      setResult(JSON.stringify({format, width, height, frames, projectDuration: duration,
        ...(format === "png" ? {time} : {fps: settings.fps, duration: frames / settings.fps})}));
      setState("done");
    } catch (error) { fail(error); }
  }

  return <main data-verbo-render="1" data-state={state}>
    <input aria-label="Verbo project" type="file" accept=".verb" disabled={state !== "ready"}
      onChange={event => { const file = event.target.files?.[0]; if (file) void load(file); }}/>
    <output>{result}</output>
    {job && <div style={{width: 640, aspectRatio: job.project.aspect.replace(":", "/")}}>
      <PhoneStage ref={stage} modelId={job.project.device} media={job.project.media} {...stageAppearance(job.project)}
        interaction="none" playing={false} onReady={render} onError={fail}/>
    </div>}
  </main>;
}
