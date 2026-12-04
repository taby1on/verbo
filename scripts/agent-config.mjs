import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import jsonc from "jsonc-parser";
import { parse as parseToml } from "smol-toml";

// Git runs a shell alias from the worktree root, including when the client
// starts in a nested directory. The alias contains only this fixed command.
const command = "git";
const args = ["-c", "alias.verbo-mcp=!node .verbo/runtime/mcp/server.mjs --workspace .", "verbo-mcp"];
const envVars = ["OFFSET_STUDIO_ORIGIN", "CHROME_PATH", "FFMPEG_PATH"];
const codexFile = ".codex/config.toml";
const claudeFile = ".mcp.json";

function existingVerbo(entry, filename) {
  if (entry === undefined) return false;
  if (entry?.command === command && JSON.stringify(entry.args) === JSON.stringify(args)) return true;
  throw Error(`A different verbo server is already configured in ${filename}. Resolve that entry before installing.`);
}

function codexConfig(before) {
  const previous = before ?? "";
  let config;
  try { config = parseToml(previous); }
  catch { throw Error(`Invalid TOML in ${codexFile}. Fix the file before installing.`); }
  if (existingVerbo(config.mcp_servers?.verbo, codexFile)) return before;
  const newline = previous.includes("\r\n") ? "\r\n" : "\n";
  const stanza = [
    "[mcp_servers.verbo]", `command = "${command}"`, `args = ${JSON.stringify(args)}`,
    `env_vars = ${JSON.stringify(envVars)}`, "tool_timeout_sec = 1200", "",
  ].join(newline);
  const after = previous + (previous && !previous.endsWith("\n") ? newline : "") + (previous ? newline : "") + stanza;
  try { parseToml(after); }
  catch { throw Error(`Unable to add [mcp_servers.verbo] to ${codexFile}. Check the existing mcp_servers table.`); }
  return after;
}

function claudeConfig(before) {
  const entry = {type: "stdio", command, args};
  if (before === null) return JSON.stringify({mcpServers: {verbo: entry}}, null, 2) + "\n";
  const errors = [];
  const tree = jsonc.parseTree(before, errors, {disallowComments: true});
  if (errors.length || tree?.type !== "object") throw Error(`Invalid JSON object in ${claudeFile}. Fix the file before installing.`);
  const servers = jsonc.findNodeAtLocation(tree, ["mcpServers"]);
  if (servers && servers.type !== "object") throw Error(`Expected an mcpServers object in ${claudeFile}.`);
  for (const [table, name] of [[tree, "mcpServers"], [servers, "verbo"]]) {
    if (table?.children?.filter(p => p.children[0].value === name).length > 1)
      throw Error(`Duplicate ${name} entries in ${claudeFile}. Resolve the duplicate before installing.`);
  }
  const verbo = servers && jsonc.findNodeAtLocation(servers, ["verbo"]);
  if (verbo && existingVerbo(jsonc.getNodeValue(verbo), claudeFile)) return before;
  const target = servers ?? tree;
  const last = target.children.at(-1);
  const at = last ? last.offset + last.length : target.offset + 1;
  const key = servers ? "verbo" : "mcpServers";
  const value = servers ? entry : {verbo: entry};
  const multiline = before.slice(target.offset, target.offset + target.length).includes("\n");
  let addition = JSON.stringify(key) + ":" + JSON.stringify(value);
  if (multiline) {
    const newline = before.includes("\r\n") ? "\r\n" : "\n";
    const indent = before.match(/\n([\t ]+)"/)?.[1] ?? "  ";
    const keyOffset = last?.offset ?? target.offset;
    const lineStart = before.lastIndexOf("\n", keyOffset - 1) + 1;
    const keyIndent = before.slice(lineStart, keyOffset).match(/^[ \t]*/)[0] + (last ? "" : indent);
    const formatted = JSON.stringify(value, null, indent).split("\n").join(newline + keyIndent);
    addition = newline + keyIndent + JSON.stringify(key) + ": " + formatted;
  }
  return before.slice(0, at) + (last ? "," : "") + addition + before.slice(at);
}

async function status(file) {
  try { return await fs.lstat(file); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
}

async function readConfig(file) {
  const info = await status(file);
  if (!info) return {text: null, mode: 0o600};
  if (!info.isFile()) throw Error(`Expected a regular config file at ${file}.`);
  return {text: await fs.readFile(file, "utf8"), mode: info.mode & 0o777};
}

async function checkDirectory(dir) {
  const info = await status(dir);
  if (info && !info.isDirectory()) throw Error(`Expected a local config directory at ${dir}.`);
}

// Prepare every selected client before publishing. Keep existing secrets in
// files with the same mode and replace each complete document atomically.
export async function configureAgents({workspace, client = "both"}) {
  if (!["both", "codex", "claude"].includes(client)) throw Error("Choose codex, claude or both.");
  const root = await fs.realpath(workspace);
  const changes = [], existing = [], published = [];
  const entries = [];
  if (client !== "claude") entries.push([codexFile, codexConfig]);
  if (client !== "codex") entries.push([claudeFile, claudeConfig]);

  for (const [relative, transform] of entries) {
    const file = path.join(root, relative), dir = path.dirname(file);
    await checkDirectory(dir);
    const {text: before, mode} = await readConfig(file);
    const after = transform(before);
    if (before === after) existing.push(relative);
    else changes.push({relative, file, dir, before, after, mode});
  }

  try {
    for (const item of changes) {
      await fs.mkdir(item.dir, {recursive: true});
      await checkDirectory(item.dir);
      item.temporary = path.join(item.dir, ".verbo-config-" + randomUUID());
      await fs.writeFile(item.temporary, item.after, {flag: "wx", mode: item.mode});
      await fs.chmod(item.temporary, item.mode);
    }
    for (const item of changes) {
      await checkDirectory(item.dir);
      if ((await readConfig(item.file)).text !== item.before) throw Error(`Concurrent change to ${item.relative}. Run the installer again.`);
      if (item.before === null) await fs.link(item.temporary, item.file);
      else await fs.rename(item.temporary, item.file);
      published.push(item);
    }
  } catch (error) {
    for (const item of published.reverse()) {
      await checkDirectory(item.dir);
      if ((await readConfig(item.file)).text !== item.after) continue;
      if (item.before === null) await fs.unlink(item.file);
      else {
        await fs.writeFile(item.temporary, item.before, {flag: "wx", mode: item.mode});
        await fs.chmod(item.temporary, item.mode);
        await fs.rename(item.temporary, item.file);
      }
    }
    throw error;
  } finally {
    await Promise.all(changes.filter(item => item.temporary).map(async item => {
      await checkDirectory(item.dir);
      await fs.rm(item.temporary, {force: true});
    }));
  }
  return {configured: changes.map(item => item.relative), existing};
}
