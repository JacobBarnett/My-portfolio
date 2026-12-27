/* Cutaways: slices the housings with a flat plane so the inside shows. Cut faces are painted a flat red.
   CUTAWAY(env) returns null, or {set(0..1), hides(point,id)}. Nothing about the parts changes, and they can still be taken off. */
window.CUTAWAY=({R,node,P,W,MID,ids})=>{
 const q=Math.SQRT1_2,C={
  engine:{keep:/^(crankshaft|piston_|cams_|valves_|timing_belt|cam_pulley|vvt|idler|crank_sprocket|belt_guide|crank_pulley|drive_belt|fan|water_pump|flexplate|plugs_)/,n:[0,-q,-q],from:.30,to:-.002,view:[[-.25,-1.55,-.05],[0,-.05,.10]],name:'Cut the driver\'s side'},
  trans:{keep:/^(gears|tc_shafts|chain|valve_body|solenoids|strainer)$/,n:[0,-1,0],from:.30,to:-.001,view:[[.55,-2.3,1.05],[.95,0,.62]],name:'Cut it open'},
  driveline:{keep:/^(fd_gears|rd_gears|rear_shaft|front_shaft|half_|cv_|fs_bolts|rs_bolts|center_bearing|cb_)/,n:[0,0,1],from:.62,to:.392,view:[[2.75,-.75,1.15],[3.22,0,.38]],name:'Cut it open'},
  brakes:{keep:/^(?!(fcaliper|caliper_bolts|pad_in|pad_out|frotor|fwheel|pad_spring|pad_clip|pad_pin_t|fhub|fhose)_l$)/,gone:/^fwheel_l$/,n:[0,0,1],from:.80,to:.4335,view:[[.62,-1.25,.98],[.10,-.74,.41]],name:'Cut the front caliper'}
 }[MID];if(!C)return null;const pl=new THREE.Plane(W(...C.n).normalize().negate(),C.from),cut=new Set();let on=false,made=false;
 function make(){made=true;ids.forEach(id=>{if(C.keep.test(id)||!node[id])return;cut.add(id);const L=[];node[id].traverse(m=>m.isMesh&&L.push(m));L.forEach(m=>{m.userData.side=m.material.side;if(m.isInstancedMesh||m.material.transparent)return;
   const b=new THREE.Mesh(m.geometry,new THREE.MeshStandardMaterial({color:new THREE.Color('#8f2f22').convertSRGBToLinear(),roughness:.75,metalness:0,side:THREE.BackSide}));b.userData={id,base:{o:1,t:false,d:true},back:true};b.visible=false;b.receiveShadow=true;if(m===node[id])m.add(b);else{b.matrix.copy(m.matrix);b.matrix.decompose(b.position,b.quaternion,b.scale);m.parent.add(b)}})})}
 return{name:C.name,view:C.view,set(v){if(!v&&!made)return;if(!made)make();on=v>0;if(C.gone)ids.forEach(id=>{if(C.gone.test(id)&&node[id])node[id].traverse(m=>{if(m.isMesh)m.layers.set(on?1:0)})});pl.constant=C.from+(C.to-C.from)*v;R.localClippingEnabled=on;cut.forEach(id=>node[id].traverse(m=>{if(!m.isMesh)return;if(m.userData.back)m.visible=on;m.material.clippingPlanes=on?[pl]:null;m.material.clipShadows=on;if(!m.userData.back&&!m.isInstancedMesh&&!m.material.transparent)m.material.side=on?THREE.FrontSide:m.userData.side;m.material.needsUpdate=true}))},
  hides:(p,id)=>on&&(C.gone&&C.gone.test(id)||cut.has(id)&&pl.distanceToPoint(p)<0)}};
