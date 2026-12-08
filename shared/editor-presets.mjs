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
// Append the reference shots so stored numeric pose IDs keep their meaning.
export const REFERENCE_POSE_START = POSES.length;
POSES.push(
  {key:"shot-01", name:"上半部主视", en:"Upper front", rotation:[3,13,3], composition:[1.64,.50,.70]},
  {key:"shot-02", name:"正面全机", en:"Full portrait", rotation:[0,0,0], composition:[1.04,.50,.50]},
  {key:"shot-03", name:"斜俯下沿", en:"Low diagonal", rotation:[-30.4,50.6,35.5], composition:[2.88,.991,.176]},
  {key:"shot-04", name:"对角线近景", en:"Diagonal crop", rotation:[43.1,-31.8,26], composition:[2.04,.521,.504]},
  {key:"shot-05", name:"下半部正视", en:"Lower front", rotation:[-1,-20,.6], composition:[1.34,.523,.31]},
  {key:"shot-06", name:"上半部侧视", en:"Upper three-quarter", rotation:[1,56,1], composition:[2.13,.489,1]},
  {key:"shot-07", name:"顶端斜切", en:"Island detail", rotation:[-3,-35,-32], composition:[3.38,1.13,1.19]},
  {key:"shot-08", name:"下沿低机位", en:"Low angle", rotation:[60,-1,0], composition:[2.87,.516,.143]},
  {key:"shot-09", name:"下角特写", en:"Corner close-up", rotation:[-20,54,-7], composition:[4.73,.695,-.827]},
  {key:"shot-10", name:"下沿反斜切", en:"Reverse diagonal", rotation:[-46,-20,-45], composition:[2.14,.297,.455]},
  {key:"shot-11", name:"竖向侧切", en:"Side crop", rotation:[37.5,2,1.5], composition:[1.46,.509,.465]},
  {key:"shot-12", name:"倾斜下半部", en:"Lower tilt", rotation:[37,16,-9], composition:[1.73,.391,.147]},
  {key:"shot-13", name:"微侧全机", en:"Portrait tilt", rotation:[-3,15,-3], composition:[.96,.497,.492]},
  {key:"shot-14", name:"倾斜上半部", en:"Upper tilt", rotation:[31,-6,5], composition:[1.73,.597,.556]},
  {key:"shot-15", name:"横屏正面", en:"Full landscape", rotation:[0,0,-90], composition:[1.51,.502,.492]},
  {key:"shot-16", name:"横屏侧转", en:"Landscape tilt", rotation:[21,-8,-93], composition:[1.48,.483,.494]},
);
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
const starterPoses = POSES.slice(0,REFERENCE_POSE_START);
export const DEFAULT_FRAMES = starterPoses.map((_,i)=>({
  ...makePosePatch(i),id:"K"+String(i+1).padStart(2,"0"),duration:i===starterPoses.length-1?0:1,ease:/** @type {const} */ ("smooth")
}));

/** @param {{pose:number,rotation:[number,number,number],scale:number,offset:[number,number]}} frame
 * @param {[number,number]} size
 * @returns {{rotation:[number,number,number],scale:number,offset:[number,number]}} */
export function frameView(frame, size) {
  const [factor,x,y] = POSES[frame.pose].composition;
  return {rotation:frame.rotation, scale:factor*frame.scale/100,
    offset:[x+frame.offset[0]/size[0], y+frame.offset[1]/size[1]]};
}
