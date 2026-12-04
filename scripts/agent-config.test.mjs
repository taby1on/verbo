import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {parse} from "smol-toml";
import {configureAgents} from "./agent-config.mjs";

async function customer(t) {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), "verbo agent $ "));
  t.after(() => fs.rm(work, {recursive: true, force: true}));
  const workspace = await fs.realpath(work);
  await fs.mkdir(path.join(workspace, ".codex"));
  return {workspace, codex: path.join(workspace, ".codex/config.toml"), claude: path.join(workspace, ".mcp.json")};
}

test("merges config without rewriting other servers and repeat install is a no-op", async t => {
  const {workspace, codex, claude} = await customer(t);
  const toml = '# keep comments and spacing\r\n[mcp_servers."my other server"]\r\ncommand = "echo" # saved text';
  const json = '{"mcpServers":{"other" : {"command":"x", "env":{"VAR":"quoted } , \\" text"}}}, "other":999999999999999999}';
  await fs.writeFile(codex, toml, {mode: 0o600});
  await fs.writeFile(claude, json, {mode: 0o640});
  const result = await configureAgents({workspace});
  assert.equal(result.configured.length, 2);
  const installedToml = await fs.readFile(codex, "utf8"), installedJson = await fs.readFile(claude, "utf8");
  assert.ok(installedToml.startsWith(toml));
  assert.ok(installedJson.includes('"other" : {"command":"x", "env"'));
  assert.ok(installedJson.endsWith(', "other":999999999999999999}'));
  const codexEntry = parse(installedToml).mcp_servers.verbo;
  const claudeEntry = JSON.parse(installedJson).mcpServers.verbo;
  assert.equal(codexEntry.command, claudeEntry.command);
  assert.deepEqual(codexEntry.args, claudeEntry.args);
  assert.equal(codexEntry.tool_timeout_sec, 1200);
  assert.equal(claudeEntry.type, "stdio");
  assert.equal((await fs.stat(claude)).mode & 0o777, 0o640 & ~process.umask());
  const again = await configureAgents({workspace});
  assert.deepEqual(again, {configured: [], existing: result.configured});
  assert.equal(await fs.readFile(codex, "utf8"), installedToml);
  assert.equal(await fs.readFile(claude, "utf8"), installedJson);
});

test("client preflight preserves both files on malformed or conflicting input", async t => {
  const {workspace, codex, claude} = await customer(t);
  const cases = [
    ["# a codex comment", '{"mcpServers":{"verbo":{"type":"http","url":"https://existing.example"}}}'],
    ['mcp_servers."verbo".command = "custom"', '{}'],
    ['[bad table', '{}'],
    ['# codex', '[1,2]'],
    ['# codex', '{"mcpServers": {}, "mcpServers": {}}'],
    ['# codex', '{"mcpServers":'],
  ];
  for (const [toml, json] of cases) {
    await fs.writeFile(codex, toml);
    await fs.writeFile(claude, json);
    await assert.rejects(configureAgents({workspace}));
    assert.equal(await fs.readFile(codex, "utf8"), toml);
    assert.equal(await fs.readFile(claude, "utf8"), json);
  }
});

test("repo registration works in a nested directory and forwards MCP stdio", async t => {
  const {workspace, codex, claude} = await customer(t);
  execFileSync("git", ["init", "-q"], {cwd: workspace});
  const dir = path.join(workspace, ".verbo/runtime/mcp"), nested = path.join(workspace, "app/package");
  await fs.mkdir(dir, {recursive: true});
  await fs.mkdir(nested, {recursive: true});
  await fs.writeFile(path.join(dir, "server.mjs"), `
    import fs from "node:fs";
    console.log(JSON.stringify({cwd:process.cwd(),args:process.argv.slice(2),input:fs.readFileSync(0,"utf8")}));
  `);
  await configureAgents({workspace, client: "claude"});
  await assert.rejects(fs.stat(codex), {code: "ENOENT"});
  const entry = JSON.parse(await fs.readFile(claude, "utf8")).mcpServers.verbo;
  const output = execFileSync(entry.command, entry.args, {cwd: nested, input: "test-handshake", encoding: "utf8"});
  assert.deepEqual(JSON.parse(output), {cwd: workspace, args: ["--workspace","."], input: "test-handshake"});
  assert.deepEqual((await configureAgents({workspace, client:"codex"})).configured, [".codex/config.toml"]);
});

test("a linked config directory or file is not followed", async t => {
  const {workspace, claude} = await customer(t);
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), "verbo-other-"));
  t.after(() => fs.rm(outside, {recursive: true, force: true}));
  const target = path.join(outside, "settings.json");
  await fs.writeFile(target, "{}");
  await fs.symlink(target, claude);
  await assert.rejects(configureAgents({workspace}), /regular config file/);
  assert.equal(await fs.readFile(target, "utf8"), "{}");
  await fs.rmdir(path.join(workspace, ".codex"));
  await fs.symlink(outside, path.join(workspace, ".codex"), "dir");
  await assert.rejects(configureAgents({workspace, client:"codex"}), /local config directory/);
  await assert.rejects(fs.stat(path.join(outside, "config.toml")), {code:"ENOENT"});
});
