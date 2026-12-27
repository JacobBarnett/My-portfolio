/* Hand tools and shop props, in meters. Works for any vehicle.
   Tool frame: +Y points out of the fastener, the origin sits at the fastener's seat, the handle points along +X. */
(function(){
const mat=(c,r,m,o)=>new THREE.MeshStandardMaterial({color:new THREE.Color(c).convertSRGBToLinear(),roughness:r,metalness:m,side:2,...o});
const chrome=mat('#dfe3e6',.16,1),satin=mat('#9ea4a9',.36,1),dark=mat('#2a2d30',.42,.9),grip=mat('#1d2023',.62,0),band=mat('#e08a1e',.5,0),paint=mat('#a8261c',.42,.2),rub=mat('#1a1b1c',.85,0),yel=mat('#d8a51d',.6,0);
const mesh=(g,m,p)=>{const o=new THREE.Mesh(g,m);o.castShadow=o.receiveShadow=true;if(p)p.add(o);return o};
const lathe=(q,s=36)=>new THREE.LatheGeometry(q.map(v=>new THREE.Vector2(v[0],v[1])),s),box=(x,y,z,a=0,b=0,c=0)=>new THREE.BoxGeometry(x,y,z).translate(a,b,c);
/* socket and extension turn with the fastener. reach = distance from the seat to the middle of the ratchet head */
function drive(r,reach){const g=new THREE.Group(),o=r*1.30,h=.052,i=r*1.04;
 mesh(lathe([[i,.004],[i*1.05,0],[o-.001,0],[o,.0015],[o,.030],[o*.86,.036],[o*.86,h-.0015],[o*.86-.0015,h],[.0066,h]]),chrome,g);mesh(lathe([[0,.030],[i,.030],[i,.004]],6),dark,g);
 mesh(box(.0022,.026,.0012,0,.017,o),band,g);mesh(box(.0022,.026,.0012,0,.017,-o),band,g);                      // marks that make the turning easy to see
 mesh(lathe([[.0064,h-.004],[.0064,reach-.03],[.0098,reach-.026],[.0098,reach-.012]],24),chrome,g);
 mesh(lathe([[.0064,reach-.046],[.0088,reach-.045],[.0088,reach-.032],[.0064,reach-.031]],24),satin,g);return g}
const along=(g)=>g.rotateZ(-Math.PI/2);
function ratchet(r,reach){const T=new THREE.Group(),d=drive(r,reach),h=new THREE.Group();T.add(d,h);
 mesh(lathe([[0,-.013],[.0165,-.013],[.0185,-.011],[.0185,.010],[.0165,.013],[0,.013]],40).translate(0,reach,0),chrome,h);mesh(lathe([[0,.013],[.0115,.013],[.0105,.0155],[0,.0155]],30).translate(0,reach,0),dark,h);
 const lev=mesh(box(.020,.003,.006,.006,reach+.0165,0),dark,h);lev.rotation.y=0;
 mesh(along(lathe([[.0100,.012],[.0078,.035],[.0070,.085],[.0084,.110],[.0084,.115]],28)).translate(0,reach,0),chrome,h);
 mesh(along(lathe([[.0084,.112],[.0125,.116],[.0138,.130],[.0124,.165],[.0138,.205],[.0132,.232],[.0100,.240],[0,.241]],28)).translate(0,reach,0),grip,h);
 mesh(along(lathe([[.0128,.1185],[.0136,.119],[.0136,.1235],[.0130,.124]],28)).translate(0,reach,0),band,h);
 return{g:T,drive:d,handle:h,len:.241,grab:.172,r:.012}}
function breaker(r,reach){const T=new THREE.Group(),d=drive(r,reach),h=new THREE.Group();T.add(d,h);
 mesh(box(.026,.026,.022,0,reach,0),satin,h);mesh(new THREE.CylinderGeometry(.0055,.0055,.034,18).rotateX(Math.PI/2).translate(.004,reach,0),dark,h);
 [-.0125,.0125].forEach(z=>mesh(box(.034,.018,.004,.016,reach,z),satin,h));
 mesh(along(lathe([[.0130,.026],[.0095,.040],[.0092,.270],[.0092,.275]],28)).translate(0,reach,0),chrome,h);
 mesh(along(lathe([[.0092,.272],[.0132,.276],[.0142,.290],[.0132,.335],[.0142,.385],[.0134,.408],[.0100,.418],[0,.419]],28)).translate(0,reach,0),grip,h);
 mesh(along(lathe([[.0136,.279],[.0144,.2795],[.0144,.284],[.0138,.2845]],28)).translate(0,reach,0),band,h);
 return{g:T,drive:d,handle:h,len:.419,grab:.352,r:.0125}}
/* torque wrench: long handle, scale and a turning collar */
function torque(r,reach){const T=new THREE.Group(),d=drive(r,reach),h=new THREE.Group();T.add(d,h);
 mesh(lathe([[0,-.013],[.0165,-.013],[.0185,-.011],[.0185,.010],[.0165,.013],[0,.013]],40).translate(0,reach,0),satin,h);
 mesh(along(lathe([[.0100,.012],[.0085,.030],[.0085,.225]],28)).translate(0,reach,0),chrome,h);mesh(along(lathe([[.0086,.150],[.0105,.151],[.0105,.222],[.0086,.223]],28)).translate(0,reach,0),dark,h);
 for(let i=0;i<9;i++)mesh(box(.0012,.0006,i%3?.004:.008,.156+i*.0072,reach+.0106,0),i===5?band:chrome,h);
 mesh(along(lathe([[.0105,.224],[.0135,.227],[.0142,.245],[.0130,.275],[.0142,.305],[.0136,.326],[.0100,.333],[0,.334]],28)).translate(0,reach,0),grip,h);
 return{g:T,drive:d,handle:h,len:.334,grab:.272,r:.0135}}
/* combination wrench, ring end on the fastener */
function wrench(r){const T=new THREE.Group(),h=new THREE.Group(),y=r*.75,o=r*1.62,t=Math.max(.004,r*.55);T.add(h);
 mesh(lathe([[r*1.02,y-t],[o-.001,y-t],[o,y-t+.001],[o,y+t-.001],[o-.001,y+t],[r*1.02,y+t],[r*1.02,y-t]],36),chrome,h);
 const L=.165,a=mesh(box(L,Math.max(.0045,t*1.1),Math.min(.016,r*1.7),o+L/2-.004,y+.004,0),satin,h);mesh(new THREE.TorusGeometry(r*1.15,r*.42,10,24,4.6).rotateX(Math.PI/2).rotateY(-.84).translate(o+L+r*.9,y+.004,0),chrome,h);
 return{g:T,drive:new THREE.Group(),handle:h,len:.19,grab:.125,r:.008,lift:y+.004}}
/* screwdriver: everything turns together */
function driver(r,reach){const T=new THREE.Group(),d=new THREE.Group();T.add(d);const w=Math.min(.0032,r*.55);
 mesh(lathe([[0,r*.30],[w*.5,r*.35],[w,r*1.2],[w,reach+.004]],20),chrome,d);mesh(lathe([[0,reach-.004],[.008,reach-.002],[.0092,reach+.006],[.0128,reach+.020],[.0142,reach+.050],[.0142,reach+.082],[.0118,reach+.098],[0,reach+.101]],8),grip,d);
 mesh(lathe([[.0094,reach+.006],[.0104,reach+.0065],[.0112,reach+.012],[.0100,reach+.0125]],28),band,d);for(let i=0;i<2;i++)mesh(box(.003,.034,.0008,0,reach+.066,i?.0135:-.0135),band,d);
 return{g:T,drive:d,handle:new THREE.Group(),grip:reach+.055}}
/* trim tool: forked blade that slides under a clip and tips up */
function trim(r){const T=new THREE.Group(),h=new THREE.Group();T.add(h);const w=Math.max(.005,r*.9);[-1,1].forEach(s=>mesh(box(r*2.6,.0016,w*.6,r*.6,.0004,s*(w*.72)),satin,h));
 mesh(box(.060,.0026,w*2,r*1.8+.030,.0012,0),satin,h);mesh(along(lathe([[.0045,.075],[.0105,.080],[.0125,.095],[.0112,.130],[.0125,.160],[.0100,.172],[0,.173]],24)).translate(0,.002,0),grip,h);mesh(along(lathe([[.0106,.0795],[.0114,.0800],[.0114,.0840],[.0110,.0845]],24)).translate(0,.002,0),band,h);
 return{g:T,drive:new THREE.Group(),handle:h,len:.173,grab:.128}}
/* needle-nose pliers: two arms that close. Jaws at the origin, handles along +Y */
function pliers(r){const T=new THREE.Group(),arms=[];for(const s of [-1,1]){const a=new THREE.Group();a.position.y=.055;T.add(a);const j=mesh(new THREE.CylinderGeometry(.0052,.0022,.056,12).translate(s*.0030,-.028,0),satin,a);mesh(new THREE.CylinderGeometry(.0085,.0085,.0095,20).rotateX(Math.PI/2),satin,a);
  const c=new THREE.CatmullRomCurve3([[s*-.002,.004,0],[s*-.013,.030,0],[s*-.017,.075,0],[s*-.013,.120,0]].map(v=>new THREE.Vector3(...v)));mesh(new THREE.TubeGeometry(c,24,.0056,12),paint,a);const e=mesh(new THREE.SphereGeometry(.0056,12,10),paint,a);e.position.set(s*-.013,.120,0);arms.push([a,s])}
 mesh(new THREE.CylinderGeometry(.004,.004,.0125,16).rotateX(Math.PI/2).translate(0,.055,0),dark,T);
 return{g:T,drive:new THREE.Group(),handle:new THREE.Group(),grip:.130,open:k=>{const w=Math.atan(Math.min(.03,r)/.056)*.9;arms.forEach(([a,s])=>a.rotation.z=s*(w*.55+k*.16))}}}
/* drain pan and oil jug */
function drainPan(R,h){const g=new THREE.Group();mesh(lathe([[0,.004],[R*.86,.004],[R*.97,h-.006],[R*1.05,h],[R*1.05,h-.003],[R*.99,h-.010],[R*.88,0],[0,0]],56),rub,g);const o=mesh(new THREE.CircleGeometry(R*.90,48).rotateX(-Math.PI/2),mat('#1c1004',.07,0,{envMapIntensity:.45}),g);o.castShadow=false;g.userData.oil=o;return g}
function jug(){const g=new THREE.Group(),b=mat('#c8ccd0',.4,0),s=new THREE.Shape();[[-.055,-.13],[.055,-.13],[.055,.06],[.035,.10],[-.015,.125],[-.02,.15],[-.05,.15],[-.055,.12]].forEach((p,i)=>i?s.lineTo(...p):s.moveTo(...p));const w=new THREE.Path();[[.018,-.01],[.040,-.01],[.040,.055],[.026,.078],[.018,.070]].forEach((p,i)=>i?w.lineTo(...p):w.moveTo(...p));s.holes.push(w);mesh(new THREE.ExtrudeGeometry(s,{depth:.062,bevelEnabled:true,bevelSize:.006,bevelThickness:.006,bevelSegments:3}).translate(0,0,-.031),b,g);mesh(box(.085,.075,.078,-.005,-.075,0),band,g);return g}
const jugMouth=new THREE.Vector3(-.035,.152,0),jugGrip=new THREE.Vector3(.048,.030,0);
/* magnetic tray on a post */
function dish(R,h){const g=new THREE.Group();mesh(lathe([[0,.003],[R*.80,.003],[R*.92,.009],[R*.97,.020],[R,.020],[R*1.01,.018],[R*.95,.004],[R*.85,0],[0,0]],48),satin,g);if(h>.06){mesh(new THREE.CylinderGeometry(.005,.005,h-.004,14).translate(0,-h/2,0),dark,g);mesh(lathe([[0,.012],[.02,.012],[.085,.003],[.085,0],[0,0]],36).translate(0,-h,0),dark,g)}return g}
/* rubber mat for the parts that came off */
function mat_(w,d){const g=new THREE.Group(),m=mesh(new THREE.BoxGeometry(w,.004,d),rub,g);m.castShadow=false;[[w,.012,0,d/2-.02],[w,.012,0,-d/2+.02],[.012,d,w/2-.02,0],[.012,d,-w/2+.02,0]].forEach(([a,b,x,z])=>{const q=mesh(box(a-.03*(a>b),.0008,b-.03*(b>a),x,.0024,z),band,g);q.castShadow=false});return g}function tray(){const g=new THREE.Group();mesh(lathe([[0,.004],[.095,.004],[.112,.012],[.122,.030],[.126,.030],[.128,.028],[.116,.006],[.106,0],[0,0]],56),satin,g);return g}
function stand(h){const g=new THREE.Group(),t=h-.045;
 for(let i=0;i<4;i++){const a=Math.PI/4+i*Math.PI/2,p=new THREE.Vector3(Math.cos(a)*.135,.006,Math.sin(a)*.135),q=new THREE.Vector3(Math.cos(a)*.028,t*.66,Math.sin(a)*.028),d=q.clone().sub(p),m=mesh(new THREE.BoxGeometry(.030,d.length(),.010),paint,g);m.position.copy(p).add(q).multiplyScalar(.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize())}
 [0,1].forEach(k=>{mesh(box(.225,.018,.020,0,.012,k?.095:-.095),paint,g);mesh(box(.020,.018,.225,k?.095:-.095,.012,0),paint,g)});
 mesh(new THREE.CylinderGeometry(.027,.034,t*.40,20).translate(0,t*.60,0),paint,g);mesh(box(.024,t*.62,.024,0,t*.72,0),satin,g);for(let i=0;i<7;i++)mesh(box(.007,.006,.025,.0135,t*.62+i*.018,0),satin,g);
 mesh(box(.100,.014,.050,0,h-.036,0),satin,g);[-1,1].forEach(s=>mesh(box(.012,.036,.050,s*.050,h-.018,0),satin,g));mesh(new THREE.CylinderGeometry(.005,.005,.11,12).rotateZ(Math.PI/2).translate(.075,t*.70,0),dark,g);return g}
/* bottle jack like the one that comes with the truck: square base, cylinder, ram and a cranked handle. set(top) = height of the saddle */
function jack(low,rod){const g=new THREE.Group(),blk=mat('#1d2022',.45,.5),B=Math.max(.13,low*.60);
 mesh(box(.128,.012,.118,0,.006,0),blk,g);mesh(lathe([[.052,.012],[.052,.030],[.040,.040],[.036,.044]],32),blk,g);mesh(lathe([[.036,.040],[.036,B-.012],[.031,B],[.021,B]],40),blk,g);mesh(lathe([[.0365,B*.45],[.0366,B*.45],[.0366,B*.72],[.0365,B*.72]],40),yel,g);
 mesh(new THREE.CylinderGeometry(.013,.013,.040,20).rotateZ(-Math.PI/2).translate(.058,.034,0),satin,g);
 const ram=mesh(new THREE.CylinderGeometry(.0185,.0185,1,32).translate(0,.5,0),chrome,g);ram.position.y=B-.004;const top=new THREE.Group();g.add(top);mesh(lathe([[0,.024],[.017,.024],[.020,.021],[.020,.002],[.017,0],[0,0]],8),satin,top);
 const h=new THREE.Group();h.position.set(.076,.034,0);h.rotation.z=.16;g.add(h);const rr=.0055,seg=(a,b)=>{const p=new THREE.Vector3(...a),q=new THREE.Vector3(...b),d=q.clone().sub(p),m=mesh(new THREE.CylinderGeometry(rr,rr,d.length(),14),satin,h);m.position.copy(p).add(q).multiplyScalar(.5);m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());const s=mesh(new THREE.SphereGeometry(rr,12,10),satin,h);s.position.copy(q)};
 mesh(new THREE.TorusGeometry(.012,rr,10,24,5.2),satin,h);const K=[[.012,0,0],[rod,0,0],[rod+.07,.075,0],[rod+.15,.075,0]];for(let i=1;i<K.length;i++)seg(K[i-1],K[i]);[.45,.9].forEach(k=>{mesh(new THREE.CylinderGeometry(.0095,.0095,.036,16).rotateZ(Math.PI/2).translate(rod*k,0,0),satin,h);mesh(new THREE.CylinderGeometry(.0035,.0035,.020,10).translate(rod*k,.010,0),dark,h)});
 g.userData={set(t,turn){const y=Math.max(B+.004,t-.024);top.position.y=y;ram.scale.y=Math.max(.004,y-ram.position.y+.004);h.rotation.x=turn}};return g}
/* cam pulley holder: a long bar with two pins that go in the pulley. Origin at the pulley's face, +Y out, bar along +X */
function holder(R){const g=new THREE.Group();[-1,1].forEach(s=>{const a=new THREE.Vector3(R*.25,.010,s*R*.78),b=new THREE.Vector3(R*1.75,.010,0),d=b.clone().sub(a),m=mesh(new THREE.BoxGeometry(d.length()+.014,.007,.018),dark,g);m.position.copy(a).add(b).multiplyScalar(.5);m.rotation.y=-Math.atan2(d.z,d.x);mesh(new THREE.CylinderGeometry(.0048,.0048,.030,16).translate(R*.25,.002,s*R*.78),chrome,g);mesh(new THREE.CylinderGeometry(.0095,.0095,.010,6).translate(R*.25,.018,s*R*.78),satin,g)});
 mesh(box(.27,.007,.024,R*1.75+.125,.010,0),dark,g);mesh(along(lathe([[.0100,R*1.75+.17],[.0140,R*1.75+.175],[.0150,R*1.75+.235],[.0140,R*1.75+.300],[0,R*1.75+.306]],24)).translate(0,.010,0),paint,g);return g}
/* coil spring compressor: two threaded rods with hooks. +Y along the spring, origin at its middle */
function springTool(R,L,w){const g=new THREE.Group();[-1,1].forEach(s=>{const q=new THREE.Group();q.position.set(0,0,s*(R+w+.013));g.add(q);mesh(new THREE.CylinderGeometry(.0065,.0065,L*1.12,18),satin,q);for(let i=0;i<Math.floor(L*1.1/.006);i++)mesh(new THREE.TorusGeometry(.0066,.0011,6,16).rotateX(Math.PI/2).translate(0,-L*.55+i*.006,0),satin,q);
 [-1,1].forEach(k=>{mesh(box(.034,.030,.024,0,k*L*.33,0),dark,q);[-1,1].forEach(e=>{const c=mesh(new THREE.TorusGeometry(w+.006,.0048,10,18,Math.PI),dark,q);c.position.set(e*.012,k*(L*.33)+k*.004,-s*(.013+w*.2));c.rotation.set(0,Math.PI/2,k>0?0:Math.PI)})});mesh(new THREE.CylinderGeometry(.0125,.0125,.012,6).translate(0,-L*.56,0),chrome,q)});return g}
function chock(){const s=new THREE.Shape();s.moveTo(0,0);s.lineTo(.19,0);s.lineTo(.19,.02);s.quadraticCurveTo(.09,.045,.035,.135);s.lineTo(0,.135);const g=new THREE.Group(),e=new THREE.ExtrudeGeometry(s,{depth:.13,bevelEnabled:true,bevelSize:.004,bevelThickness:.004,bevelSegments:2}).translate(0,.004,-.065);mesh(e,yel,g);return g}
/* workshop floor that fades out at the edge */
function ground(R){const c=document.createElement('canvas');c.width=c.height=1024;const x=c.getContext('2d');x.fillStyle='#777b7d';x.fillRect(0,0,1024,1024);let s=7;const rnd=()=>(s=(s*16807)%2147483647)/2147483647;
 for(let i=0;i<9000;i++){const v=rnd()>.5?255:0;x.fillStyle=`rgba(${v},${v},${v},${.02+.03*rnd()})`;const r=1+rnd()*rnd()*26;x.beginPath();x.arc(rnd()*1024,rnd()*1024,r,0,7);x.fill()}
 const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;t.anisotropy=8;const a=document.createElement('canvas');a.width=a.height=256;const y=a.getContext('2d'),q=y.createRadialGradient(128,128,20,128,128,127);q.addColorStop(0,'#fff');q.addColorStop(.45,'#bbb');q.addColorStop(1,'#000');y.fillStyle=q;y.fillRect(0,0,256,256);
 const m=new THREE.Mesh(new THREE.CircleGeometry(R,72).rotateX(-Math.PI/2),new THREE.MeshStandardMaterial({map:t,alphaMap:new THREE.CanvasTexture(a),transparent:true,roughness:.92,metalness:0,envMapIntensity:.35,depthWrite:false}));m.receiveShadow=true;m.renderOrder=-5;m.userData.noShade=true;return m}
/* curved arrow showing which way to turn, counterclockwise around +Y */
function arrow(R){const g=new THREE.Group(),m=new THREE.MeshBasicMaterial({color:0xf0a63a,transparent:true,opacity:.95,depthTest:false,toneMapped:false}),A=1.9;const t=new THREE.Mesh(new THREE.TorusGeometry(R,.0042,10,40,A).rotateX(-Math.PI/2),m),c=new THREE.Mesh(new THREE.ConeGeometry(.013,.032,18),m);
 c.position.set(R*Math.cos(A),0,-R*Math.sin(A));c.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(-Math.sin(A),0,-Math.cos(A)));t.renderOrder=c.renderOrder=45;g.add(t,c);g.userData.m=m;return g}
function halo(){const m=new THREE.Mesh(new THREE.TorusGeometry(1,.10,10,48).rotateX(Math.PI/2),new THREE.MeshBasicMaterial({color:0xf0a63a,transparent:true,depthTest:false,toneMapped:false}));m.renderOrder=30;return m}
window.ANIM_TOOLS={drainPan,jug,jugMouth,jugGrip,ratchet,breaker,torque,wrench,driver,trim,pliers,dish,floorMat:mat_,tray,stand,jack,holder,springTool,chock,ground,arrow,halo,mat,mesh,box};
})();
