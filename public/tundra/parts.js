/* Part data for the driver's door.
   out  : direction the part comes off, in truck axes [x back, y into cabin, z up]
   dist : metres it travels      needs : parts that must be off first
   shape: 'photo' | 'estimated'  (nothing is 'measured' until someone measures the real truck)
   pn   : numbers listed for the 2006 Tundra by toyotapartsdeal.com. Several depend on trim, so check by VIN before buying.
   Order comes from a 2001 Tundra door write-up up to the trim panel; everything behind it is worked out from the model. */
window.SOURCES = {
  reg: ['1A Auto, window regulator, 2000 to 2006 Tundra', 'https://www.1aauto.com/how-to-replace-window-regulator-2000-2006-toyota-tundra/video/61648'],
  mir: ['iFixit, mirror, 2006 Tundra', 'https://www.ifixit.com/Guide/2006+Toyota+Tundra+Side+Mirror+Replacement/146003'],
  tpd:  ['ToyotaPartsDeal, 2006 Tundra listings', 'https://toyotapartsdeal.com/oem-2006-toyota-tundra-door_lock.html'],
  om:   ['2006 owner\'s manual, pages 20, 21, 35 and 471', '../manuals/2006-owners-manual.pdf#page=32'],
  blog: ['2001 Tundra door panel removal write-up', 'https://way-tow-car.blogspot.com/2015/03/remove-2001-toyota-tundra-door-panel.html'],
};
window.PARTS = {
  bezel_screw:    {name:'Handle bezel screw', out:[0,1,0], dist:.22, needs:[], tool:'Phillips screwdriver', src:['blog'], how:'One Phillips screw holds the bezel to the panel.'},
  handle_bezel:   {name:'Inside handle bezel', out:[0,1,0], dist:.30, needs:['bezel_screw'], tool:'Trim tool', src:['blog'], how:'Pull the handle as if opening the door, then pry the bezel off around it.'},
  switch_bank:    {name:'Window and lock switches', out:[0,.6,1], dist:.24, needs:[], tool:'Trim tool', src:['blog','om'], how:'Front to back: mirror control, door lock and window lock, then the two window switches. Pry the bank up and unplug the wiring underneath.'},
  courtesy_screws:{name:'Courtesy light screws', out:[0,1,0], dist:.20, needs:[], tool:'Phillips screwdriver', src:['blog'], how:'The write-up does not give the number of screws. Two are shown.'},
  courtesy_light: {name:'Courtesy light', out:[0,1,0], dist:.26, needs:['courtesy_screws'], tool:'By hand', src:['blog','om'], how:'Pull the light out and unplug it. Bulb: number 194, 3.4 W.'},
  tweeter_cover:  {name:'Tweeter cover', out:[0,1,0], dist:.34, needs:[], tool:'Phillips screwdriver', src:['blog'], how:'Held by screws, which are not modelled yet.'},
  tweeter_screws: {name:'Tweeter screws (3)', out:[0,1,0], dist:.27, needs:['tweeter_cover'], tool:'Phillips screwdriver', src:['blog'], how:'Three Phillips screws.'},
  tweeter:        {name:'Tweeter', out:[0,1,0], dist:.20, needs:['tweeter_screws'], tool:'By hand', src:['blog'], how:'Pull it out and unplug it.'},
  screw_covers:   {name:'Upper screw covers', out:[0,1,0], dist:.26, needs:[], tool:'Small flat-blade screwdriver', src:['blog'], how:'Pry the round covers out of the top corners of the panel.'},
  upper_screws:   {name:'Upper panel screws (2)', out:[0,1,0], dist:.20, needs:['screw_covers'], tool:'Phillips screwdriver', src:['blog'], how:'Two Phillips screws sit under the covers.'},
  trim_panel:     {name:'Door trim panel', out:[0,1,.12], dist:.62, needs:['handle_bezel','switch_bank','courtesy_light','tweeter','upper_screws'], tool:'Trim tool', src:['blog'], how:'Release the clips along the bottom edge, then lift the panel up and off. The number of clips is estimated.'},
  inside_handle:  {name:'Inside door handle', out:[0,1,0], dist:.40, needs:['trim_panel'], tool:'Phillips screwdriver', src:['om'], how:'Pull lever and lock knob. Push the knob forward to lock. Unhook both cables from the back.'},
  vapour_barrier: {name:'Vapour barrier', out:[0,1,0], dist:.48, needs:['trim_panel','inside_handle','speaker'], tool:'By hand', how:'Peel slowly so it can be reused. It keeps rainwater out of the cabin.'},
  speaker:        {name:'Door speaker', out:[0,1,0], dist:.34, needs:['trim_panel'], tool:'10 mm socket', src:['reg'], how:'Three 10 mm bolts, from a guide for 2000 to 2006 trucks. Unplug it as you lift it out.'},
  harness:        {name:'Door wiring harness', out:[0,1,0], dist:.38, needs:['vapour_barrier'], tool:'By hand', how:'Unplug each connector and release the clips. Routing is estimated.'},
  cable_latch:    {name:'Inside handle cable', pn:['69720-0C010'], out:[0,1,0], dist:.30, needs:['vapour_barrier','harness'], tool:'By hand', src:['tpd'], how:'Runs from the inside handle to the latch.'},
  cable_lock:     {name:'Inside lock cable', pn:['69760-0C010','69760-0C020'], out:[0,1,-.25], dist:.30, needs:['vapour_barrier','harness'], tool:'By hand', src:['tpd'], how:'Runs from the lock knob to the latch.'},
  belt_inner:     {name:'Inner glass weatherstrip', pn:['68172-0C010','68172-0C020'], out:[0,.5,1], dist:.26, needs:['trim_panel'], tool:'Trim tool', src:['tpd'], how:'Pulls up off the top edge of the door.'},
  belt_outer:     {name:'Outer glass weatherstrip', pn:['68210-0C010'], out:[0,-1,.6], dist:.26, needs:[], tool:'Trim tool', src:['tpd'], how:'Protect the paint with tape before prying.'},
  run_channel:    {name:'Glass run channel', out:[0,.35,1], dist:.50, needs:['glass'], tool:'By hand', how:'Guides the glass as it moves. Shape is estimated.'},
  glass:          {name:'Door glass', out:[0,-.1,1], dist:.72, needs:['trim_panel','vapour_barrier','belt_inner','belt_outer'], tool:'10 mm socket', src:['reg'], warn:'Hold the glass before you loosen it. It can drop and shatter.', how:'Two 10 mm bolts hold the glass to the lift rail. Lower the window until you can reach them through the holes, then lift the glass out.'},
  reg_rail:       {name:'Regulator lift rail', out:[0,1,0], dist:.52, needs:['vapour_barrier','harness','cable_latch','cable_lock','glass'], tool:'Socket set', how:'Carries the bottom edge of the glass.'},
  reg_arm_a:      {name:'Regulator main arm', out:[0,1,0], dist:.46, needs:['reg_rail'], tool:'Socket set', how:'On the real truck the arms probably come out as one unit with the base.'},
  reg_arm_b:      {name:'Regulator cross arm', out:[0,1,0], dist:.40, needs:['reg_rail'], tool:'Socket set', how:'On the real truck the arms probably come out as one unit with the base.'},
  regulator:      {name:'Window regulator base', out:[0,1,0], dist:.34, needs:['reg_arm_a','reg_arm_b'], tool:'10 mm socket', src:['reg'], how:'Seven 10 mm bolts, from a guide for 2000 to 2006 trucks. Their exact positions are estimated. An X-arm type is shown.'},
  window_motor:   {name:'Window motor', out:[0,1,-.2], dist:.30, needs:['regulator'], tool:'Torx T25 driver', src:['reg'], warn:'A regulator can hold spring tension. Secure the arms before removing the motor.', how:'Three Torx T25 screws hold it to the regulator, from a guide for 2000 to 2006 trucks.'},
  latch:          {name:'Door latch and lock', pn:['69040-0C020','69040-0C010','69304-0C010','69320-0C010'], out:[0,1,0], dist:.36, needs:['vapour_barrier','harness','cable_latch','cable_lock'], tool:'Screwdriver', src:['tpd'], how:'Three screws at the rear edge of the door (number estimated). Four assemblies are listed, so match yours by VIN.'},
  lock_cylinder:  {name:'Key lock cylinder', pn:['69052-34030','69052-34040'], out:[0,-1,0], dist:.22, needs:['trim_panel','vapour_barrier'], tool:'By hand', src:['tpd','om'], how:'The keyhole is at the rear end of the outside handle. Turn the key forward to lock.'},
  outer_handle:   {name:'Outside door handle', pn:['69220-34030','69220-34040-C1','69220-34050-B1'], out:[0,-1,0], dist:.28, needs:['trim_panel','vapour_barrier'], tool:'Socket set', src:['tpd'], how:'The last letters of the number are the colour. Silver is B1.'},
  mirror:         {name:'Outside mirror', out:[0,-1,0], dist:.30, needs:['tweeter'], tool:'10 mm socket', src:['mir'], how:'Three 10 mm bolts behind the small corner cover. Hold the mirror while you take out the last one. Shape is estimated.'},
  side_moulding:  {name:'Body side moulding', pn:['75732-0C010','75732-0C040-B2'], out:[0,-1,0], dist:.26, needs:[], tool:'By hand', src:['tpd'], how:'Outside protective strip. How it is attached is not confirmed.'},
  weatherstrip:   {name:'Door weatherstrip', pn:['67862-0C020'], out:[0,1,0], dist:.80, needs:[], tool:'Trim tool', src:['tpd'], how:'Seals the door to the body.'},
  door_check:     {name:'Door check strap', pn:['68620-0C011'], out:[-1,0,0], dist:.20, needs:['trim_panel'], tool:'Socket set', src:['tpd'], how:'Stops the door from opening too far.'},
  hinge_upper:    {name:'Upper hinge', pn:['68720-0C010'], out:[-1,0,0], dist:.18, needs:[], tool:'Socket set', src:['tpd'], warn:'The hinges carry the whole door. Support it, and get a helper.', how:'Mark the hinge position first so the door lines up again.'},
  hinge_lower:    {name:'Lower hinge', out:[-1,0,0], dist:.18, needs:[], tool:'Socket set', warn:'The hinges carry the whole door. Support it, and get a helper.', how:'Mark the hinge position first so the door lines up again.'},
  shell:          {name:'Door shell', fixed:true, how:'The outer skin, inner panel and window frame. Everything else bolts to this.'},
};
window.JOBS = [
  {id:'panel', name:'Remove the door panel', target:['trim_panel'], note:'Order follows a write-up for a 2001 Tundra. It should be close for 2006, but has not been checked against the service manual.',
   prep:'Lower risk of marks: wrap the pry tool in tape.'},
  {id:'speaker', name:'Get to the door speaker', target:['speaker'], note:'Bolt count is from a guide for 2000 to 2006 trucks. Speaker size is not confirmed.', prep:'Switch the ignition off.'},
  {id:'latch', name:'Get to the door latch', target:['latch'], note:'Steps behind the panel are worked out from the model, not from a service manual.', prep:'Close the window fully and switch the ignition off.'},
  {id:'motor', name:'Get to the window motor', target:['window_motor'], note:'Steps behind the panel are worked out from the model, not from a service manual.', prep:'Switch the ignition off. Wear gloves, because the metal edges inside a door are sharp.'},
];
window.MODEL = {title:"2006 Tundra Access Cab, driver's door", intro:'Click a part to see what it is and take it off. Double-click removes it straight away. Hold Shift and drag to move a part by hand.',
  basis:"The handles and switch layout follow the 2006 owner's manual. Everything else is estimated until the real door is measured. Use this to see how things fit together, not to take measurements.",
  center:[.52,.06,.53], boomCenter:[.5,.72,.62], floor:-.06, xray:['shell','trim_panel'], views:[['Cabin side',[-.45,2.65,1.15]],['Outside',[-.65,-2.7,1.1]]], boom:[-4.2,2.9,1.9]};
