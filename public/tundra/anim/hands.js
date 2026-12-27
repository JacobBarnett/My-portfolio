/* See-through hands. Works for any vehicle: no part names or sizes in here.
   Model space of the hand files: fingers point to -Y, the palm of the right hand faces -X (left +X), thumbs are on the -Z side.
   A hand is placed by matching two directions and one point: place(hand, {at, e1, e2}) for a named hold. */
(function(){
const V=(x,y,z)=>new THREE.Vector3(x,y,z),Q=()=>new THREE.Quaternion();
const FING=['index-finger','middle-finger','ring-finger','pinky-finger'],SEG=['metacarpal','phalanx-proximal','phalanx-intermediate','phalanx-distal','tip'],TH=['thumb-metacarpal','thumb-phalanx-proximal','thumb-phalanx-distal','thumb-tip'];
/* bend of the three joints of each finger, in radians */
const POSE={relax:[[.25,.40,.2],[.32,.45,.25],[.38,.5,.25],[.42,.5,.25]],
 grip:[[1.10,1.30,.70],[1.18,1.35,.75],[1.22,1.35,.75],[1.25,1.30,.70]],
 pinch:[[.62,.62,.22],[.80,.75,.30],[1.05,1.0,.4],[1.15,1.05,.4]],
 open:[[.42,.50,.18],[.62,.62,.28],[.95,.95,.4],[1.1,1.0,.4]],
 hold:[[.10,.22,.18],[.12,.24,.18],[.14,.24,.18],[.16,.24,.18]]};
const VS=`#include <common>
#include <skinning_pars_vertex>
varying vec3 vN,vV;
void main(){
#include <skinbase_vertex>
#include <beginnormal_vertex>
#include <skinnormal_vertex>
#include <defaultnormal_vertex>
#include <begin_vertex>
#include <skinning_vertex>
#include <project_vertex>
vN=transformedNormal;vV=-mvPosition.xyz;}`;
const FS_=`varying vec3 vN,vV;uniform float k;
void main(){vec3 n=normalize(vN),v=normalize(vV);float f=1.-clamp(dot(n,v),0.,1.),l=.55+.45*clamp(dot(n,normalize(vec3(-.35,.8,.5))),0.,1.);
vec3 c=mix(vec3(.50,.62,.72)*l,vec3(.86,.95,1.),pow(f,2.2));
gl_FragColor=vec4(c,k*(.33+.55*pow(f,2.4)));}`;

function make(side,b64){return new Promise((ok,no)=>new THREE.GLTFLoader().parse(Uint8Array.from(atob(b64),c=>c.charCodeAt(0)).buffer,'',g=>{
 let sk;g.scene.updateMatrixWorld(true);g.scene.traverse(o=>{if(o.isSkinnedMesh)sk=o});
 const sx=side==='r'?1:-1,palm=V(-sx,0,0),bones={},rest={};sk.skeleton.bones.forEach(b=>{bones[b.name]=b;rest[b.name]={p:b.getWorldPosition(V()),q:b.getWorldQuaternion(Q())}});
 const nm=n=>bones[n]?n:Object.keys(bones).find(k=>k.replace(/_/g,'-')===n)||n;
 const depth=sk,color=new THREE.SkinnedMesh(sk.geometry,null);const mk=o=>new THREE.ShaderMaterial({vertexShader:VS,fragmentShader:FS_,uniforms:{k:{value:1}},...o});
 depth.material=mk({colorWrite:false});color.material=mk({transparent:true,depthWrite:false,depthFunc:THREE.LessEqualDepth});
 sk.parent.add(color);color.bind(sk.skeleton,sk.bindMatrix);color.position.copy(sk.position);color.quaternion.copy(sk.quaternion);color.scale.copy(sk.scale);
 depth.material.transparent=true;depth.renderOrder=40;color.renderOrder=41;[depth,color].forEach(m=>{m.frustumCulled=false;m.castShadow=m.receiveShadow=false});
 const root=new THREE.Group();root.add(g.scene);root.visible=false;
 const cur={};const put=(n,p,q)=>{const b=bones[n];cur[n]=p.clone();b.position.copy(p);b.quaternion.copy(q)};               // all joints are siblings, so model space is set directly
 function chain(names,rots){let Qa=Q(),pp=null,pr=null;names.forEach((n,i)=>{const r=rest[n],p=pp?pp.clone().add(r.p.clone().sub(pr).applyQuaternion(Qa)):r.p.clone();if(rots[i])Qa=Qa.clone().multiply(rots[i]);put(n,p,Qa.clone().multiply(r.q));pp=p;pr=r.p})}
 function fingers(a){FING.forEach((f,i)=>{const ns=SEG.map(s=>nm(f+'-'+s)),d=rest[ns[2]].p.clone().sub(rest[ns[1]].p).normalize(),ax=d.clone().cross(palm).normalize();chain(ns,[null,...a[i].map(x=>Q().setFromAxisAngle(ax,x))])})}
 const tn=TH.map(nm),td=rest[tn[2]].p.clone().sub(rest[tn[1]].p).normalize(),tv=rest[nm('index-finger-phalanx-proximal')].p.clone().add(palm.clone().multiplyScalar(.03)).sub(rest[tn[1]].p);tv.addScaledVector(td,-tv.dot(td)).normalize();const tax=td.clone().cross(tv).normalize();
 function thumb(t){const e=Q().setFromEuler(new THREE.Euler(t[0],t[1]*sx,t[2]*sx));chain(tn,[e,Q().setFromAxisAngle(tax,t[3]),Q().setFromAxisAngle(tax,t[4])])}
 const LO=[-.7,-.8,-.7,-.2,-.15],HI=[.7,.8,.7,.9,.9];
 function solve(target){let t=[0,0,0,.15,.15],s=.3;const err=x=>{thumb(x);return cur[tn[3]].distanceTo(target)+.0025*x.reduce((a,b)=>a+b*b,0)};let e=err(t);while(s>.004){let hit=false;for(let i=0;i<5;i++)for(const d of [s,-s]){const n=t.slice();n[i]=Math.min(HI[i],Math.max(LO[i],n[i]+d));const q=err(n);if(q<e-1e-7){e=q;t=n;hit=true}}if(!hit)s/=2}return t}
 const tip=nm('index-finger-tip'),dist=nm('index-finger-phalanx-distal'),wr=nm('wrist'),mx=(x,y,z)=>V(x*sx,y,z),TT={relax:[0,0,0,.15,.15]},HOLD={};
 const pad=()=>{const d=cur[tip].clone().sub(cur[dist]).normalize();return d.clone().cross(palm.clone().cross(V(0,-1,0)).multiplyScalar(1)).normalize()};
 fingers(POSE.grip);TT.grip=solve(mx(-.030,-.030,-.022));HOLD.grip={at:mx(.002,-.034,.012),e1:V(0,-1,0),e2:palm.clone()};
 TT.hold=[0,-.25,0,.05,.05];HOLD.hold={at:mx(.016,-.045,.012),e1:V(0,-1,0),e2:palm.clone()};
 function pinch(name,gap){fingers(POSE[name]);const it=cur[tip].clone(),d=it.clone().sub(cur[dist]).normalize();let n=palm.clone().addScaledVector(d,-palm.dot(d)).normalize();TT[name]=solve(it.clone().addScaledVector(n,gap).add(V(0,0,-.004)))}
 pinch('pinch',.030);{thumb(TT.pinch);const a=cur[tip].clone(),b=cur[tn[3]].clone(),m=a.clone().add(b).multiplyScalar(.5),e1=m.clone().sub(rest[wr].p).normalize();HOLD.pinch={at:m,e1,e2:b.clone().sub(a).normalize()}}
 pinch('open',.050);HOLD.open=HOLD.pinch;
 const mix=(a,b,k)=>a.map((x,i)=>Array.isArray(x)?mix(x,b[i],k):x+(b[i]-x)*k);
 let key='';
 function pose(a,b,k){k=k||0;b=b||a;const kk=a+b+k.toFixed(3);if(kk===key)return;key=kk;fingers(mix(POSE[a],POSE[b],k));thumb(mix(TT[a],TT[b],k))}
 const B=(x,y)=>{const a=x.clone().normalize(),b=y.clone().addScaledVector(a,-y.dot(a)).normalize();return new THREE.Matrix4().makeBasis(a,b,a.clone().cross(b))};
 /* matrix that puts the hold point at `at`, with e1 and e2 of that hold along d1 and d2 */
 function frame(hold,at,d1,d2){const h=HOLD[hold],m=B(d1,d2).multiply(B(h.e1,h.e2).transpose());const o=h.at.clone().applyMatrix4(m);return m.setPosition(at.x-o.x,at.y-o.y,at.z-o.z)}
 function show(k){root.visible=k>.01;color.material.uniforms.k.value=k}
 root.matrixAutoUpdate=false;pose('relax');ok({root,pose,frame,show,side,cur})},no))}
window.ANIM_HANDS={load:()=>Promise.all([make('l',window.HAND_GLB.l),make('r',window.HAND_GLB.r)]).then(a=>({l:a[0],r:a[1]}))};
})();
