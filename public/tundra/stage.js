/* Studio backdrop, floor and soft contact shadow. Drawn by code, no image files. */
window.STAGE=function(scene,R,MO,SZ){
 const can=(w,h,f)=>{const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'));const t=new THREE.CanvasTexture(c);t.encoding=THREE.sRGBEncoding;return t};
 scene.background=can(1024,640,g=>{const a=g.createRadialGradient(512,350,40,512,330,640);a.addColorStop(0,'#59636b');a.addColorStop(.45,'#3a4248');a.addColorStop(1,'#1f2428');g.fillStyle=a;g.fillRect(0,0,1024,640);const d=g.getImageData(0,0,1024,640);for(let i=0;i<d.data.length;i+=4){const n=(Math.random()-.5)*2.4;d.data[i]+=n;d.data[i+1]+=n;d.data[i+2]+=n}g.putImageData(d,0,0)});
 const x=MO.size?MO.center[0]:0,z=MO.size?-MO.center[1]:0,S=2.6*SZ,H=.9*SZ,N=512,o={depthTest:false,depthWrite:false};
 const A=new THREE.WebGLRenderTarget(N,N),B=new THREE.WebGLRenderTarget(N,N);
 const cam=new THREE.OrthographicCamera(-S/2,S/2,S/2,-S/2,0,H);cam.position.set(x,MO.floor,z);cam.rotation.x=Math.PI/2;cam.updateMatrixWorld();
 const dm=new THREE.MeshDepthMaterial({side:2});dm.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );','gl_FragColor = vec4( vec3(0.0), pow(1.0-fragCoordZ,1.6) );')};
 const VS='varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}',FS='uniform sampler2D t;uniform vec2 d;varying vec2 u;void main(){vec4 c=vec4(0.);float s=0.;for(int i=-6;i<=6;i++){float w=exp(-float(i*i)/14.);c+=texture2D(t,u+d*float(i))*w;s+=w;}gl_FragColor=c/s;}';
 const bm=new THREE.ShaderMaterial({uniforms:{t:{value:null},d:{value:new THREE.Vector2()}},vertexShader:VS,fragmentShader:FS,...o}),qs=new THREE.Scene(),q=new THREE.Mesh(new THREE.PlaneGeometry(2,2),bm),qc=new THREE.Camera();q.frustumCulled=false;qs.add(q);
 const pl=new THREE.Mesh(new THREE.PlaneGeometry(S,S),new THREE.MeshBasicMaterial({map:A.texture,transparent:true,opacity:.85,depthWrite:false,toneMapped:false}));pl.rotation.x=-Math.PI/2;pl.scale.y=-1;pl.position.set(x,MO.floor+.0005*SZ,z);pl.renderOrder=-2;scene.add(pl);
 let sig='',at=0;
 return (key,t)=>{if(key===sig||t-at<120)return;sig=key;at=t;const bg=scene.background,sh=R.shadowMap.autoUpdate,al=R.getClearAlpha(),cc=R.getClearColor(new THREE.Color()).clone(),hide=[];
  scene.traverse(m=>{if(m.visible&&(m.userData.noShade||m.isMesh&&m.material&&(m.material.isShadowMaterial||m.material.opacity<.3))){m.visible=false;hide.push(m)}});pl.visible=false;
  scene.background=null;scene.overrideMaterial=dm;R.shadowMap.autoUpdate=false;R.setClearColor(0,0);R.setRenderTarget(A);R.clear();R.render(scene,cam);scene.overrideMaterial=null;
  for(const r of [1.6,.8]){bm.uniforms.t.value=A.texture;bm.uniforms.d.value.set(r/N,0);R.setRenderTarget(B);R.clear();R.render(qs,qc);bm.uniforms.t.value=B.texture;bm.uniforms.d.value.set(0,r/N);R.setRenderTarget(A);R.clear();R.render(qs,qc)}
  R.setRenderTarget(null);R.setClearColor(cc,al);R.shadowMap.autoUpdate=sh;scene.background=bg;pl.visible=true;hide.forEach(m=>m.visible=true)}};