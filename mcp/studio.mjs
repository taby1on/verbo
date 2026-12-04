import {fork} from "node:child_process";
import {constants} from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";

const runtime = fileURLToPath(new URL("../", import.meta.url));
export const installedRuntime = path.basename(runtime) === "runtime" && path.basename(path.dirname(runtime)) === ".verbo";

export async function startInstalledStudio() {
  const logfile = path.join(runtime, ".next", "verbo-studio.log");
  const log = await fs.open(logfile, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT |
    (constants.O_NOFOLLOW || 0), 0o600).catch(() => {
    throw Error("Cannot open the Studio log. Run the Verbo installer again to finish the build.");
  });
  try {
    const child = fork(fileURLToPath(new URL("./studio-host.mjs", import.meta.url)), {
      cwd:runtime, detached:true, windowsHide:true, execArgv:[],
      stdio:["ignore",log.fd,log.fd,"ipc"], env:{...process.env, NODE_ENV:"production"},
    });
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill();
        reject(Error("Studio startup timed out. See " + logfile));
      }, 60_000);
      child.once("error", error => { clearTimeout(timer); reject(error); });
      child.once("exit", () => { clearTimeout(timer); reject(Error("Studio exited. See " + logfile)); });
      child.once("message", message => {
        clearTimeout(timer);
        child.unref();
        if (message.error) reject(Error(message.error + " See " + logfile));
        else resolve(message.origin);
      });
    });
  } finally { await log.close(); }
}
