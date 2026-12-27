/* Unpacks a model packed by truck/glbpack.py and shows progress. Works from disk, no server. */
window.LOADGLB=async function(t,done,view){
 const n=document.createElement('div');n.id='loading';n.setAttribute('role','status');n.innerHTML='<b>Loading the model</b><i></i>';view.append(n);const bar=p=>n.lastChild.style.setProperty('--p',p+'%'),pause=()=>new Promise(r=>setTimeout(r));
 try{bar(10);await pause();const z=t.startsWith('Z:');let b=Uint8Array.from(atob(z?t.slice(2):t),c=>c.charCodeAt(0));bar(40);await pause();
  if(z){if(!window.DecompressionStream)throw new Error('This browser is too old to open the model. Please update it, or use Chrome or Edge.');
   const s=new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()),q=s.length/4;b=new Uint8Array(s.length);for(let k=0;k<4;k++)for(let i=0,o=k*q;i<q;i++)b[i*4+k]=s[o+i]}
  bar(75);await pause();new THREE.GLTFLoader().parse(b.buffer,'',g=>{done(g);n.remove()},e=>{throw e})}
 catch(e){console.error(e);n.innerHTML='<b>The model did not open</b><p></p>';n.querySelector('p').textContent=e.message}};