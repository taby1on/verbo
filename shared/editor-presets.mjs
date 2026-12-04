// The composition stores (base scale, horizontal center, vertical center).
// Pixel offsets always use the native design canvas, independent of export size.
/** @type {{name:string,en:string,key:string,rotation:[number,number,number],composition:[number,number,number]}[]} */
export const POSES = [
  {name:"正面", en:"Front", key:"front", rotation:[3,3,0], composition:[.98,.5,.49]},
  {name:"悬浮", en:"Hover", key:"hero", rotation:[-11,-25,17], composition:[.99,.5,.48]},
  {name:"特写", en:"Close-up", key:"detail", rotation:[-22,-39,-19], composition:[1.55,.53,.58]},
  {name:"掠过", en:"Glide", key:"glide", rotation:[28,43,29], composition:[.96,.47,.5]},
  {name:"侧面", en:"Side", key:"edge", rotation:[9,-64,6], composition:[1.05,.49,.5]},
  {name:"落幅", en:"Settle", key:"rest", rotation:[-15,18,-9], composition:[.99,.5,.49]},
];
export const DEFAULT_SCENE = {palette:0, key:72, ambient:38, focus:.4, range:.85, blur:34};
export const PALETTES = [
  {name:"琥珀棚光", en:"AMBER STUDIO", color:"#d49b67"},
  {name:"冷灰棚光", en:"COOL GREY", color:"#9da3b2"},
  {name:"鼠尾草绿", en:"SAGE STUDIO", color:"#6c7f72"},
  {name:"暖白棚光", en:"IVORY STUDIO", color:"#dbd6c8"},
];
/** @type {Record<"linear"|"smooth"|"accelerate",[number,number,number,number]>} */
export const CURVES = {linear:[0,0,1,1], smooth:[88/246,0,122/246,1], accelerate:[.55,0,1,.45]};
/** @type {Record<"16:9"|"9:16"|"4:3"|"1:1",[number,number]>} */
export const CANVAS_SIZES = {"16:9":[1920,1080],"9:16":[1080,1920],"4:3":[1440,1080],"1:1":[1080,1080]};
export const RESOLUTIONS = /** @type {const} */ ([720,1080,1440,2160]);
export const FRAME_RATES = /** @type {const} */ ([24,30,60]);
export const QUALITIES = /** @type {const} */ (["standard","high","maximum"]);
export const DEFAULT_RENDER_OPTIONS = /** @type {const} */ ({resolution:1080,fps:30,quality:"high"});

/** @param {number} pose
 * @returns {{pose:number,rotation:[number,number,number],offset:[number,number],scale:number}} */
export function makePosePatch(pose) {
  return {pose,rotation:[...POSES[pose].rotation],offset:[0,0],scale:100};
}
export const DEFAULT_FRAMES = POSES.map((_,i)=>({
  ...makePosePatch(i),id:"K"+String(i+1).padStart(2,"0"),duration:i===POSES.length-1?0:1,ease:/** @type {const} */ ("smooth")
}));
