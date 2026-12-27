/* Surface grain for metal, rubber, trim and cloth, plus the New / Used look. All worked out in the shader, so there are no image files.
   Used is only a look. It says nothing about the condition of a real truck. */
window.SURF=(()=>{
 const used={value:0};
 // kind: [grain per metre, grain height in metres, roughness change, rusts in Used 0..1]
 const K={cast:[850,.00016,.10,.12],cast2:[850,.00016,.10,.12],iron:[700,.00020,.10,.9],alloy:[0,0,.06,0],steel:[0,0,.12,.55],zinc:[0,0,.12,.40],mach:[0,0,.08,.1],exh:[500,.00005,.18,.75],frame:[500,.00004,.12,.55],black:[600,.00002,.08,.10],
  rubber:[800,.00005,.10,0],plast:[900,.00005,.08,0],plast2:[950,.00009,.06,0],plast3:[950,.00009,.06,0],plastic:[900,.00004,.06,0],leather:[650,.00012,.08,0],cloth:[1,.00022,0,0],carpet:[420,.0008,0,0],bedliner:[700,.00012,.08,.05],paint:[0,0,.015,0],chrome:[0,0,.02,0],trim:[900,.00006,.05,0],fabric:[1,.0002,0,0],lining:[600,.0002,.05,.1]};
 const HEAD=`varying vec3 vOP;varying float vUp;uniform float uUsed;
 float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
 float n3(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
 float fb(vec3 p){return n3(p)*.55+n3(p*2.3+7.)*.3+n3(p*5.1+3.)*.15;}`;
 function wrap(m,kind){const k=K[kind];if(!k)return m;const weave=k[0]===1,g=x=>Number(x).toFixed(6);
  m.onBeforeCompile=s=>{s.uniforms.uUsed=used;
   s.vertexShader=s.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vOP;varying float vUp;').replace('#include <begin_vertex>','#include <begin_vertex>\nvOP=position;vec3 upN=objectNormal;\n#ifdef USE_INSTANCING\nvOP=(instanceMatrix*vec4(position,1.)).xyz;upN=mat3(instanceMatrix)*upN;\n#endif\nvUp=normalize(mat3(modelMatrix)*upN).y;');
   let f=s.fragmentShader.replace('#include <common>','#include <common>\n'+HEAD);
   f=f.replace('#include <color_fragment>',`#include <color_fragment>
 float sBig=fb(vOP*22.),sDust=0.,sRust=0.;
 if(uUsed>.5){sDust=smoothstep(.0,.95,vUp)*(.25+.55*sBig)*.62+.10*sBig;sRust=smoothstep(.46,.86,fb(vOP*31.+11.)*.8+n3(vOP*170.)*.2)*${g(k[3])};
  diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.20,.17,.13),sDust);diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.17,.065,.025),vec3(.30,.13,.045),n3(vOP*240.)),sRust);}`);
   f=f.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
 roughnessFactor=clamp(roughnessFactor+(sBig-.5)*${g(k[2]*2)}+sDust*.35+sRust*.5,.02,1.);`);
   f=f.replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\n metalnessFactor*=1.-max(sDust*.7,sRust*.85);');
   if(k[1])f=f.replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
 {vec3 gp=vOP*${g(weave?2600:k[0])};float gw=max(length(dFdx(gp)),length(dFdy(gp))),ga=${g(k[1])}*(1.-smoothstep(${weave?'1.2,2.8':'.35,1.1'},gw));
 if(ga>0.){float gh=${weave?'sin(gp.x+gp.z*.0)*sin(gp.y+gp.z)':'fb(gp)'}*ga;vec3 px=dFdx(-vViewPosition),py=dFdy(-vViewPosition);vec3 r1=cross(py,normal),r2=cross(normal,px);float dt=dot(px,r1)*(gl_FrontFacing?1.:-1.);vec3 gr=sign(dt)*(dFdx(gh)*r1+dFdy(gh)*r2);normal=normalize(abs(dt)*normal-gr);}}`);
   s.fragmentShader=f};
  m.customProgramCacheKey=()=>'surf-'+kind;const c=m.clone;m.clone=function(){return wrap(c.call(this),kind)};return m}
 return {wrapAll:M=>{for(const k in M)wrap(M[k],k)},used}})();