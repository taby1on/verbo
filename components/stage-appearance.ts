import {PALETTES} from "./Panels";
import type {Project} from "./project";

// Stage values use normalized light intensities, the inspector uses percentages.
export function stageAppearance(project: Project) {
  const {scene} = project;
  return {
    color: project.color || undefined,
    background: scene.palette === 0 ? "copper" : PALETTES[scene.palette].color,
    sceneSettings: {
      key: scene.key / 100, ambient: scene.ambient / 100,
      focus: scene.focus, range: scene.range, blur: scene.blur / 100,
    },
  };
}
