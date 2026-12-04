import {createHash, randomUUID} from "node:crypto";
import {watchFile, unwatchFile} from "node:fs";
import fs from "node:fs/promises";
import {createServer} from "node:http";
import path from "node:path";
import {setTimeout as delay} from "node:timers/promises";

const root = await fs.realpath(process.cwd());
const portFile = path.join(path.dirname(root), "studio-port");
const hostname = "127.0.0.1";
const healthPath = "/.well-known/verbo-studio";
const buildFile = path.join(root, ".next/BUILD_ID");
const identity = createHash("sha256").update(root).digest("hex");

function listen(server, port) {
  return new Promise((resolve, reject) => {
    const failed = error => { server.off("listening", started); reject(error); };
    const started = () => { server.off("error", failed); resolve(); };
    server.once("error", failed).once("listening", started);
    server.listen(port, hostname);
  });
}

async function existingStudio(origin, build) {
  // The health route responds as soon as the listener binds, including while
  // Next is starting. Concurrent Codex and Claude sessions share the same host.
  const deadline = Date.now() + 35_000;
  do {
    let response;
    try {
      response = await fetch(origin + healthPath, {redirect:"error", signal:AbortSignal.timeout(1200)});
    } catch { return false; }
    if (response.headers.get("x-verbo-installation") !== identity) {
      await response.body?.cancel();
      return false;
    }
    const instanceBuild = await response.text();
    if (instanceBuild !== build) return "previous-build";
    if (response.status === 200) return "ready";
    if (response.status !== 202) return false;
    await delay(100);
  } while (Date.now() < deadline);
  throw Error("The local Studio took too long to start.");
}

function report(message) {
  if (process.connected) process.send(message, () => {
    if (process.connected) process.disconnect();
  });
}

async function start() {
  let build;
  try { build = (await fs.readFile(buildFile, "utf8")).trim(); }
  catch { throw Error("Verbo Studio needs a production build. Run the Verbo installer again."); }
  const recorded = Number(await fs.readFile(portFile, "utf8").catch(() => ""));
  const first = Number.isInteger(recorded) && recorded >= 1024 && recorded < 65536 ?
    recorded : 18000 + parseInt(identity.slice(0,8), 16) % 22000;

  let handle;
  const server = createServer((req, res) => {
    if (req.headers.host !== hostname + ":" + server.address().port) {
      res.writeHead(403).end();
    } else if (req.url === healthPath) {
      res.writeHead(handle ? 200 : 202, {"x-verbo-installation":identity, "cache-control":"no-store"}).end(build);
    } else if (!handle) {
      res.writeHead(503, {"retry-after":"1"}).end("Starting Verbo Studio");
    } else {
      void handle(req,res).catch(error => { console.error(error); res.destroy(); });
    }
  });

  const replacementDeadline = Date.now() + 6000;
  for (let attempt = 0; attempt < 30; attempt++) {
    const port = 1024 + (first - 1024 + attempt) % (65536 - 1024);
    const origin = "http://" + hostname + ":" + port;
    try {
      await listen(server, port);
    } catch (error) {
      if (error.code !== "EADDRINUSE") throw error;
      const state = await existingStudio(origin, build);
      if (state === "ready") { report({origin}); return; }
      if (state === "previous-build" && Date.now() < replacementDeadline) {
        await delay(200);
        attempt--; // Give the replaced build time to release this library's origin.
      }
      continue;
    }

    try {
      const {default: next} = await import("next");
      const app = next({dev:false, dir:root, hostname, port});
      await app.prepare();
      const temporary = portFile + "." + randomUUID();
      await fs.writeFile(temporary, String(port) + "\n", {flag:"wx", mode:0o600});
      await fs.rename(temporary, portFile);
      handle = app.getRequestHandler();
      // Reinstalling or removing this runtime retires its listener. A new build
      // can reclaim the port so the user's origin-scoped project library survives.
      watchFile(buildFile, {interval:800, persistent:false}, async () => {
        const current = await fs.readFile(buildFile, "utf8").catch(() => "");
        if (current.trim() === build) return;
        unwatchFile(buildFile);
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 3000).unref();
      });
      report({origin});
    } catch (error) {
      server.close();
      throw error;
    }
    return;
  }
  throw Error("No free port was found for this repository's Verbo Studio.");
}

start().catch(error => {
  console.error(error);
  report({error:error.message});
  process.exitCode = 1;
});
