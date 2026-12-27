/* Things that swing: hood, doors, tailgate, glove box. Truck frame: front -x, driver's side -y, up +z.
   at = a point on the hinge line, ax = its direction, deg = how far it opens (estimated), carry = parts fixed to it,
   access: opening it is enough to get at what is behind, so nothing asks you to take it off.
   links: stays drawn between a fixed point and a point on the moving part. hide = the resting copy of those stays. */
window.HINGES=(()=>{
 const door=s=>({at:[.565,s*.90,1],ax:[0,0,1],deg:s*58,access:true,name:'door'}),l=s=>s<0?'_l':'_r';
 const acc=s=>({at:[2.172,s*.88,1],ax:[0,0,1],deg:-s*78,access:true,name:'door',first:'door'+l(s),carry:['access_trim','access_grip','access_latch','access_handle','access_molding'].map(x=>x+l(s))});
 const body={hood:{at:[.42,0,1.165],ax:[0,1,0],deg:46,access:true,name:'hood',hide:['hood_struts'],links:[-1,1].map(s=>[[.10,s*.70,.93],[-.05,s*.70,1.09],.006])},
  door_l:{...door(-1),carry:['molding_l','mirror_l']},door_r:{...door(1),carry:['molding_r','mirror_r']},access_l:acc(-1),access_r:acc(1),
  tailgate:{at:[4.447,0,.725],ax:[0,1,0],deg:90,access:false,name:'tailgate',carry:['tg_handle','tg_latch'],hide:['tg_cables'],links:[-1,1].map(s=>[[4.40,s*.765,1.17],[4.435,s*.752,1.13],.0035])}};
 return {body,truck:body,dash:{glovebox:{at:[.93,.43,.792],ax:[0,1,0],deg:62,access:false,name:'glove box'}}}})();