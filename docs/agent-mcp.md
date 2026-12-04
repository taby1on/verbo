# Use Verbo from an agent

The MCP server runs on the machine holding your media. An agent can turn a screenshot or screen recording into an editable `.verb` file, check the framing, render a silent MP4, and give the user a link to continue editing in Studio. Media inspection and preview return selected images and metadata to the connected agent. The project files and full-resolution exports are saved in the configured workspace.

## Start in the Verbo checkout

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
  "device": "iphoneair",
  "aspect": "16:9",
  "frames": [
    { "pose": "front", "duration": 1.2, "ease": "smooth" },
    { "pose": "detail", "duration": 0.8 }
  ],
  "renderOptions": { "resolution": 1080, "fps": 30, "quality": "high" }
}
```

3. Call `verbo_preview` with `{"source":"demo/intro.verb","time":1.5,"destination":"demo/detail.png"}`. The response includes an inline preview. The full PNG is saved in the workspace.
4. Call `verbo_open_project` with `{"source":"demo/intro.verb"}`. Return the URL to the user or open it in the local browser. A successful import creates an independent editable copy in the browser library. The one-use link expires after ten minutes and needs its MCP server process to stay running. The saved file can also be opened from **Home → Import project**.
5. Call `verbo_render` with `{"source":"demo/intro.verb","destination":"demo/intro.mp4"}`. It uses the saved export settings. An agent can override `resolution`, `fps`, or `quality` for this output.

To revise an existing project, call `verbo_inspect_project` with its `source`, then call `verbo_update_project` with that source, a new `destination`, and the fields to change. Supplying `frames` replaces the camera timeline. Omitted media, scene settings and timeline fields are carried forward. To take a human edit back to the agent, use **Export → Project** in Studio and save the downloaded file inside the workspace.

You can ask either agent in natural language.

> 用 Verbo 把工作区里的 screen.mp4 做成一个可编辑的 iPhone Air 演示。先展示全机，再推近界面上的确认按钮。给我看确认按钮那一帧，最后给我能继续编辑的工程链接。

## Multi-device cuts

Use `verbo_render_storyboard` when a sequence needs multiple source clips or device models. Pass an array of `shots`. Each shot has a device `model`, a workspace-local `clip`, source `start` and `end` in seconds, and its output `duration`. Camera `views` use normalized time `t` from 0 to 1. A single view at `t: 0` holds a static camera. The output is an MP4. Native editable projects use one device and screen source per project.

```json
{
  "destination": "demo/two-shots.mp4",
  "resolution": 1080,
  "fps": 30,
  "shots": [
    { "model": "iphoneair", "clip": "screen.mp4", "start": 0, "end": 2, "duration": 2, "views": [{ "t": 0 }] },
    { "model": "iphone17pro", "clip": "screen.mp4", "start": 2, "end": 4, "duration": 2,
      "views": [{ "t": 0, "scale": 1 }, { "t": 1, "scale": 1.45, "offset": [0.5, 0.6] }] }
  ]
}
```

## Connect from another product repository

Start Studio from its installed checkout. Put the project-scoped MCP configuration in the product workspace where the agent and media live. Use absolute paths for the Node entry point and workspace so the client can launch from a subfolder.

For Codex, merge this table into the product's `.codex/config.toml`, substituting the two paths.

```toml
[mcp_servers.verbo]
command = "node"
args = ["/absolute/path/to/verbo/mcp/server.mjs", "--workspace", "/absolute/path/to/product"]
env_vars = ["OFFSET_STUDIO_ORIGIN", "CHROME_PATH", "FFMPEG_PATH"]
tool_timeout_sec = 1200
```

For Claude Code, run from the product root. Replace the Verbo checkout path.

```sh
claude mcp add --scope project --transport stdio verbo -- node "/absolute/path/to/verbo/mcp/server.mjs" --workspace "$PWD"
```

To remove registration, remove the Verbo table from the project's Codex configuration or run `claude mcp remove verbo --scope project`. The saved projects and exports remain accessible in the workspace.
