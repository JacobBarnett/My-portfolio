/* Finds room for tools and good camera angles by shooting rays at the real shapes. Works for any vehicle.
   ANIM_FIT.world(nodes) -> {free, hits, first, box}. All points are in viewer space with every part in its resting place. */
(function(){
const V=(x,y,z)=>new THREE.Vector3(x,y,z),D=Math.PI/180;
/* small bounding-volume tree over the triangles of one part */
function tree(node,all){const L=[],v=V();node.updateMatrixWorld(true);node.traverse(m=>{if(!m.isMesh||m.isInstancedMesh||(!all&&m.userData.base&&m.userData.base.t))return;const p=m.geometry.attributes.position,ix=m.geometry.index,n=ix?ix.count:p.count;for(let i=0;i<n;i++){v.fromBufferAttribute(p,ix?ix.getX(i):i).applyMatrix4(m.matrixWorld);L.push(v.x,v.y,v.z)}});
 const T=new Float32Array(L),n=T.length/9;if(!n){if(all)return null;const q=tree(node,true);if(q)q.clear=true;return q}const id=new Uint32Array(n),C=new Float32Array(n*3);for(let i=0;i<n;i++){id[i]=i;for(let k=0;k<3;k++)C[i*3+k]=(T[i*9+k]+T[i*9+3+k]+T[i*9+6+k])/3}
 const box=(a,b)=>{const r=[1e9,1e9,1e9,-1e9,-1e9,-1e9];for(let q=a;q<b;q++){const o=id[q]*9;for(let j=0;j<9;j++){const x=T[o+j],k=j%3;if(x<r[k])r[k]=x;if(x>r[k+3])r[k+3]=x}}return r};
 function make(a,b,dep){const nd={b:box(a,b)};if(b-a<=8||dep>28){nd.a=a;nd.e=b;return nd}let lo=[1e9,1e9,1e9],hi=[-1e9,-1e9,-1e9];for(let q=a;q<b;q++)for(let k=0;k<3;k++){const c=C[id[q]*3+k];lo[k]=Math.min(lo[k],c);hi[k]=Math.max(hi[k],c)}
  const s=[0,1,2].map(k=>hi[k]-lo[k]),ax=s.indexOf(Math.max(...s)),mid=(lo[ax]+hi[ax])/2;let i=a,j=b-1;while(i<=j){if(C[id[i]*3+ax]<mid)i++;else{const t=id[i];id[i]=id[j];id[j]=t;j--}}if(i===a||i===b)i=(a+b)>>1;nd.l=make(a,i,dep+1);nd.r=make(i,b,dep+1);return nd}
 return{T,id,root:make(0,n,0)}}
function slab(b,o,d,far){let t0=0,t1=far;for(let k=0;k<3;k++){const i=1/d[k];let a=(b[k]-o[k])*i,c=(b[k+3]-o[k])*i;if(a>c){const t=a;a=c;c=t}if(a>t0)t0=a;if(c<t1)t1=c;if(t0>t1)return false}return true}
function tri(T,q,o,d){const e=q*9,ax=T[e],ay=T[e+1],az=T[e+2],ux=T[e+3]-ax,uy=T[e+4]-ay,uz=T[e+5]-az,vx=T[e+6]-ax,vy=T[e+7]-ay,vz=T[e+8]-az,px=d[1]*vz-d[2]*vy,py=d[2]*vx-d[0]*vz,pz=d[0]*vy-d[1]*vx,det=ux*px+uy*py+uz*pz;if(Math.abs(det)<1e-14)return -1;const i=1/det,sx=o[0]-ax,sy=o[1]-ay,sz=o[2]-az,u=(sx*px+sy*py+sz*pz)*i;if(u<0||u>1)return -1;const qx=sy*uz-sz*uy,qy=sz*ux-sx*uz,qz=sx*uy-sy*ux,w=(d[0]*qx+d[1]*qy+d[2]*qz)*i;if(w<0||u+w>1)return -1;return(vx*qx+vy*qy+vz*qz)*i}
function cast(t,o,d,far,any){let best=far;const st=[t.root];while(st.length){const n=st.pop();if(!slab(n.b,o,d,best))continue;if(n.l){st.push(n.l,n.r);continue}for(let q=n.a;q<n.e;q++){const x=tri(t.T,t.id[q],o,d);if(x>1e-5&&x<best){best=x;if(any)return x}}}return best<far?best:-1}

function world(nodes){const tr={},boxes={};const get=id=>{if(!(id in tr))tr[id]=tree(nodes[id]);return tr[id]},ids=Object.keys(nodes);
 const arr=v=>[v.x,v.y,v.z];
 function first(o,d,far,gone){const O=arr(o),K=arr(d);let id=null,t=far;for(const i of ids){if(gone&&gone.has(i))continue;const q=get(i);if(!q)continue;const x=cast(q,O,K,t);if(x>0){t=x;id=i}}return{id,t}}
 function free(o,d,far,gone){const O=arr(o),K=arr(d);for(const i of ids){if(gone&&gone.has(i))continue;const q=get(i);if(q&&!q.clear&&cast(q,O,K,far,true)>0)return false}return true}
 function hits(o,d,far,gone){const O=arr(o),K=arr(d),r=[];for(const i of ids){if(gone&&gone.has(i))continue;const q=get(i);if(q&&!q.clear&&cast(q,O,K,far,true)>0)r.push(i)}return r}
 function box(id){if(id in boxes)return boxes[id];const q=get(id);return boxes[id]=q?new THREE.Box3(V(...q.root.b.slice(0,3)),V(...q.root.b.slice(3))):null}
 function surf(id,o,d,far){const q=get(id);return q?cast(q,arr(o),arr(d),far):-1}
 return{first,free,hits,box,surf,ids}}

/* a fastener's own axes: right and up as seen by someone looking at its head */
function axes(a){const y=Math.abs(a.y)>.93?V(0,0,-1):V(0,1,0),right=y.clone().cross(a).normalize(),up=a.clone().cross(right).normalize();return{right,up}}
const turn=(f,h)=>f.right.clone().applyAxisAngle(f.a,h);
/* does a handle fit, swinging from h0 to h0+sw, at this height above the seat? */
function swing(w,f,reach,h0,sw,len,start,gone,fat){const t=f.c.clone().addScaledVector(f.a,reach);for(const k of [0,.5,1]){const h=turn(f,h0+sw*k),s=f.a.clone().cross(h);for(const [d,g] of fat){if(!w.free(t.clone().addScaledVector(f.a,d).addScaledVector(s,g).addScaledVector(h,start),h,len-start,gone))return false}}return true}
function column(w,f,r,from,to,gone){const {right,up}=f;for(let k=0;k<6;k++){const p=f.c.clone().addScaledVector(right,r*Math.cos(k*60*D)).addScaledVector(up,r*Math.sin(k*60*D)).addScaledVector(f.a,to);if(!w.free(p,f.a.clone().negate(),to-from,gone))return false}return true}
/* middle of the widest run of angles that work */
function arc(ok,pref){const n=ok.length;if(ok.every(x=>x))return pref;let best=null;for(let i=0;i<n;i++)if(ok[i]&&!ok[(i+n-1)%n]){let j=0;while(ok[(i+j)%n])j++;if(!best||j>best.j)best={i,j}}return best?(best.i+(best.j-1)/2)*2*Math.PI/n:null}
const NA=24,FAT=[[0,0],[-.015,0],[.013,0],[0,.015],[0,-.015]];
function sweep(w,f,reach,sw,len,start,gone,fat){const ok=[];for(let k=0;k<NA;k++)ok.push(swing(w,f,reach,k*2*Math.PI/NA,sw,len,start,gone,fat));return arc(ok,-18*D)}
/* picks the tool set-up for one fastener. type: turn, driver, trim, pliers, fingers */
function fit(w,f,type,gone){
 if(type==='turn'){if(!f.flare)for(const reach of [.115,.165,.215,.30,.42]){if(!column(w,f,f.r*1.32,.014+f.r*.6,reach-.02,gone))continue;for(const sw of [60,30]){const h=sweep(w,f,reach,sw*D,.241,.020,gone,FAT);if(h!==null)return{k:'ratchet',reach,h,sw:sw*D,n:sw===60?3:5}}}
  const lo=f.r*.75;for(const sw of [40,22]){const h=sweep(w,f,lo+.004,sw*D,.19,f.r*2.3,gone,[[0,0],[.004,0]]);if(h!==null)return{k:'wrench',reach:lo,h,sw:sw*D,n:sw===40?4:5}}
  return f.flare?{k:'wrench',reach:lo+.004,h:-18*D,sw:22*D,n:5,bad:'no room for a flare nut wrench'}:{k:'ratchet',reach:.215,h:-18*D,sw:30*D,n:3,bad:'no room for a ratchet or wrench'}}
 if(type==='driver'){for(const L of [.09,.15,.24,.36])if(column(w,f,.004,.012,L,gone)&&column(w,f,.015,L,L+.10,gone))return{k:'driver',reach:L};return{k:'driver',reach:.15,bad:'no straight line for a screwdriver'}}
 if(type==='trim'){const h=sweep(w,f,.006,8*D,.17,f.r*2+.004,gone,[[.004,0],[.012,0]]);return h===null?{k:'trim',h:0,bad:'no room to slide a trim tool under it'}:{k:'trim',h}}
 if(type==='clamp'){let best=null;for(let k=0;k<NA;k++){const h=k*2*Math.PI/NA,d=turn(f,h),g={...f,a:d,...axes(d)};let n=0;for(const x of [.05,.10,.16,.21])if(column(w,g,.011,f.r+.012,f.r+x,gone))n=x;else break;const s=n+.02*d.y;if(!best||s>best.s)best={s,h,n}}return{k:'pliers',side:best.h,...(best.n<.1?{bad:'pliers do not fit from any side'}:{})}}
 if(type==='pliers'){if(column(w,f,.012,.03+f.r,.20,gone))return{k:'pliers',reach:0};return{k:'pliers',reach:0,bad:'no straight line for pliers'}}
 return{k:'fingers'}}
/* is there space for a hand around this point? */
function handRoom(w,p,gone){let bad=0;for(let i=0;i<14;i++){const y=1-2*(i+.5)/14,r=Math.sqrt(1-y*y),a=i*2.4;if(!w.free(p,V(r*Math.cos(a),y,r*Math.sin(a)),.034,gone))bad++}return bad<=3}
/* camera for a set of points: tries many directions and keeps the clearest. Parts still in the way are returned in `see` */
function camera(w,o){const {pts,axis,size,home,floorY,gone}=o,t=V();pts.forEach(p=>t.add(p));t.multiplyScalar(1/pts.length);const dist=o.dist||.74+1.55*size,f={a:axis,...axes(axis)},use=pts.length>6?pts.filter((p,i)=>i%Math.ceil(pts.length/6)===0):pts;let best=null;
 for(const th of [22,40,58,76,95])for(let k=0;k<16;k++){const ph=k*22.5*D,d=axis.clone().multiplyScalar(Math.cos(th*D)).addScaledVector(f.right,Math.sin(th*D)*Math.cos(ph)).addScaledVector(f.up,Math.sin(th*D)*Math.sin(ph)),c=t.clone().addScaledVector(d,dist);if(c.y<floorY+.06||Math.abs(d.y)>.97)continue;
  let n=0;use.forEach(p=>{const q=p.clone().addScaledVector(axis,.02),r=c.clone().sub(q),L=r.length();if(w.free(q,r.multiplyScalar(1/L),L,gone))n++});const s=3.2*n/use.length+1.05*d.dot(home)+(o.prev?.8*d.dot(o.prev):0)+.25*Math.min(.5,d.y)-1.6*Math.max(0,d.y-.62)-Math.abs(th-42)*.004;if(!best||s>best.s)best={s,d,n:n/use.length}}
 if(!best)best={d:home.clone(),n:0};const see=new Set();if(best.n<.99){const c=t.clone().addScaledVector(best.d,dist);use.forEach(p=>{const q=p.clone().addScaledVector(axis,.02),r=c.clone().sub(q),L=r.length();w.hits(q,r.multiplyScalar(1/L),L,gone).forEach(i=>see.add(i))})}
 return{t,d:best.d,r:dist,see:[...see],clear:best.n}}
window.ANIM_FIT={world,axes,turn,fit,camera,handRoom,column};
})();
