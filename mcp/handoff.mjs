import {createServer} from "node:http";
import {randomBytes} from "node:crypto";
import {open} from "node:fs/promises";
import {pipeline} from "node:stream/promises";

// A link grants access to one already-open project file, for one Studio import.
export async function projectLink(file, studio) {
  const handle = await open(file, "r");
  const token = randomBytes(32).toString("hex");
  const expires = Date.now() + 10 * 60 * 1000;
  let used = false, timer;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (req.headers.origin !== studio || req.url !== "/project" ||
        req.headers.host !== "127.0.0.1:" + server.address()?.port || Date.now() >= expires) {
      res.writeHead(403).end(); return;
    }
    res.setHeader("Access-Control-Allow-Origin", studio);
    if (req.method === "OPTIONS") {
      res.writeHead(204, {"Access-Control-Allow-Methods":"POST", "Access-Control-Allow-Headers":"Authorization"}).end();
      return;
    }
    if (req.method !== "POST" || used || req.headers.authorization !== "Bearer " + token) {
      res.writeHead(403).end(); return;
    }
    used = true;
    try {
      res.writeHead(200, {"Content-Type":"application/vnd.verbo.project","Content-Length":(await handle.stat()).size});
      await pipeline(handle.createReadStream({autoClose:false}), res);
    } catch { res.destroy(); }
    finally { server.close(); }
  });
  server.on("close", () => { clearTimeout(timer); void handle.close().catch(()=>{}); });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", resolve);
    });
  } catch (error) { await handle.close(); throw error; }
  timer = setTimeout(() => { server.close(); server.closeAllConnections(); }, expires - Date.now());
  timer.unref();
  server.unref();
  return {url:studio + "/#verbo-open=" + server.address().port + "." + token, expiresAt:new Date(expires).toISOString()};
}
