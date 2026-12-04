// Run against a local Offset Studio server with desktop Chrome and FFmpeg installed.
// node scripts/render-storyboard.cjs path/to/storyboard.json path/to/demo.mp4
const fs = require("node:fs/promises");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright-core");
const { parseArgs } = require("node:util");
const profiles = require("../bridge/render-profiles.json");

// Playwright serializes this function into the stage's browser context.
async function renderClip({ shot, width, height, fps, frames, bitrate, supersample }) {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } = await import("/__render_mux.mjs");
  const stage = window.offsetStage;
  if (!await canEncodeVideo("avc", {width, height, bitrate, frameRate:fps})) {
    throw Error("H.264 encoding is unavailable for this resolution and frame rate.");
  }
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const track = new CanvasSource(canvas, { codec: "avc", bitrate, keyFrameInterval: 1 });
  output.addVideoTrack(track, { frameRate: fps });
  await output.start();
  stage.beginCapture(width, height, supersample);

  function drawLabel(label, frame) {
    const ratio = width / 1920;
    const right = label.align === "right";
    const x = right ? 1820 : 100;
    const y = (label.y ?? 0.36) * height / ratio;
    ctx.save();
    ctx.scale(ratio, ratio);
    ctx.globalAlpha = Math.min(1, (frame + 0.5) / Math.min(7 * fps / 30, frames * 0.15), (frames - frame) / Math.min(5 * fps / 30, frames * 0.1));
    ctx.textAlign = right ? "right" : "left";
    ctx.textBaseline = "top";
    ctx.shadowColor = "rgba(0,0,0,.34)";
    ctx.shadowBlur = 12;
    const lines = [
      [label.kicker, 0, "500 18px", "#dbd4c8"],
      [label.title, 44, "600 48px", "#fffaf0"],
      ...(label.body || "").split("\n").map((line, i) => [line, 118 + 34 * i, "400 23px", "#e5e0d4"]),
    ];
    for (const [line, dy, font, color] of lines) {
      if (!line) continue;
      ctx.font = font + ' "Helvetica Neue","PingFang SC",sans-serif';
      ctx.fillStyle = color;
      ctx.fillText(line, x, y + dy);
    }
    ctx.restore();
  }

  const asView = key => ({ rotation: key.rotation ?? [0, 0, 0], scale: key.scale ?? 1, offset: key.offset ?? [0.5, 0.5] });
  let keyIndex = 0;
  for (let frame = 0; frame < frames; frame++) {
    const t = frame / Math.max(1, frames - 1);
    while (keyIndex < shot.views.length - 2 && t > shot.views[keyIndex + 1].t) keyIndex++;
    const a = shot.views[keyIndex];
    const b = shot.views[keyIndex + 1] ?? a;
    const progress = Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t || 1)));
    stage.apply({
      shotId: "front",
      transition: { from: "front", to: "front", fromView: asView(a), toView: asView(b), progress, bezier: b.curve ?? [0.42, 0, 0.58, 1] },
      fold: shot.fold ?? 1, background: shot.background ?? "copper", color: shot.color,
      sceneSettings: { key: 0.72, ambient: 0.38, focus: 0.4, range: 0.85, blur: 0.34 },
      interaction: "none", playing: false,
    });
    await stage.seekMedia(shot.start + (shot.end - shot.start) * frame / frames);
    ctx.drawImage(stage.capture(), 0, 0, width, height);
    if (shot.label) drawLabel(shot.label, frame);
    await track.add(frame / fps, 1 / fps);
  }
  stage.endCapture();
  await output.finalize();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([output.target.buffer], { type: "video/mp4" }));
  link.download = "clip.mp4";
  link.click();
  return link.href;
}

async function main() {
  const { values, positionals: [input, destination] } = parseArgs({
    allowPositionals: true,
    options: { resolution: { type: "string" }, fps: { type: "string" }, quality: { type: "string" } },
  });
  if (!input || !destination) throw Error("Usage: node scripts/render-storyboard.cjs storyboard.json output.mp4 [--resolution 1440 --fps 60 --quality high]");
  const spec = JSON.parse(await fs.readFile(input, "utf8"));
  const { shots } = spec;
  const baseWidth = spec.width ?? 1920, baseHeight = spec.height ?? 1080;
  const resolution = Number(values.resolution ?? spec.resolution ?? Math.min(baseWidth, baseHeight));
  const factor = resolution / Math.min(baseWidth, baseHeight);
  const width = Math.round(baseWidth * factor / 2) * 2, height = Math.round(baseHeight * factor / 2) * 2;
  const fps = Number(values.fps ?? spec.fps ?? 30);
  const quality = values.quality ?? spec.quality ?? "high";
  if (!Object.hasOwn(profiles, quality)) throw Error("Quality must be standard, high or maximum.");
  const { bitsPerPixel, supersample } = profiles[quality];
  const bitrate = Math.round(width * height * fps * bitsPerPixel);
  if (![width, height, fps].every(n => Number.isInteger(n) && n > 0) || !Array.isArray(shots) || !shots.length) {
    throw Error("Expected a nonempty shots array and positive integer width, height and fps");
  }
  const server = new URL(process.env.OFFSET_STUDIO_ORIGIN || "http://127.0.0.1:3000");
  if (!["http:", "https:"].includes(server.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(server.hostname)) {
    throw Error("Start Offset Studio locally and set OFFSET_STUDIO_ORIGIN to its loopback URL");
  }
  const folder = path.dirname(path.resolve(input));
  const ffmpeg = process.env.FFMPEG_PATH || "ffmpeg";
  execFileSync(ffmpeg, ["-version"], { stdio: "ignore" });
  const target = path.resolve(destination);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const job = await fs.mkdtemp(path.join(path.dirname(target), ".offset-render-"));
  let browser;
  try {
    const chrome = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" };
    const args = ["--enable-webgl", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required"];
    if (process.platform === "darwin") args.push("--use-angle=metal");
    browser = await chromium.launch({ ...chrome, headless: true, args });
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, acceptDownloads: true });
    const mux = path.join(path.dirname(require.resolve("mediabunny")), "mediabunny.min.mjs");
    await page.route("**/__render_mux.mjs", route => route.fulfill({ path: mux, contentType: "text/javascript" }));
    const files = [];
    let model, loadedFile;
    for (const [index, shot] of shots.entries()) {
      const media = shot.clip || shot.file || spec.source;
      const range = shot.sourceRangeSeconds;
      const start = shot.start ?? (shot.clip ? 0 : range?.[0] ?? 0);
      const end = shot.end ?? (shot.clip && range ? range[1] - range[0] : range?.[1]);
      const frames = Math.round(shot.duration * fps);
      if (!media || !shot.model || !shot.views?.length || !Number.isSafeInteger(frames) || frames < 1 ||
          !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
        throw Error("Invalid media, time range, duration or camera views for shot " + (index + 1));
      }
      if (model !== shot.model) {
        const stageUrl = new URL("/phone-stage/stage.html", server);
        stageUrl.searchParams.set("model", shot.model);
        await page.goto(stageUrl.href, { waitUntil: "domcontentloaded" });
        await page.waitForFunction(() => window.offsetStage || window.offsetStageError, null, { timeout: 120000 });
        const error = await page.evaluate(() => window.offsetStageError);
        if (error) throw Error(error);
        await page.evaluate(() => {
          const input = Object.assign(document.createElement("input"), { id: "render-media", type: "file", hidden: true });
          document.body.append(input);
        });
        model = shot.model;
        loadedFile = null;
      }
      const absolute = path.resolve(folder, media);
      if (absolute !== loadedFile) {
        await page.locator("#render-media").setInputFiles(absolute);
        await page.evaluate(() => window.offsetStage.setMedia(document.querySelector("#render-media").files[0]));
        loadedFile = absolute;
      }
      console.log("Rendering", index + 1, "/", shots.length, shot.model);
      const [download, blobUrl] = await Promise.all([
        page.waitForEvent("download", { timeout: 20 * 60 * 1000 }),
        page.evaluate(renderClip, { shot: { ...shot, start, end }, width, height, fps, frames, bitrate, supersample }),
      ]);
      const name = String(index + 1) + ".mp4";
      await download.saveAs(path.join(job, name));
      await download.delete();
      await page.evaluate(url => URL.revokeObjectURL(url), blobUrl);
      files.push("file '" + name + "'");
    }
    await fs.writeFile(path.join(job, "clips.txt"), files.join("\n") + "\n");
    execFileSync(ffmpeg, ["-nostdin", "-v", "error", "-f", "concat", "-safe", "1", "-i", "clips.txt",
      "-map", "0:v:0", "-c", "copy", "-movflags", "+faststart", "film.mp4"], { cwd: job, stdio: "inherit" });
    await fs.rename(path.join(job, "film.mp4"), target);
    console.log(target);
  } finally {
    if (browser) await browser.close();
    await fs.rm(job, { force: true, recursive: true });
  }
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
