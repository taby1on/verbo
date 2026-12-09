import {useId} from "react";
import {CANVAS_SIZES, frameView, makePosePatch} from "../shared/editor-presets.mjs";
import {nominalDeviceHeight} from "../bridge/runtime/camera-layout.mjs";
import type {PresentedPose} from "../bridge/PhoneStage";
import type {Aspect, PanelFrame} from "./Panels";

type DiagramFrame = Pick<PanelFrame,"pose"|"rotation"|"scale"|"offset"> & {fold?:number};
type Props = {presented?:PresentedPose|null; pose?:number; frame?:DiagramFrame; aspect?:Aspect; modelId?:string; className?:string};
type Point = [number,number,number];
type ProjectPoint = (x:number, y:number, z:number) => Point;

const rad = Math.PI / 180;
// Same ZYX orientation, focal distance and vertical film gate as the iPhone stage.
// Coordinates on the face here are fractions of the phone height, with y pointing up.
function projector(rotation:number[], scale:number, offset:number[], width:number, height:number, phoneHeight:number): ProjectPoint {
  const [rx,ry,rz] = [-rotation[0]*rad,rotation[1]*rad,-rotation[2]*rad];
  const sx=Math.sin(rx),cx=Math.cos(rx),sy=Math.sin(ry),cy=Math.cos(ry),sz=Math.sin(rz),cz=Math.cos(rz);
  return (x,y,z) => {
    const y1=y*cx-z*sx, z1=y*sx+z*cx;
    const x2=x*cy+z1*sy, z2=-x*sy+z1*cy;
    const pixels=height*scale*(phoneHeight/792)/(1-z2*phoneHeight/1800);
    return [width*offset[0]+(x2*cz-y1*sz)*pixels,height*offset[1]-(x2*sz+y1*cz)*pixels,z2];
  };
}

function roundedPath(project:ProjectPoint, x:number, y:number, w:number, h:number, radius:number, z:number) {
  // Sample in device space first, so all four corners and both screen details
  // have the same perspective as the front glass even at very oblique angles.
  const corners=[[x+w/2-radius,y+h/2-radius],[x-w/2+radius,y+h/2-radius],
                 [x-w/2+radius,y-h/2+radius],[x+w/2-radius,y-h/2+radius]];
  const points:string[]=[];
  for(const [i,[cx,cy]] of corners.entries()) {
    for(let j=0;j<=7;j++){
      const angle=(i+j/7)*Math.PI/2;
      const [px,py]=project(cx+radius*Math.cos(angle),cy+radius*Math.sin(angle),z);
      points.push(px.toFixed(2)+","+py.toFixed(2));
    }
  }
  return "M"+points.join("L")+"Z";
}

function Face({project, center, width, screen, details=true}:{project:ProjectPoint;center:number;width:number;screen:string;details?:boolean}){
  const z=.012, back=-.012, radius=.066;
  const left=project(center-.1,0,z),right=project(center+.1,0,z),top=project(center,.1,z);
  const front=(right[0]-left[0])*(top[1]-left[1])-(right[1]-left[1])*(top[0]-left[0])<0;
  return <g>
    <path d={roundedPath(project,center,0,width,1,radius,front?back:z)} fill="#646466" stroke="#939395" strokeWidth=".9"/>
    <path d={roundedPath(project,center,0,width,1,radius,front?z:back)} fill={front?screen:"#777779"} stroke="#c1c1c2" strokeWidth="1.9" strokeLinejoin="round"/>
    {front && details && <>
      <path d={roundedPath(project,center,.459,width*.265,.031,.0155,z+.001)} fill="#090909"/>
      <path d={roundedPath(project,center,-.474,width*.306,.010,.005,z+.001)} fill="#fafafa"/>
    </>}
    {!front && <path d={roundedPath(project,center+width*.20,.374,width*.44,.185,.039,back-.001)} fill="#535354" stroke="#929294" strokeWidth=".8"/>}
  </g>;
}

export function ShotIllustration({pose=1,frame,aspect,modelId,className,presented}:Props){
  const id=useId(), key=frame??makePosePatch(pose);
  const [w,h]=aspect?CANVAS_SIZES[aspect]:[200,148];
  const view=presented?.view??frameView(key,[w,h]), width=148*w/h, height=148;
  const duo=modelId==="iphoneduo";
  const project=projector(view.rotation,view.scale,view.offset,width,height,nominalDeviceHeight(modelId));
  const screen="url(#"+id+")";
  const fold=Math.max(0,Math.min(1,presented?.fold??frame?.fold??1));
  // Each Duo leaf turns around the center spine. Render the distant leaf first.
  const leaves=duo?[-1,1].map(side=>{
    const angle=side*(1-fold)*Math.PI/2;
    const projectLeaf:ProjectPoint=(x,y,z)=>project(x*Math.cos(angle)-z*Math.sin(angle),y,x*Math.sin(angle)+z*Math.cos(angle));
    const center=side*.222;
    return {side,center,project:projectLeaf,depth:projectLeaf(center,0,0)[2]};
  }).sort((a,b)=>a.depth-b.depth):[];
  return <svg className={className} aria-hidden="true" focusable="false" viewBox={`0 0 ${width} ${height}`}
    style={{width:"100%",height:"100%",display:"block",background:"linear-gradient(135deg,#292929,#141414)"}}>
    <defs><clipPath id={id+"-crop"}><rect width={width} height={height}/></clipPath><linearGradient id={id} x1="0" y1="0" x2=".94" y2="1">
      <stop stopColor="#929292"/><stop offset=".58" stopColor="#757575"/><stop offset="1" stopColor="#5c5c5d"/>
    </linearGradient></defs>
    <g clipPath={`url(#${id}-crop)`}>{duo?leaves.map(leaf=><Face key={leaf.side} project={leaf.project} center={leaf.center} width={.444} screen={screen} details={leaf.side===1}/>):
      <Face project={project} center={0} width={.465} screen={screen}/>}</g>
  </svg>;
}
