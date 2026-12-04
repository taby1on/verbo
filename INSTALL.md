# Install Verbo in your product repo

Open your product's Git repository in Codex or Claude Code. You can give the agent this page with the recording and ask it to install Verbo, edit the demo, and open the result. Verbo saves an editable `.verb` file in the repo. The web editor opens in your browser.

> 请按 https://github.com/taby1on/verbo/blob/mcp-v0.1.0/INSTALL.md 给当前 repo 安装 Verbo MCP。看一下我给你的录屏，找到最重要的一次操作。先交代全屏，再推近关键控件，停在操作结果上。保存可编辑工程并直接打开 Verbo 网页让我继续改。

## Install from the product repo

Requires Git, Node.js 22 or newer, and npm. Install desktop Google Chrome to inspect recordings and render previews. FFmpeg is needed for multi-device video export. The first install downloads Verbo and builds its editor. Running the command again reuses that installation.

On macOS or Linux, run this in the current product repo. Use `--client codex`, `--client claude`, or `--client both`.

```sh
verbo_tmp="$(mktemp -d)" &&
curl --fail --location --silent --show-error https://raw.githubusercontent.com/taby1on/verbo/mcp-v0.1.0/scripts/install.mjs --output "$verbo_tmp/install.mjs" &&
node "$verbo_tmp/install.mjs" --client both
```

On Windows in PowerShell:

```powershell
$verboInstaller = Join-Path ([System.IO.Path]::GetTempPath()) ("verbo-" + [guid]::NewGuid() + ".mjs")
Invoke-WebRequest -ErrorAction Stop -Uri "https://raw.githubusercontent.com/taby1on/verbo/mcp-v0.1.0/scripts/install.mjs" -OutFile $verboInstaller
node $verboInstaller --client both
```

The installer finds the root of the current Git worktree, even from a subfolder. It builds into the Git-ignored `.verbo/runtime/` and registers only the selected clients. Codex reads `.codex/config.toml`. Claude Code reads `.mcp.json`. It preserves existing servers. Teammates who pull the configuration run the installer once in their own checkout to provision their runtime.

## Load the server and open the edit

1. **Codex** — trust this project and start a new session. Check that `verbo` appears in the MCP list. **Claude Code** — approve the project server `verbo` when prompted. Check it in `/mcp` or run `claude mcp get verbo`.
2. Give the agent a recording in this repo. If an attachment lives elsewhere, copy that recording into `.verbo/media/` first. The MCP reads the copy by its workspace-relative path. Frame samples are returned to the connected agent for visual analysis.
3. The agent calls `verbo_inspect_media`, checks interaction timestamps, then uses `verbo_catalog` and `verbo_create_project` to save the edit. Use `verbo_preview` to check a key moment.
4. When the user asks to open the result, call `verbo_open_project` with `{"source":"demo/intro.verb","openInBrowser":true}` (use the actual saved path). Return the editing link and the file path as well. Use `verbo_render` if the user asks for an MP4.

The default editor starts automatically on this machine. The one-use link works for ten minutes, including after the agent session ends. Once the project opens, the browser saves an editable copy. To give later manual changes back to the agent, use **Export → Project** and save the new file inside the repo. **Home → Import project** also opens an existing `.verb` directly.

### Use a hosted Verbo editor

If your team has deployed this version of Verbo on HTTPS, append `--editor-url https://YOUR-VERBO-HOST` to the install command. You can also rerun the installed script to change that setting. The agent will open your hosted editor. Click **Open local project in the editor** and allow local access if your browser prompts. The local MCP sends the selected project to that browser tab. The handoff serves one file on loopback and checks the exact configured editor origin. The repo, recording, and project do not need to be uploaded to a Verbo server for this flow. To return to the on-device editor, remove the generated `.verbo/editor.json` setting.

Both modes require the browser and the agent's local runtime to be on the same machine for a one-click handoff. From a remote dev container or a cloud agent, download the exported `.verb` and open it through **Import project** on your own device.

[Editing tools and examples](docs/agent-mcp.md)
