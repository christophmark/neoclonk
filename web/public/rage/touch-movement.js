/* Touch-only movement policy (Tap / Hold) and Wide full-width layout toggle.
   All inputs use original synchronized controls. */
'use strict';
NeoclonkTouch.movement = function({pad,input,read,enabled,focus=()=>{},changed=()=>{}}) {
 const modeKey='neoclonk.touch.movement-mode', wideKey='neoclonk.touch.wide-pad';
 let mode='tap', wide=false;
 try{
  const saved=localStorage.getItem(modeKey);
  if(saved==='tap'||saved==='hold')mode=saved;
  else if(saved==='swipe'||saved==='twohand')mode='tap';
  else if(localStorage.getItem('neoclonk.touch.hold-movement')==='1')mode='hold';
  wide=localStorage.getItem(wideKey)==='1';
 }catch{}
 let hold=mode==='hold';

 const bar=document.createElement('div');bar.id='touch-movement-mode';
 const radios=document.createElement('div');radios.className='mode-radios';radios.role='radiogroup';radios.setAttribute('aria-label','Movement mode');
 const options=['tap','hold'].map(value=>{
  const label=document.createElement('label'),radio=document.createElement('input'),text=document.createElement('span');
  radio.type='radio';radio.name='touch-movement-mode';radio.value=value;radio.checked=mode===value;
  text.textContent=value[0].toUpperCase()+value.slice(1);label.append(radio,text);radios.append(label);return radio;
 });
 const wideLabel=document.createElement('label');wideLabel.className='wide-toggle';
 const wideInput=document.createElement('input');wideInput.type='checkbox';wideInput.checked=wide;wideInput.setAttribute('aria-label','Wide buttons');
 const wideText=document.createElement('span');wideText.textContent='Wide';
 wideLabel.append(wideInput,wideText);
 bar.append(radios,wideLabel);
 pad.prepend(bar);

 const pointers=new Map();let current=null;
 const horizontal=code=>code==='KeyZ'||code==='KeyY'||code==='KeyC';
 const snapshot=()=>enabled()?read():null;
 const context=(info=snapshot())=>info&&info.cursor&&!info.menu?`${info.player}:${info.cursor}`:null;
 const pulse=code=>{input(code,true);input(code,false);};
 const repaint=()=>{
  bar.dataset.mode=mode;bar.dataset.wide=wide?'1':'0';
  pad.dataset.mode=mode;pad.dataset.wide=wide?'1':'0';
  pad.classList.toggle('wide',wide);
  for(const option of options)option.checked=option.value===mode;
  wideInput.checked=wide;
 };
 repaint();

 // Absorb taps in the gaps/padding of the pad so missed touches never reach the map.
 for(const name of ['pointerdown','pointermove','pointerup','pointercancel','touchstart','touchmove','touchend','touchcancel','mousedown','mouseup','click']){
  pad.addEventListener(name,event=>{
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
  try{localStorage.setItem(modeKey,mode);}catch{}
  repaint();changed();
 });
 wideInput.addEventListener('change',()=>{
  wide=wideInput.checked;
  try{localStorage.setItem(wideKey,wide?'1':'0');}catch{}
  repaint();changed();
 });
 return {bind,release,releaseAll,get hold(){return hold;},get mode(){return mode;},get wide(){return wide;}};
};
