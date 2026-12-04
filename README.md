# Verbo · Offset Studio

A browser-based motion editor for turning a screen recording into a device demo. Import local media, choose a 3D device, animate its camera with editable keyframes and easing curves, and export a clip from the editor.

## Run locally

Use Node.js 22 and npm.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. For a production build, run `npm run build` and `npm start`. WebGL 2 is required for the stage. Video export also needs a browser with a supported WebCodecs video encoder.

## Connect an agent

In your own product repo, ask Codex or Claude Code to install Verbo and give it your screen recording. It can inspect the interaction, build a camera timeline, and open the editable result in your browser. [Install Verbo in a product repo](INSTALL.md)

> 按 https://github.com/taby1on/verbo/blob/mcp-v0.1.0/INSTALL.md 给这个 repo 安装 Verbo MCP。把我给你的录屏做成可编辑的 demo，然后打开网页编辑器。

[Agent tools and examples](docs/agent-mcp.md)

## Render a storyboard

With the local editor running, desktop Chrome and FFmpeg installed, render a silent H.264 MP4 with:

```sh
node scripts/render-storyboard.cjs storyboard.json output.mp4
```

To render a 1440p, 60 fps master from the same cut, add `--resolution 1440 --fps 60 --quality high`. The editor offers short-edge resolutions of 720, 1080, 1440 and 2160 pixels, frame rates of 24, 30 and 60, and the quality presets `standard`, `high` and `maximum`. These CLI options override the settings saved in the storyboard. Higher quality increases the target bitrate and supersamples the 3D scene within the GPU's framebuffer budget. The stage also filters video textures at oblique angles.

Each shot selects a device, local clip, source time range in seconds, output duration in seconds and camera keyframes. Paths to clips are relative to the JSON file. Camera keyframe time `t` runs from 0 to 1 within a shot. The example moves the camera toward the upper portion of a portrait recording.

```json
{
  "width": 1280, "height": 720, "fps": 30,
  "shots": [{
    "model": "iphoneair", "clip": "screen.mp4",
    "start": 2, "end": 5, "duration": 3,
    "views": [
      { "t": 0, "rotation": [0, 0, 0], "scale": 1, "offset": [0.5, 0.5] },
      { "t": 1, "rotation": [0, 0, 0], "scale": 1.6, "offset": [0.5, 0.72] }
    ]
  }]
}
```

`OFFSET_STUDIO_ORIGIN` defaults to `http://127.0.0.1:3000`. Set `CHROME_PATH` or `FFMPEG_PATH` to select a specific executable.

## Projects

Home shows the latest project and the local project library. Open a project or rename it in the list. In the editor, choose **Export → Project → Download project** to save a portable `.verb` file, then select **Import project** on any Verbo home screen to open an independent editable copy. The file embeds the screen media along with device selection, camera keyframes, scene and export settings. The installed model library supplies device geometry. The gear beside Workspace switches between English and Simplified Chinese.

## Device assets

Development and production builds generate eleven procedural device mockups from the geometry in `bridge/tablets.mjs`. The foldable mockup has two UV-mapped screen panels driven by a glTF rotation clip. The original prototype used a separate Matte/Apple model library. Distribution rights for those reference assets have not been established. The public mockups have simplified geometry and finishes.

To use your own licensed local copy of the prototype library, set `OFFSET_MODEL_LIBRARY` to its absolute directory before running `npm run dev` or `npm run build`. The directory must contain `catalog.json`, model and metadata files referenced by its entries, and the Duo texture directory when using the legacy USD model. The prepare script stages the selected assets into the ignored `public/phone-stage` directory. Choose the assets appropriate for your deployment before building.

## Implementation

- Next.js App Router, React, TypeScript, Tailwind CSS and Framer Motion provide the editor, project flows and timeline.
- Three.js powers the device stage. The bridge synchronizes media, camera framing, studio lights and pose changes with the timeline.
- Mediabunny packages browser-rendered frames as MP4. Project media is selected in the browser. Figma and repository links in the reference picker are project references.

## Third-party components

Three.js and its add-ons include their MIT license in `bridge/runtime/vendor/LICENSE`. The USD loader's bundled fflate license is in `bridge/runtime/duo-model/vendor/three/examples/jsm/libs/fflate.LICENSE`. GSAP is installed through npm and retains its upstream license. Device names identify the editor's presets. Apple, iPhone and iPad are trademarks of Apple Inc.
