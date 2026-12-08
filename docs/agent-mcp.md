# Use Verbo from an agent

The MCP server runs on the machine holding your media. An agent can turn a screenshot or screen recording into an editable `.verb` file, check the framing, render a silent MP4, and give the user a link to continue editing in Studio. Media inspection and preview return selected images and metadata to the connected agent. The project files and full-resolution exports are saved in the configured workspace.

To use Verbo in your own product repo, follow the [project installer](../INSTALL.md). The installer registers Verbo for Codex by default. Pass `--client claude` or `--client both` for Claude Code.

## Develop in the Verbo checkout

From the repository root, install the dependencies and start Studio.

```sh
npm ci
npm run dev
```

Open the same repository as a project in Codex or Claude Code. Both clients can use the checked-in configuration to launch Verbo over stdio with `npm --silent run mcp -- --workspace .`. Relative media paths and output paths start at the package root. Use an unused destination filename for each output.

- **Codex** loads the server from `.codex/config.toml` in a trusted project. After trusting the project and loading a new session, use `/mcp` in the CLI to check for `verbo`. [Codex MCP configuration](https://developers.openai.com/codex/mcp/)
- **Claude Code** loads the server from `.mcp.json`. Approve the project server on first launch. `claude mcp get verbo` shows its scope and connection status. [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp)

The catalog, media inspection and project-file tools run without the Studio web server. Media inspection uses desktop Chrome. Opening a project, previewing, and rendering need Studio. The server checks the local Studio on port 3000, then 4181. Set `OFFSET_STUDIO_ORIGIN` to choose a different loopback URL. Install desktop Chrome for media rendering, or set `CHROME_PATH` to its executable. Multi-device storyboard export also requires FFmpeg in the executable search path or `FFMPEG_PATH`. Set environment variables in the MCP client's server configuration or in the environment that starts that client.

## First edit

With the bundled sample image, an agent can run the following sequence immediately. For a real recording, put it inside the configured workspace and include its path as `mediaPath` when creating the project.

1. Call `verbo_catalog` to get installed device IDs, camera poses, stage palettes and quality options. For user media, call `verbo_inspect_media` with its workspace path as `source`. Read the returned metadata and timestamped image samples to identify where an interaction happens. For a closer look, pass the specific seconds in the optional `times` array.
2. Call `verbo_create_project` with the following arguments to start front-on and push into a detail.

```json
{
  "destination": "demo/intro.verb",
  "name": "Product intro",
  "device": "iphone17promax",
  "aspect": "16:9",
  "frames": [
    { "pose": "front", "duration": 1.2, "ease": "smooth" },
    { "pose": "detail", "duration": 0.8 }
  ],
  "renderOptions": { "resolution": 1080, "fps": 30, "quality": "high" }
}
```

3. Call `verbo_preview` with `{"source":"demo/intro.verb","time":1.5,"destination":"demo/detail.png"}`. The response includes an inline preview. The full PNG is saved in the workspace.
4. Call `verbo_open_project` with `{"source":"demo/intro.verb"}`. Return the URL to the user or open it in the local browser. A successful import creates an independent editable copy in the browser library. The one-use link expires after ten minutes and survives the calling agent session. Pass `openInBrowser: true` when the user wants the system browser to open immediately. The saved file can also be opened from **Home → Import project**.
5. Call `verbo_render` with `{"source":"demo/intro.verb","destination":"demo/intro.mp4"}`. It uses the saved export settings. An agent can override `resolution`, `fps`, or `quality` for this output.

To revise an existing project, call `verbo_inspect_project` with its `source`, then call `verbo_update_project` with that source, a new `destination`, and the fields to change. Supplying `frames` replaces the camera timeline. Omitted media, scene settings and timeline fields are carried forward. To take a human edit back to the agent, use **Export → Project** in Studio and save the downloaded file inside the workspace.

You can ask either agent in natural language.

> 用 Verbo 把工作区里的 screen.mp4 做成一个可编辑的 iPhone 17 Pro Max 演示。先展示全机，再推近界面上的确认按钮。给我看确认按钮那一帧，最后给我能继续编辑的工程链接。

## Multi-device cuts

Use `verbo_render_storyboard` when a sequence needs multiple source clips or device models. Pass an array of `shots`. Each shot has a device `model`, a workspace-local `clip`, source `start` and `end` in seconds, and its output `duration`. Camera `views` use normalized time `t` from 0 to 1. A single view at `t: 0` holds a static camera. The output is an MP4. Use IDs returned by `verbo_catalog` to select a different installed iPhone for any shot. Native editable projects use one device and screen source per project.

```json
{
  "destination": "demo/two-shots.mp4",
  "resolution": 1080,
  "fps": 30,
  "shots": [
    { "model": "iphone17promax", "clip": "screen.mp4", "start": 0, "end": 2, "duration": 2, "views": [{ "t": 0 }] },
    { "model": "iphone17promax", "clip": "screen.mp4", "start": 2, "end": 4, "duration": 2,
      "views": [{ "t": 0, "scale": 1 }, { "t": 1, "scale": 1.45, "offset": [0.5, 0.6] }] }
  ]
}
```

## Project registration

Use the [installer and client instructions](../INSTALL.md) from the product worktree. To remove a registration, remove the Verbo table from the project's Codex configuration or run `claude mcp remove verbo --scope project`. For a setup installed with this release, the runtime is in `.verbo/runtime`. Keep any recordings and saved projects when removing it.

### Use a hosted Verbo editor

If your team has deployed this version of Verbo on HTTPS, append `--editor-url https://YOUR-VERBO-HOST` to the install command. You can also rerun the installed script to change that setting. The agent will open your hosted editor. Click **Open local project in the editor** and allow local access if your browser prompts. The local MCP sends the selected project to that browser tab. The handoff serves one file on loopback and checks the exact configured editor origin. The repo, recording, and project do not need to be uploaded to a Verbo server for this flow. To return to the on-device editor, remove the generated `.verbo/editor.json` setting.

Both modes require the browser and the agent's local runtime to be on the same machine for a one-click handoff. From a remote dev container or a cloud agent, download the exported `.verb` and open it through **Import project** on your own device.
