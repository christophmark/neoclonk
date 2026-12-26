/* Touch-only movement policy and mode switching. All inputs use original synchronized controls. */
'use strict';
NeoclonkTouch.movement = function({pad,canvas,input,read,enabled,focus=()=>{},changed=()=>{}}) {
 const storageKey='neoclonk.touch.movement-mode';
 let mode='tap';
 try{
  const saved=localStorage.getItem(storageKey);
  if(saved==='swipe')mode='twohand';
  else if(['tap','hold','twohand'].includes(saved))mode=saved;
  else if(localStorage.getItem('neoclonk.touch.hold-movement')==='1')mode='hold';
 }catch{}
 let hold=mode==='hold';
 const bar=document.createElement('div');bar.id='touch-movement-mode';bar.role='radiogroup';bar.setAttribute('aria-label','Movement mode');
 const choices=[['tap','Tap'],['hold','Hold'],['twohand','2-Hand']];
 const options=choices.map(([value,title])=>{
  const label=document.createElement('label'),radio=document.createElement('input'),text=document.createElement('span');
  radio.type='radio';radio.name='touch-movement-mode';radio.value=value;radio.checked=mode===value;
  text.textContent=title;label.append(radio,text);bar.append(label);return radio;
 });
 pad.prepend(bar);
 const twoHand=canvas&&NeoclonkTouch.twoHand?NeoclonkTouch.twoHand({canvas,pad,input,read,enabled:()=>enabled()&&mode==='twohand',focus,changed}):null;
 const pointers=new Map();let current=null;
 const horizontal=code=>code==='KeyZ'||code==='KeyY'||code==='KeyC';
 const snapshot=()=>enabled()?read():null;
 const context=(info=snapshot())=>info&&info.cursor&&!info.menu?`${info.player}:${info.cursor}`:null;
 const pulse=code=>{input(code,true);input(code,false);};
 const repaint=()=>{
  bar.dataset.mode=mode;pad.dataset.mode=mode;document.body.dataset.touchMode=mode;
  for(const option of options)option.checked=option.value===mode;
  twoHand?.sync();
 };
 repaint();
 // Absorb taps in the gaps/padding of the classic pad so missed touches never reach the map.
 for(const name of ['pointerdown','pointermove','pointerup','pointercancel','touchstart','touchmove','touchend','touchcancel','mousedown','mouseup','click']){
  pad.addEventListener(name,event=>{
   if(mode==='twohand')return;
   if(!event.target.closest('button,input,label')){event.preventDefault();event.stopPropagation();}
  },{passive:false});
 }
 pad.addEventListener('contextmenu',event=>event.preventDefault());
 // Digging directions steer the original digging angle, rather than starting
 // a held run. Stop/Down would end digging, so leave it to the explicit X key.
 function stop(owner,steering=false){const info=snapshot();if(owner&&context(info)===owner&&!steering&&!info.digging){pulse('KeyX');return true;}return false;}
 function end(id,allowStop=true){
  const item=pointers.get(id);if(!item)return false;pointers.delete(id);
  if(![...pointers.values()].some(p=>p.code===item.code)){input(item.code,false);item.button.classList.remove('active');}
  if(current!==id)return false;
  current=null;
  const info=snapshot();
  if(!hold||!allowStop||!item.owner||context(info)!==item.owner||item.steering||info.digging)return false;
  const remaining=[...pointers.entries()].reverse().find(([,p])=>horizontal(p.code)&&p.owner===item.owner);
  if(remaining){current=remaining[0];if(remaining[1].code!==item.code){input(remaining[1].code,false);input(remaining[1].code,true);}return false;}
  return stop(item.owner);
 }
 function releaseAll(allowStop=true){
  twoHand?.releaseAll();
  const item=pointers.get(current);current=null;
  for(const [id]of pointers)end(id,false);
  return hold&&allowStop?stop(item?.owner,item?.steering):false;
 }
 function release(code){for(const [id,p]of pointers)if(p.code===code)end(id,false);input(code,false);}
 function bind(button){
  button.addEventListener('pointerdown',event=>{
   event.preventDefault();event.stopPropagation();if(!enabled())return;focus();
   try{button.setPointerCapture(event.pointerId);}catch{}
   const code=button.dataset.code,info=snapshot(),owner=context(info),previous=pointers.get(current)?.code,sameHeld=[...pointers.values()].some(p=>p.code===code);
   pointers.set(event.pointerId,{code,owner,button,steering:!!info?.digging});button.classList.add('active');
   // Switching direction must work even if another finger still holds the key.
   if(horizontal(code)){current=event.pointerId;if(sameHeld&&previous===code)return;if(sameHeld)input(code,false);}
   else if(code==='KeyX')current=null; // An explicit Stop must not be doubled on release.
   input(code,true);
  });
  const finish=event=>{event.preventDefault();event.stopPropagation();end(event.pointerId);};
  for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,finish);
  button.addEventListener('contextmenu',event=>event.preventDefault());
 }
 for(const option of options)option.addEventListener('change',()=>{
  if(!option.checked)return;
  const stopped=releaseAll();mode=option.value;hold=mode==='hold';
  if(hold&&!stopped)stop(context());
  try{localStorage.setItem(storageKey,mode);}catch{}
  repaint();changed();
 });
 const getLayout=containerRect=>mode==='twohand'&&twoHand?twoHand.getMetrics(containerRect):{split:false,leftEdge:0,rightEdge:0,topY:0};
 const sync=()=>{twoHand?.sync();};
 return {bind,release,releaseAll,getLayout,sync,get hold(){return hold;},get mode(){return mode;}};
};
