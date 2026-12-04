import fs from "node:fs/promises";
import path from "node:path";
import {chromium} from "playwright-core";

function renderUrl({format, time, resolution, fps, quality, studioOrigin}) {
  const origin = new URL(studioOrigin || process.env.OFFSET_STUDIO_ORIGIN || "http://127.0.0.1:3000");
  if (!["http:", "https:"].includes(origin.protocol) ||
      !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) || origin.username || origin.password)
    throw Error("OFFSET_STUDIO_ORIGIN must be a loopback HTTP(S) origin.");
  const url = new URL("/agent/render", origin);
  url.searchParams.set("format", format);
  if (time !== undefined) {
    if (format !== "png" || !Number.isFinite(time) || time < 0) throw Error("Use a nonnegative preview time for PNG.");
    url.searchParams.set("time", String(time));
  }
  for (const [key, value, choices] of [
    ["resolution", resolution, [720, 1080, 1440, 2160]],
    ["fps", fps, [24, 30, 60]],
    ["quality", quality, ["standard", "high", "maximum"]],
  ]) {
    if (value === undefined) continue;
    if (!choices.includes(value)) throw Error("Unsupported render " + key);
    url.searchParams.set(key, String(value));
  }
  return url;
}

export async function renderProject({source, destination, time, resolution, fps, quality, signal, origin}) {
  const format = path.extname(destination).slice(1).toLowerCase();
  if (!["png", "mp4"].includes(format)) throw Error("Choose a .png preview or .mp4 video destination.");
  const url = renderUrl({format, time, resolution, fps, quality, studioOrigin:origin});
  signal?.throwIfAborted();
  if (!(await fs.stat(source)).isFile()) throw Error("Select a .verb project file.");
  const exists = await fs.lstat(destination).then(() => true, e => {
    if (e.code !== "ENOENT") throw e;
    return false;
  });
  if (exists) throw Error("The destination already exists. Choose a new filename.");
  const args = ["--ignore-gpu-blocklist", "--enable-webgl", "--autoplay-policy=no-user-gesture-required"];
  if (process.platform === "darwin") args.push("--use-angle=metal");
  const chrome = process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {channel:"chrome"};
  let browser, folder;
  const cancel = () => { void browser?.close().catch(() => {}); };
  try {
    try { browser = await chromium.launch({...chrome, headless: true, args}); }
    catch (cause) { throw Error("Unable to launch desktop Chrome. Install Chrome or set CHROME_PATH. " + cause.message); }
    signal?.addEventListener("abort", cancel, {once:true});
    signal?.throwIfAborted();
    const context = await browser.newContext({acceptDownloads: true, viewport:{width: 800,height: 600}, serviceWorkers: "block"});
    // Chrome treats a fulfilled document as a synthetic response. Permit its own
    // loopback assets; the route restrictions below still apply to every request.
    await context.grantPermissions(["local-network-access"], {origin:url.origin});
    // Screen media is a browser File. Only the configured local studio may receive requests.
    await context.route("**/*", async route => {
      const request = new URL(route.request().url());
      if (request.protocol === "data:" || (request.protocol === "blob:" && request.origin === url.origin))
        return route.continue();
      if (request.origin !== url.origin) return route.abort();
      // Playwright only calls a route handler for the first URL in a redirect.
      // Serve local assets directly and never follow a redirected network request.
      try {
        const local = await route.fetch({maxRedirects: 0});
        try {
          if (local.status() >= 300 && local.status() < 400) await route.abort();
          else await route.fulfill({response:local});
        } finally { await local.dispose(); }
      } catch { await route.abort().catch(() => {}); }
    });
    // A development build waits for its local HMR connection during hydration.
    await context.routeWebSocket("**/*", socket => {
      const ws = new URL(socket.url());
      ws.protocol = ws.protocol === "wss:" ? "https:" : "http:";
      if (ws.origin === url.origin && ws.pathname.startsWith("/_next/")) socket.connectToServer();
      else socket.close();
    });
    const page = await context.newPage();
    let response;
    try { response = await page.goto(url.href, {waitUntil:"domcontentloaded",timeout:30000}); }
    catch (cause) { throw Error("Start Verbo at " + url.origin + " or set OFFSET_STUDIO_ORIGIN. " + cause.message); }
    if (!response?.ok() || new URL(page.url()).origin !== url.origin)
      throw Error("The Verbo render page is unavailable at " + url.origin + ". Start a current Verbo build.");
    const worker = page.locator('main[data-verbo-render="1"]');
    try { await worker.locator("input:enabled").waitFor({timeout:30000}); }
    catch { throw Error("The Verbo render worker did not initialize at " + url.origin + ". Rebuild or restart the studio."); }
    // Wait for either a structured worker error or the real editor download. Always
    // handle the pending download's rejection when closing a failed/cancelled tab.
    const download = page.waitForEvent("download", {timeout:20*60*1000});
    download.catch(() => {});
    await worker.locator("input").setInputFiles(source);
    await page.waitForFunction(() => ["rendering","failed","done"].includes(document.querySelector("main[data-verbo-render]")?.dataset.state),
      undefined, {timeout:120000});
    await page.waitForFunction(() => ["failed","done"].includes(document.querySelector("main[data-verbo-render]")?.dataset.state),
      undefined, {timeout:20*60*1000});
    const result = await worker.locator("output").textContent();
    if (await worker.getAttribute("data-state") === "failed") throw Error(result || "The Verbo render failed.");
    const meta = JSON.parse(result);
    await fs.mkdir(path.dirname(destination), {recursive:true});
    folder = await fs.mkdtemp(path.join(path.dirname(destination), ".verbo-render-"));
    const temporary = path.join(folder, "output." + format);
    await (await download).saveAs(temporary);
    signal?.throwIfAborted();
    // Publish only a complete file and preserve a concurrently created destination.
    await fs.link(temporary, destination);
    return {path: destination, ...meta};
  } catch (error) {
    signal?.throwIfAborted();
    throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
    try { await browser?.close(); }
    finally { if (folder) await fs.rm(folder, {recursive:true,force:true}); }
  }
}
