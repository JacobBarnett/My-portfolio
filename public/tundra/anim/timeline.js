/* Turns a job into steps. A step only writes into the state S for its own progress u (0 to 1), and the finished state of every
   earlier step is replayed first. So the scene for any time t is always the same, whether playing, scrubbing or stepping back.
   Nothing about one vehicle belongs here. X describes the job (made by player.js):
     X.F[k]     one fastener: {part, i, n, kind, type, fit, tq, sgn, r, name, tool, tight, cl}
     X.parts[j] one part: {id, name, how, warn, ks, mesh, wheel, small, big, dist, cam}
     X.text     {ready, up, down, middle, done, socket, order}  */
(function(){
const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),ss=x=>{x=cl(x);return x*x*(3-2*x)},seg=(u,a,b)=>cl((u-a)/(b-a)),TAU=Math.PI*2,D=Math.PI/180;

/* ratchet: the drive (and the fastener) moves on the working stroke only. Returns {h: handle, d: drive} in radians, before the thread sign */
function ratchetAt(u,n,a0,sw){const x=cl(u)*n,k=Math.min(n-1,Math.floor(x)),f=x-k,F=.58,go=ss(f/F),back=ss((f-F)/(1-F));return{h:a0+sw*(f<F?go:1-back),d:sw*(k+go),fwd:f<F,k}}

function compile(X){const steps=[],F=X.F;let part0=true,cur=0,phase=0;
 const add=(g,dur,cam,text,fn,o)=>{steps.push({g,dur,cam,text,fn,pt:cur,phase,...(part0?{part:1}:{}),...o});part0=false},next=j=>{cur=j;part0=true};
 const on=(u,a,b)=>ss(seg(u,a,b)),low=s=>s[0].toLowerCase()+s.slice(1),dot=s=>/[.!?]$/.test(s)?s:s+'.';
 const pace=(i,n)=>i<2?1:n>12?.36:n>6?.44:.55;
 const nm=f=>f.n===1?f.name:`${f.name} ${f.i+1} of ${f.n}`,lb=f=>f.label&&f.label.length<64?' '+dot(f.label):'',way=(f,off)=>off===(f.sgn>0)?'counterclockwise':'clockwise';

 /* ---- one fastener out ---- */
 const B0=10*D,LEAD=f=>f.r*1.0,sOut=f=>f.type==='turn'?B0+f.fit.n*f.fit.sw:f.type==='driver'?3*110*D:f.type==='hand'?0:0,oOut=f=>LEAD(f)*sOut(f)/TAU,FREE=f=>.016+f.r*4;
 function toTray(f,k,g,cam,q){const s1=sOut(f),o1=f.type==='trim'?.010:oOut(f),spin=f.type==='turn'||f.type==='driver'||f.type==='hand',T=80*D,M=2;
  add(g,(spin?1.35:1.0)*q,cam,`${nm(f)}. ${spin?'Spin it out with your fingers.':'Take it out.'}`,(u,S)=>{const inn=on(u,0,.16),r=ratchetAt(seg(u,.16,.46),M,-50*D,T),d=spin&&u>.16?r.d:0,x=S.f[k];
   x.spin=f.sgn*(s1+d);x.out=o1+LEAD(f)*d/TAU+(FREE(f)-o1-LEAD(f)*(spin?T*M:0)/TAU)*on(u,.44,.62);x.tray=on(u,.56,.90);S.dish=f.cl;S.glow=u<.5?k:null;
   S.fing={i:k,vis:inn*(1-on(u,.93,1)),a:f.sgn*(u<.46?r.h:-50*D*(1-on(u,.46,.7))),open:u<.14?1-on(u,.05,.14):spin&&u<.46&&!r.fwd?.9:on(u,.88,.96),back:.05*(1-inn)+.05*on(u,.93,1)};S.turn=spin&&u>.16&&u<.46&&r.fwd?1:0},{turn:k,still:.35})}
 function off(k,cam){const f=F[k],q=pace(f.i,f.n),g=`Take out ${low(nm(f))}`,t=f.tool+lb(f)+(f.stuck?' <span class="aw">The model shows no clear path for the tool here. The real position may differ.</span>':'');
  if(f.brk){const w=f.brk;add(g,1.7*q,cam,`${nm(f)}. Breaker bar first. Break it loose ${way(f,true)}, slowly.`,(u,S)=>{const n=on(u,0,.20),a=u<.3?0:B0*ss(seg(u,.30,.80)),x=S.f[k];x.spin=f.sgn*a;x.out=LEAD(f)*a/TAU;S.tool={k:'breaker',i:k,reach:w.reach,vis:n*(1-on(u,.88,1)),fwd:.10*(1-n)+.10*on(u,.88,1),h:w.h+f.sgn*a,d:f.sgn*a};S.glow=k;S.arrow=seg(u,.14,.24)*(1-seg(u,.78,.86))*f.sgn;S.dish=f.cl;S.turn=u>.3&&u<.8?1:0},{turn:k,still:.5})}
  if(f.type==='turn'){const s=f.fit,o=v=>LEAD(f)*v/TAU,k0=s.k;add(g,2.3*q,cam,`${nm(f)}. ${t} Turn ${way(f,true)}.`,(u,S)=>{const n=on(u,0,.15),b=f.brk?1:on(u,.17,.36),r=ratchetAt(seg(u,.38,.86),s.n,s.h,s.sw),d=u<.38?B0*b:B0+r.d,x=S.f[k];
    x.spin=f.sgn*d;x.out=o(d);S.tool={k:k0,i:k,reach:s.reach,vis:n*(1-on(u,.88,1)),fwd:.09*(1-n)+.09*on(u,.88,1)+(k0==='wrench'&&u>.38&&u<.86&&!r.fwd?.012*Math.sin(Math.PI*cl((((seg(u,.38,.86)*s.n)%1)-.58)/.42)):0),h:s.h+f.sgn*((u<.38?s.sw*0-B0+B0*b:r.h-s.h)),d:f.sgn*d};S.glow=k;S.arrow=seg(u,.12,.2)*(1-seg(u,.82,.88))*f.sgn;S.dish=f.cl;S.turn=(u>.17&&u<.36)||(u>.38&&u<.86&&r.fwd)?1:0},{turn:k,still:.30});toTray(f,k,g,cam,q);return}
  if(f.type==='driver'){add(g,1.9*q,cam,`${nm(f)}. ${t} Turn ${way(f,true)}.`,(u,S)=>{const n=on(u,0,.16),r=ratchetAt(seg(u,.18,.86),3,-55*D,110*D),d=u<.18?0:r.d,x=S.f[k];x.spin=f.sgn*d;x.out=LEAD(f)*d/TAU;
    S.tool={k:'driver',i:k,reach:f.fit.reach,vis:n*(1-on(u,.88,1)),fwd:.07*(1-n)+.07*on(u,.88,1),h:f.sgn*r.h,d:f.sgn*d,open:u>.18&&u<.86&&!r.fwd?.45:0};S.glow=k;S.arrow=seg(u,.12,.2)*(1-seg(u,.82,.88))*f.sgn;S.dish=f.cl;S.turn=u>.18&&u<.86&&r.fwd?1:0},{turn:k,still:.35});toTray(f,k,g,cam,q);return}
  if(f.type==='trim'){add(g,1.2*q,cam,`${nm(f)}. ${t} Slide it under the head and tip it up.`,(u,S)=>{const n=on(u,0,.35),p=on(u,.42,.72);S.f[k].out=.010*(p<.55?.25*p/.55:.25+.75*ss((p-.55)/.3));S.tool={k:'trim',i:k,vis:on(u,0,.15)*(1-on(u,.88,1)),slide:.05*(1-n)+.05*on(u,.88,1),h:f.fit.h,tilt:18*D*p,fwd:0,d:0};S.glow=k;S.dish=f.cl},{still:.7});toTray(f,k,g,cam,q);return}
  if(f.type==='clamp'){add(g,1.7*q,cam,`${nm(f)}. ${t} Loosen it and slide it along the hose.`,(u,S)=>{const n=on(u,0,.22);S.f[k].out=(.014+f.r*.35)*on(u,.48,.80);S.tool={k:'pliers',i:k,side:f.fit.side,vis:n*(1-on(u,.90,1)),fwd:.07*(1-n)+.07*on(u,.90,1),h:0,d:0,open:1-on(u,.24,.40)+on(u,.82,.90)};S.glow=k},{still:.45});return}
  if(f.type==='pliers'){add(g,1.9*q,cam,`${nm(f)}. ${t} Pull it out.`,(u,S)=>{const n=on(u,0,.18),x=S.f[k];x.out=FREE(f)*on(u,.36,.62);x.tray=on(u,.56,.88);S.tool={k:'pliers',i:k,vis:n*(1-on(u,.92,1)),fwd:.08*(1-n)+.06*on(u,.92,1),h:f.fit.h||0,d:0,open:1-on(u,.20,.32)+on(u,.88,.94)};S.glow=u<.5?k:null;S.dish=f.cl},{still:.33});return}
  if(f.type==='plug'){add(g,1.3*q,cam,`${nm(f)}. ${t}`,(u,S)=>{const n=on(u,0,.25);S.f[k].out=(.018+f.r*1.6)*on(u,.45,.80);S.fing={i:k,vis:n*(1-on(u,.88,1)),a:0,open:1-on(u,.12,.30)+on(u,.84,.92),back:.05*(1-n)+.04*on(u,.88,1)+f.r*.5};S.glow=u<.6?k:null},{still:.4});return}
  toTray(f,k,g,cam,q)}

 /* ---- one fastener back in: by hand first ---- */
 function start(k,cam){const f=F[k],q=pace(f.i,f.n),g=`Start ${low(nm(f))}`,s1=sOut(f),o1=oOut(f),spin=f.type==='turn'||f.type==='driver'||f.type==='hand',T=80*D,M=2,end=f.type==='hand'?0:s1;
  if(f.type==='plug'){add(`Plug in ${low(nm(f))}`,1.1*q,cam,`${nm(f)}. Push it on until it clicks.`,(u,S)=>{const n=on(u,0,.25);S.f[k].out=(.018+f.r*1.6)*(1-on(u,.35,.70));S.fing={i:k,vis:n*(1-on(u,.86,1)),a:0,open:1-on(u,.1,.28)+on(u,.80,.9),back:.05*(1-n)+.04*on(u,.86,1)+f.r*.5};S.glow=k},{still:.5});return}
  if(f.type==='clamp'){add(`Refit ${low(nm(f))}`,1.6*q,cam,`${nm(f)}. Slide it back to where it sat and let it grip.`,(u,S)=>{const n=on(u,0,.22);S.f[k].out=(.014+f.r*.35)*(1-on(u,.45,.76));S.tool={k:'pliers',i:k,side:f.fit.side,vis:n*(1-on(u,.90,1)),fwd:.07*(1-n)+.07*on(u,.90,1),h:0,d:0,open:1-on(u,.24,.38)+on(u,.80,.90)};S.glow=k},{still:.6});return}
  if(f.type==='pliers'){add(`Refit ${low(nm(f))}`,1.8*q,cam,`${nm(f)}. Push it back in until it is fully seated.`,(u,S)=>{const n=on(u,0,.14),x=S.f[k];x.tray=1-on(u,.14,.48);x.out=FREE(f)*(1-on(u,.46,.74));S.tool={k:'pliers',i:k,vis:n*(1-on(u,.90,1)),fwd:.07*on(u,.90,1),h:0,d:0,open:1-on(u,.06,.14)+on(u,.80,.90)};S.glow=u>.4?k:null;S.dish=f.cl},{still:.7});return}
  add(spin?g:`Refit ${low(nm(f))}`,(spin?1.45:1.15)*q,cam,`${nm(f)}. ${spin?'Start it by hand so the threads do not cross.':'Push it in until it clicks.'}`,(u,S)=>{const r=ratchetAt(seg(u,.52,.90),M,-50*D,T),d=spin&&u>.52?r.d:0,x=S.f[k];x.tray=1-on(u,.08,.44);
   x.spin=f.sgn*(end+(spin?T*M-d:0));const oT=(f.type==='trim'?0:end?o1:0)+(spin?LEAD(f)*(T*M-d)/TAU:0);x.out=oT+(FREE(f)-oT)*(1-on(u,.40,spin?.52:.80));S.dish=f.cl;S.glow=u>.4?k:null;
   S.fing={i:k,vis:on(u,0,.08)*(1-on(u,.93,1)),a:f.sgn*(u<.52?50*D:-r.h),open:u<.08?1-on(u,0,.08):spin&&u>.52&&u<.9&&!r.fwd?.9:on(u,.90,.96),back:.05*on(u,.93,1)};S.turn=spin&&u>.52&&u<.90&&r.fwd?-1:0},{turn:k,still:.75})}
 const SN=14*D;                                                    // left for the torque wrench
 function snug(k,cam){const f=F[k],q=pace(f.i,f.n)*.9,s1=sOut(f),tw=f.type==='turn'&&f.fit.k==='ratchet',end=tw?SN:0;if(f.type!=='turn'&&f.type!=='driver')return;const dr=f.type==='driver',n0=2,sw=dr?110*D:f.fit.sw,h0=dr?55*D:f.fit.h+f.fit.sw;
  add(`Tighten ${low(nm(f))}`,1.6*q,cam,`${nm(f)}. Turn ${way(f,false)} until it is snug.${tw||dr?'':' '+f.tight}`,(u,S)=>{const n=on(u,0,.18),r=ratchetAt(seg(u,.20,.84),n0,0,sw),go=u<.2?0:r.d/(n0*sw),d=s1-(s1-end)*go,x=S.f[k];x.spin=f.sgn*d;x.out=LEAD(f)*d/TAU*(1-0*go);
   S.tool={k:dr?'driver':f.fit.k,i:k,reach:f.fit.reach,vis:n*(1-on(u,.87,1)),fwd:.08*(1-n)+.08*on(u,.87,1)+(f.fit.k==='wrench'&&u>.2&&u<.84&&!r.fwd?.010:0),h:dr?f.sgn*(h0-r.h):f.fit.h+f.sgn*(f.fit.sw-r.h),d:f.sgn*d,open:dr&&u>.2&&u<.84&&!r.fwd?.45:0};S.glow=k;S.arrow=-seg(u,.12,.2)*(1-seg(u,.80,.86))*f.sgn;S.turn=u>.20&&u<.84&&r.fwd?-1:0},{turn:k,still:.35})}
 function torque(k,cam){const f=F[k],q=pace(f.i,f.n);if(f.type!=='turn'||f.fit.k!=='ratchet')return;const w=f.tq||f.fit;
  add(`Torque ${low(nm(f))}`,1.7*q,cam,`${nm(f)}. Torque wrench. ${f.tight}`,(u,S)=>{const n=on(u,0,.20),p=on(u,.24,.74),c=u>.74&&u<.80?Math.sin((u-.74)/.06*Math.PI):0,d=SN*(1-p),x=S.f[k];x.spin=f.sgn*d;x.out=LEAD(f)*d/TAU;
   S.tool={k:'torque',i:k,reach:w.reach,vis:n*(1-on(u,.90,1)),fwd:.08*(1-n)+.08*on(u,.90,1),h:w.h+f.sgn*(d-1.4*D*c),d:f.sgn*d};S.glow=k;S.click=u>.74?1-seg(u,.80,.92):0;S.arrow=-seg(u,.12,.2)*(1-seg(u,.70,.76))*f.sgn;S.turn=u>.24&&u<.74?-1:0},{turn:k,still:.70})}

 /* ---- wheels: loosen on the ground, lift, take off, and the same back on. This is the look the owner approved ---- */
 function wheelOff(j){const p=X.parts[j],K=p.ks,n=K.length,c=s=>p.cams[s],fast=i=>i<2?1:.55,sk=X.text.socket,B=.5*TAU,L=.010,o0=.0006,N=i=>`Nut ${i+1} of ${n}`;
  add('Get ready',3.2,c('wide'),X.text.ready(p),(u,S)=>{S.chock=ss(seg(u,.1,.6))});
  K.forEach((k,i)=>{const a0=-30*D;add('Loosen '+low(N(i)),2.5*fast(i),c('close'),`${N(i)}. Breaker bar and ${sk}. Turn counterclockwise about half a turn. Tire still on the ground.`,(u,S)=>{const v=on(u,0,.20),z=on(u,.88,1),t=seg(u,.24,.86),a=t<.38?14*D*ss(t/.38):14*D+(B-14*D)*ss((t-.38)/.62);
    S.f[k].spin=a;S.f[k].out=o0*a/B;S.tool={k:'breaker',i:k,reach:.215,vis:v*(1-z),fwd:.12*(1-v)+.12*z,h:a0+a,d:a};S.glow=k;S.arrow=seg(u,.18,.26)*(1-seg(u,.80,.88));S.turn=u>.24&&u<.86?1:0},{turn:k,still:.40})});
  add('Lift the truck',5.6,c('lift'),X.text.up(p),(u,S)=>{S.jack=seg(u,.02,.28);S.raise=ss(seg(u,.28,.68));S.stand=ss(seg(u,.72,.96))});
  const SW=60*D,R=3,T=100*D,M=3;
  K.forEach((k,i)=>{const q=fast(i),g='Take out '+low(N(i));
   add(g,2.5*q,c('near'),`${N(i)}. Ratchet and ${sk}. Turn counterclockwise.`,(u,S)=>{const v=on(u,0,.17),z=on(u,.87,1),r=ratchetAt(seg(u,.20,.84),R,-18*D,SW),d=u<.20?0:r.d;S.f[k].spin=B+d;S.f[k].out=o0+L*d/TAU;S.tool={k:'ratchet',i:k,reach:.215,vis:v*(1-z),fwd:.12*(1-v)+.12*z,h:r.h,d:B+d};S.glow=k;S.arrow=seg(u,.16,.24)*(1-seg(u,.80,.88));S.turn=u>.20&&u<.84&&r.fwd?1:0},{turn:k,still:.28});
   const s1=B+SW*R,o1=o0+L*SW*R/TAU,s2=s1+T*M,o2=o1+L*1.3*T*M/TAU;
   add(g,1.7*q,c('near'),`${N(i)}. Spin it off with your fingers.`,(u,S)=>{const v=on(u,0,.18),r=ratchetAt(seg(u,.18,.94),M,-50*D,T),d=u<.18?0:r.d;S.f[k].spin=s1+d;S.f[k].out=o1+L*1.3*d/TAU;S.fing={i:k,vis:v,a:r.h,open:u<.18?1-on(u,.08,.18):(r.fwd?0:Math.sin(Math.PI*cl(((seg(u,.18,.94)*M)%1-.58)/.42))),back:.05*(1-v)};S.glow=k;S.turn=u>.18&&u<.94&&r.fwd?1:0},{turn:k,still:.30});
   add(g,1.25*q,c('tray'),`${N(i)}. Off the stud and into the tray.`,(u,S)=>{S.f[k].spin=s2;S.f[k].out=o2+(.034-o2)*on(u,0,.20);S.f[k].tray=on(u,.18,.84);S.fing={i:k,vis:1-on(u,.88,1),a:50*D*(1-on(u,.18,.6)),open:on(u,.82,.94),back:.05*on(u,.88,1)}},{still:.5})});
  add('Lift the wheel off',1.1,c('grab'),'Hold the tire low on both sides.',(u,S)=>{S.palms={j,vis:on(u,.05,.7),gap:.10*(1-on(u,.15,.9))}});
  add('Lift the wheel off',2.2,c('grab'),'Rock it gently and pull it straight off the studs. It is heavy, so bend your knees.',(u,S)=>{const w=seg(u,0,.45);S.palms={j,vis:1,gap:0};S.p[j].rock=1.6*D*Math.sin(w*Math.PI*4)*(1-w);S.p[j].out=.012*ss(w)+.33*on(u,.36,1)});
  add('Lift the wheel off',2.8,c('off'),'Set it down flat, out of the way.',(u,S)=>{const w=S.p[j];w.rock=0;w.aside=on(u,0,.62);w.lay=on(u,.40,.94);S.palms={j,vis:1-on(u,.88,1),gap:.06*on(u,.9,1)}})}
 function wheelOn(j){const p=X.parts[j],K=p.ks,n=K.length,c=s=>p.cams[s],fast=i=>i<2?1:.55,sk=X.text.socket,L=.010,N=i=>`Nut ${i+1} of ${n}`,T=100*D,M=3,s0=70*D;
  add('Put the wheel on',2.8,c('off'),'Pick the wheel up and line its holes up with the studs. It is heavy, so bend your knees.',(u,S)=>{const w=S.p[j];w.lay=1-on(u,.06,.55);w.aside=1-on(u,.38,1);S.palms={j,vis:on(u,0,.1),gap:.06*(1-on(u,0,.1))}});
  add('Put the wheel on',1.8,c('grab'),'Push it straight on until it sits flat against the hub.',(u,S)=>{S.p[j].out=.342*(1-on(u,0,.72));S.palms={j,vis:1-on(u,.86,1),gap:.08*on(u,.86,1)}});
  K.forEach((k,i)=>add('Start '+low(N(i)),2.1*fast(i),c('near'),`${N(i)}. Tapered end toward the wheel. Start it by hand and spin it on until it is finger tight.`,(u,S)=>{const r=ratchetAt(seg(u,.40,.92),M,-50*D,T),d=u<.40?0:r.d,x=S.f[k];x.tray=1-on(u,.06,.34);x.spin=s0+T*M-d;const o=L*1.3*(s0+T*M-d)/TAU;x.out=o+(.034-o)*(1-on(u,.30,.40));S.glow=u>.3?k:null;S.turn=u>.40&&u<.92&&r.fwd?-1:0;
    S.fing={i:k,vis:on(u,0,.06)*(1-on(u,.94,1)),a:u<.4?50*D:-r.h,open:u<.06?1:u>.4&&u<.92&&!r.fwd?.9:on(u,.92,.97),back:.05*on(u,.94,1)}},{turn:k,still:.7}));
  add('Lower the truck',5.0,c('lift'),X.text.down(p),(u,S)=>{S.stand=1-on(u,.05,.30);S.raise=1-on(u,.34,.74);S.jack=1-seg(u,.76,.98)});
  K.forEach((k,i)=>add('Snug '+low(N(i)),1.7*fast(i),c('close'),`${N(i)}. Ratchet and ${sk}. Snug it, ${X.text.order}.`,(u,S)=>{const v=on(u,0,.18),z=on(u,.87,1),r=ratchetAt(seg(u,.2,.84),1,0,55*D),d=s0-(u<.2?0:r.d);S.f[k].spin=d;S.f[k].out=L*1.3*d/TAU;S.tool={k:'ratchet',i:k,reach:.215,vis:v*(1-z),fwd:.12*(1-v)+.12*z,h:30*D-r.h,d};S.glow=k;S.arrow=-seg(u,.14,.22)*(1-seg(u,.72,.8));S.turn=u>.2&&u<.84&&r.fwd?-1:0},{turn:k,still:.35}));
  K.forEach((k,i)=>add('Torque '+low(N(i)),2.0*fast(i),c('close'),`${N(i)}. Torque wrench. ${F[k].tight}`,(u,S)=>{const v=on(u,0,.18),z=on(u,.90,1),q=on(u,.24,.74),c=u>.74&&u<.80?Math.sin((u-.74)/.06*Math.PI):0,d=15*D*(1-q);S.f[k].spin=d;S.f[k].out=L*1.3*d/TAU;S.tool={k:'torque',i:k,reach:.215,vis:v*(1-z),fwd:.12*(1-v)+.12*z,h:-14*D+d-1.4*D*c,d};S.click=u>.74?1-seg(u,.80,.92):0;S.glow=k;S.arrow=-seg(u,.14,.22)*(1-seg(u,.70,.76));S.turn=u>.24&&u<.74?-1:0},{turn:k,still:.70}));
  add('Lower the truck',1.6,c('wide'),'Take the chocks away.',(u,S)=>{S.chock=1-on(u,.1,.9)})}

 /* ---- one part ---- */
 const camOf=(p,k)=>p.fcam[F[k].cl],why=p=>p.warn?`<b class="aw">${p.warn}</b>`:'';
 function partOff(j){const p=X.parts[j];next(j);if(p.wheel){wheelOff(j);return}const c0=p.ks.length?camOf(p,p.ks[0]):p.cam;
  const said=p.ks.length>0,intro=dot(p.name)+' '+(said?p.how+' ':'')+why(p);if(p.warn||said)add(p.name,Math.max(1.3,.9+intro.length*.026),c0,intro,(u,S)=>{S.hi={j,k:Math.sin(Math.PI*seg(u,.1,.95))}},{still:.5});
  p.ks.forEach(k=>off(k,camOf(p,k)));
  if(p.stay)return acts(p.id,0);
  if(!p.mesh){add(p.name,.5,camOf(p,p.ks[p.ks.length-1]),'All out.',(u,S)=>{S.p[j].aside=ss(u)},{quiet:1});return}
  if(p.spin)add(`Unscrew: ${p.name}`,3.4,p.cam,dot(p.how||'Turn it counterclockwise'),(u,S)=>{const r=ratchetAt(seg(u,.14,.92),4,-45*D,95*D),d=u<.14?0:r.d;S.p[j].spin=d;S.p[j].out=.006*d/TAU;S.grab={j,vis:on(u,0,.12),h:r.h,open:u>.14&&u<.92&&!r.fwd?1:0}},{still:.4});
  const o0=p.spin?.006*380*D/TAU:0,d=p.small?2.0:3.0,how=p.big?'<b class="aw">Big or heavy part. Use a jack, a hoist or a helper.</b> ':'';
  add(`Remove: ${p.name}`,said||p.spin?d:Math.max(d,1.2+p.how.length*.026),p.cam,how+(p.off||(p.spin?'Take it off.':said?'It comes free now.':dot(p.how||'Lift it out'))),(u,S)=>{const q=S.p[j],w=seg(u,.14,.32);S.grab={j,vis:p.big?0:on(u,.02,.14)*(1-on(u,.90,.98)),tool:p.pliers};q.rock=(p.spin?0:p.big?.3:1)*1.3*D*Math.sin(w*Math.PI*4)*(w<1?1-w:0);q.out=o0+(p.dist-o0)*on(u,.28,.62);q.aside=on(u,.66,.98)},{still:.5});acts(p.id,0)}
 function acts(id,ph){(X.acts||[]).filter(a=>a.at===id&&a.ph===ph).forEach(a=>add(a.g,a.dur||6,X.actCam[id]||X.cam0,a.text,(u,S)=>{const f=on(u,.04,.16)*(1-on(u,.86,.98));if(a.kind==='drain'){S.pan=1;S.flow={k:'drain',s:f};S.oil=ss(seg(u,.08,.95))}if(a.kind==='pour'){S.flow={k:'pour',s:f,v:on(u,0,.1)*(1-on(u,.92,1))}}if(a.kind==='pan')S.pan=a.ph?1-u:u},{still:.5}))}
 function partOn(j){const p=X.parts[j];next(j);if(p.wheel){wheelOn(j);return}acts(p.id,1);const o0=p.spin?.006*380*D/TAU:0;
  if(p.mesh&&!p.stay)add(`Refit: ${p.name}`,p.small?1.9:2.6,p.cam,(p.big?'<b class="aw">Big or heavy part. Use a jack, a hoist or a helper.</b> ':'')+(p.back||`Put it back in place: ${p.name[0].toLowerCase()===p.name[0]||/^[A-Z][A-Z\/]/.test(p.name)?p.name:low(p.name)}.`),(u,S)=>{const q=S.p[j];q.aside=1-on(u,0,.36);q.out=o0+(p.dist-o0)*(1-on(u,.40,.84));S.grab={j,vis:p.big?0:on(u,.08,.2)*(1-on(u,.88,1)),tool:p.pliers}},{still:.6});
  else if(!p.stay)add(`Refit: ${p.name}`,.5,camOf(p,p.ks[0]),`${p.name}.`,(u,S)=>{S.p[j].aside=1-ss(u)},{quiet:1});
  if(p.spin)add(`Screw on: ${p.name}`,3.2,p.cam,dot(p.on||'Turn it clockwise by hand until it is snug'),(u,S)=>{const r=ratchetAt(seg(u,.06,.86),4,-45*D,95*D),d=380*D-(u<.06?0:r.d);S.p[j].spin=d;S.p[j].out=.006*d/TAU;S.grab={j,vis:1-on(u,.88,1),h:-r.h,open:u>.06&&u<.86&&!r.fwd?1:0}},{still:.4});
  const K=p.back_||p.ks;K.forEach(k=>start(k,camOf(p,k)));K.forEach(k=>snug(k,camOf(p,k)));K.forEach(k=>torque(k,camOf(p,k)))}

 if(!X.parts[0].wheel)add('Get ready',X.text.prep.length>120?6:4,X.cam0,X.text.prep,()=>{});
 X.parts.forEach((p,j)=>partOff(j));cur=-1;part0=true;
 add('Halfway',4.5,X.camEnd,X.text.middle,()=>{},{half:1});phase=1;
 for(let j=X.parts.length-1;j>=0;j--)partOn(j);cur=-1;part0=true;
 add('Done',4,X.parts[0].wheel?X.parts[0].cams.wide:X.cam0,X.text.done,()=>{});
 let t=0;steps.forEach(s=>{s.t0=t;t+=s.dur});return{steps,total:t,nF:F.length,nP:X.parts.length,snap:[]}}

const live=S=>{S.tool=S.fing=S.palms=S.grab=S.hi=S.glow=S.dish=S.flow=null;S.arrow=S.turn=S.click=0;return S};
const base=(n,m)=>live({f:Array.from({length:n},()=>({spin:0,out:0,tray:0})),p:Array.from({length:m},()=>({out:0,rock:0,aside:0,lay:0,spin:0})),raise:0,stand:0,chock:0,jack:0,pan:0,oil:0});
const copy=S=>live({f:S.f.map(x=>({...x})),p:S.p.map(x=>({...x})),raise:S.raise,stand:S.stand,chock:S.chock,jack:S.jack,pan:S.pan,oil:S.oil});
/* the finished state of every step is kept, so any moment costs one step of work */
function at(T,t){t=cl(t,0,T.total);const st=T.steps;let i=0,j=st.length-1;while(i<j){const m=(i+j+1)>>1;if(st[m].t0<=t)i=m;else j=m-1}
 for(let k=T.snap.length;k<=i;k++){const S=k?copy(T.snap[k-1]):base(T.nF,T.nP);if(k)st[k-1].fn(1,S);T.snap[k]=live(S)}
 const s=st[i],S=copy(T.snap[i]);S.i=i;S.u=cl((t-s.t0)/s.dur);s.fn(S.u,S);S.step=s;const p=st[Math.max(0,i-1)].cam;S.cam=[p,s.cam,p===s.cam?1:ss((t-s.t0)/Math.min(1.1,s.dur*.55))];return S}
window.ANIM_TIMELINE={compile,at,ratchetAt,ss,seg,cl};
})();
