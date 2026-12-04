// Ratios, bezel widths and corner radii follow the user's device-picker mockups.
export const tablets = [
  {id:'ipadpro11', name:'iPad Pro 11″', width:426, height:585, radius:31, depth:14},
  {id:'ipadpro13', name:'iPad Pro 13″', width:496, height:660, radius:34, depth:15},
  {id:'ipadmini', name:'iPad mini', width:350, height:501, radius:28, depth:16},
];

function outline(width, height, radius) {
  const points=[];
  for (const [x, y, start] of [[1,1,0],[-1,1,90],[-1,-1,180],[1,-1,270]]) {
    for(let i=0;i<=12;i++){
      const a=Math.PI*(start+90*i/12)/180;
      points.push([x*(width/2-radius)+radius*Math.cos(a),y*(height/2-radius)+radius*Math.sin(a)]);
    }
  }
  return points;
}

// Indexed, bevelled enclosure with metal sides, a separate black bezel and UV-mapped glass.
export function makeTablet({width, height, radius, depth, foldable=false}) {
  const chunks=[], bufferViews=[], accessors=[], meshes=[], nodes=[];
  const unit=.00035;
  const mats=[
    {name:'Enclosure',pbrMetallicRoughness:{baseColorFactor:[.37,.37,.38,1],metallicFactor:.94,roughnessFactor:.24}},
    {name:'Bezel',pbrMetallicRoughness:{baseColorFactor:[.003,.003,.004,1],metallicFactor:.15,roughnessFactor:.17}},
    {name:'Display',pbrMetallicRoughness:{baseColorFactor:[.006,.006,.006,1],metallicFactor:0,roughnessFactor:.43},emissiveFactor:[1,1,1]},
    {name:'Lens',pbrMetallicRoughness:{baseColorFactor:[.012,.018,.024,1],metallicFactor:.6,roughnessFactor:.13}},
  ];
  let byteLength=0;
  function accessor(array,type,components,bounds=false) {
    const bytes=Buffer.from(array.buffer,array.byteOffset,array.byteLength);
    const view=bufferViews.push({buffer:0,byteOffset:byteLength,byteLength:bytes.length})-1;
    const padding=(4-bytes.length%4)%4;
    chunks.push(bytes,Buffer.alloc(padding));byteLength+=bytes.length+padding;
    const out={bufferView:view,componentType:array instanceof Uint16Array?5123:5126,count:array.length/components,type};
    if(bounds){
      out.min=Array.from({length:components},(_,i)=>Math.min(...array.filter((_,k)=>k%components===i)));
      out.max=Array.from({length:components},(_,i)=>Math.max(...array.filter((_,k)=>k%components===i)));
    }
    return accessors.push(out)-1;
  }
  function shape(name,w,h,r,back,front,material,x=0,y=0,bevel=0,screenHalf=null){
    const positions=[],normals=[],uv=[],indices=[];
    const add=(p,z,n)=>{positions.push((x+p[0])*unit,(y+p[1])*unit,z*unit);normals.push(...n);const u=p[0]/w+.5;uv.push(screenHalf===null?u:(screenHalf+u)/2,.5-p[1]/h);};
    const ring=outline(w,h,r);
    for(const sign of [-1,1]){
      const cap=outline(w-2*bevel,h-2*bevel,Math.max(.01,r-bevel)),offset=positions.length/3;
      const z=sign<0?back:front;
      add([0,0],z,[0,0,sign]);for(const p of cap)add(p,z,[0,0,sign]);
      for(let i=0;i<cap.length;i++){
        const a=offset+1+i,b=offset+1+(i+1)%cap.length;
        indices.push(offset,sign>0?a:b,sign>0?b:a);
      }
    }
    const inner=outline(w-2*bevel,h-2*bevel,Math.max(.01,r-bevel));
    const sections=bevel?[[inner,back],[ring,back+bevel],[ring,front-bevel],[inner,front]]:[[ring,back],[ring,front]];
    for(let k=1;k<sections.length;k++){
      const [a,z1]=sections[k-1],[b,z2]=sections[k];
      for(let i=0;i<ring.length;i++){
        const j=(i+1)%ring.length,p=a[i],q=a[j],s=b[i];
        const dx=q[0]-p[0],dy=q[1]-p[1],dz=z2-z1;
        const normal=[dy*dz,-dx*dz,dx*(s[1]-p[1])-dy*(s[0]-p[0])];
        const magnitude=Math.hypot(...normal);
        if(!magnitude)continue;
        const n=normal.map(v=>v/magnitude),o=positions.length/3;
        add(p,z1,n);add(q,z1,n);add(b[j],z2,n);add(s,z2,n);indices.push(o,o+1,o+2,o,o+2,o+3);
      }
    }
    const attributes={POSITION:accessor(new Float32Array(positions),'VEC3',3,true),NORMAL:accessor(new Float32Array(normals),'VEC3',3),TEXCOORD_0:accessor(new Float32Array(uv),'VEC2',2)};
    const mesh=meshes.push({name,primitives:[{attributes,indices:accessor(new Uint16Array(indices),'SCALAR',1),material}]})-1;
    nodes.push({name,mesh});
  }
  const sceneNodes=[];
  const animations=[];
  if(foldable){
    const leafWidth=width/2;
    const rotationTracks=[];
    const time=accessor(new Float32Array([0,1]),'SCALAR',1,true);
    for(const [side,direction] of [['Left',-1],['Right',1]]){
      const x=direction*leafWidth/2;
      const first=nodes.length;
      shape('Frame'+side,leafWidth,height,radius,-depth,0,0,x,0,2);
      shape('Bezel'+side,leafWidth-2,height-2,radius-1,0,.5,1,x);
      shape('Screen'+side,leafWidth-7,height-15,radius-3,.51,.7,2,x,0,0,direction<0?0:1);
      const children=Array.from({length:nodes.length-first},(_,i)=>first+i);
      const node=nodes.push({name:'Hinge'+side,children})-1;
      sceneNodes.push(node);
      const angle=-direction*Math.PI/2;
      const rotation=accessor(new Float32Array([0,Math.sin(angle/2),0,Math.cos(angle/2),0,0,0,1]),'VEC4',4);
      rotationTracks.push({node,rotation});
    }
    animations.push({name:'Open',samplers:rotationTracks.map(t=>({input:time,output:t.rotation,interpolation:'LINEAR'})),channels:rotationTracks.map((t,i)=>({sampler:i,target:{node:t.node,path:'rotation'}}))});
  }else{
    shape('TabletCase',width,height,radius,-depth/2,depth/2,0,0,0,2.6);
    shape('Bezel',width-3,height-3,radius-1,depth/2,depth/2+.7,1);
    shape('Screen',width-26,height-26,radius-10,depth/2+.71,depth/2+1,2);
    shape('RearCamera',38,38,18,-depth/2-3,-depth/2,1,-width/2+38,height/2-38);
    shape('Lens',27,27,13,-depth/2-4,-depth/2-3,3,-width/2+38,height/2-38);
    sceneNodes.push(...nodes.map((_,i)=>i));
  }
  const gltf={asset:{version:'2.0',generator:'Offset Studio procedural device'},scene:0,scenes:[{nodes:sceneNodes}],nodes,meshes,materials:mats,accessors,bufferViews,buffers:[{byteLength}]};
  if(animations.length)gltf.animations=animations;
  const json=Buffer.from(JSON.stringify(gltf));const jsonSize=Math.ceil(json.length/4)*4;
  const bin=Buffer.concat(chunks);const out=Buffer.alloc(28+jsonSize+bin.length);
  out.writeUInt32LE(0x46546c67);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);out.writeUInt32LE(jsonSize,12);out.writeUInt32LE(0x4e4f534a,16);
  out.fill(32,20,20+jsonSize);json.copy(out,20);out.writeUInt32LE(bin.length,20+jsonSize);out.writeUInt32LE(0x004e4942,24+jsonSize);bin.copy(out,28+jsonSize);
  return out;
}
