/* Two-handed mobile controls: left/right movement anchors near the bottom,
   tap anywhere in the middle to stop, and dynamic situational action rails.
   Every action dispatches original synchronized engine controls only. */
'use strict';
(function(){
 const DFA_WALK=0,DFA_SCALE=3,DFA_HANGLE=4,DFA_DIG=5,DFA_SWIM=6,DFA_PUSH=10;
 const short=(text,fallback='',max=12)=>{
  const s=String(text||'').trim().replace(/\s+/g,' ');
  if(!s)return fallback;
  return s.length>max?s.slice(0,max-1)+'…':s;
 };
 function extraButton(info,control,fallbackIcon,fallbackLabel,id){
  const item=(info.extras||[]).find(e=>e.control===control);
  if(!item)return null;
  const variants=item.variants||[],primary=variants.find(v=>v.label&&v.label.trim())||variants[0];
  const full=primary?.label?.trim()||fallbackLabel;
  const doubleOnly=variants.length>0&&variants.every(v=>v.gesture==='double');
  const code=control===10?'KeyV':'KeyF';
  return {
   id,icon:fallbackIcon,label:short(full,fallbackLabel,10),aria:full,kind:'utility',
   press:doubleOnly?{type:'double',code,com:control===10?7:8}:{type:'key',code}
  };
 }
 function packRows(rows,items,maxRows=4){
  const list=items.filter(Boolean);
  while(list.length&&rows.length<maxRows){
   if(list.length>=2&&rows.length===maxRows-1){rows.push({pair:[list.shift(),list.shift()]});break;}
   if(list.length>=2&&list[0].kind!=='context'&&list[1].kind!=='context'){rows.push({pair:[list.shift(),list.shift()]});}
   else rows.push(list.shift());
  }
 }
 function computePlan(info){
  if(!info)return {left:[],right:[],stop:{active:false,label:'Stop',code:null}};
  const hasCrewSwitch=info.crewCount>1||!info.cursor;
  const prevCrew=hasCrewSwitch?{id:'crew-prev',icon:'‹',label:'Clonk',aria:'Previous Clonk',kind:'crew',press:{type:'key',code:'KeyQ'}}:null;
  const nextCrew=hasCrewSwitch?{id:'crew-next',icon:'›',label:'Clonk',aria:'Next Clonk',kind:'crew',press:{type:'key',code:'KeyE'}}:null;
  const selectCrew=!info.cursor?{id:'crew-select',icon:'◎',label:'Select',aria:'Select Clonk',kind:'context',press:{type:'key',code:'KeyW'}}:null;
  const extraV=extraButton(info,10,'◈','Special','special-v');
  const extraF=extraButton(info,11,'☰','Menu','special-f');
  const hasItem=(info.itemCount||0)>0;
  const itemSub=hasItem?short(info.itemName,'',10):'';
  const dir=info.commandDirection||0;
  const movingLeft=dir>=6&&dir<=8,movingRight=dir>=2&&dir<=4;

  // Native menu open: middle stays open for direct taps on menu items; rails provide navigation.
  if(info.menu){
   return {
    left:[
     {id:'menu-left',icon:'◄',label:'Left',aria:'Menu left',kind:'move',press:{type:'key',code:'KeyZ'}},
     {id:'menu-ok',icon:'✓',label:'Select',aria:'Select item',kind:'context',press:{type:'key',code:'KeyA'}},
     {id:'menu-up',icon:'▲',label:'Up',aria:'Menu up',kind:'primary',press:{type:'key',code:'KeyS'}}
    ],
    right:[
     {id:'menu-right',icon:'►',label:'Right',aria:'Menu right',kind:'move',press:{type:'key',code:'KeyC'}},
     {id:'menu-close',icon:'✕',label:'Close',aria:'Close menu',kind:'context',press:{type:'key',code:'KeyD'}},
     {id:'menu-down',icon:'▼',label:'Down',aria:'Menu down',kind:'primary',press:{type:'key',code:'KeyX'}}
    ],
    stop:{active:false,label:'Menu',code:null}
   };
  }

  // No selected cursor (e.g. crew lost): show crew selection so player can recover.
  if(!info.cursor){
   return {
    left:[prevCrew,selectCrew].filter(Boolean),
    right:[nextCrew].filter(Boolean),
    stop:{active:false,label:'Select Clonk',code:null}
   };
  }

  // Inside a building or rideable vehicle.
  if(info.contained){
   const c=info.container||{},ctrl=c.controls||{};
   const left=[];
   if(c.leftOverride)left.push({id:'move-left',icon:'◄',label:short(ctrl.left,'Left',9),aria:ctrl.left||'Left',kind:'move',press:{type:'key',code:'KeyZ'}});
   else if(c.hasItems)left.push({id:'move-left',icon:'◄',label:'Take',aria:'Take from '+c.name,kind:'move',press:{type:'key',code:'KeyZ'}});
   if('throw' in ctrl)left.push({id:'contained-throw',icon:'◆',label:short(ctrl.throw,'Action',10),aria:ctrl.throw||'Action',kind:'context',press:{type:'key',code:'KeyA'}});
   else if(hasItem)left.push({id:'contained-throw',icon:'◆',label:'Put',sub:itemSub,aria:'Put '+info.itemName,kind:'context',press:{type:'key',code:'KeyA'}});
   else if(c.hasItems)left.push({id:'contained-throw',icon:'◆',label:'Get',aria:'Get item',kind:'context',press:{type:'key',code:'KeyA'}});
   const leftExtra=[];
   if(c.downOverride){
    leftExtra.push({id:'contained-down',icon:'▼',label:short(ctrl.down,'Down',10),aria:ctrl.down||'Down',kind:'primary',press:{type:'key',code:'KeyX'}});
    if(c.downDouble)leftExtra.push({id:'contained-exit',icon:'↪',label:'Exit',aria:'Exit '+(c.name||'vehicle'),kind:'context',press:{type:'double',code:'KeyX',com:4}});
   }else{
    leftExtra.push({id:'contained-exit',icon:'↪',label:'Exit',aria:'Exit '+(c.name||'building'),kind:'context',press:{type:'key',code:'KeyX'}});
   }
   if(extraF)leftExtra.push(extraF);
   if(prevCrew)leftExtra.push(prevCrew);
   packRows(left,leftExtra,4);

   const right=[];
   if(c.rightOverride)right.push({id:'move-right',icon:'►',label:short(ctrl.right,'Right',9),aria:ctrl.right||'Right',kind:'move',press:{type:'key',code:'KeyC'}});
   else if(c.hasItems)right.push({id:'move-right',icon:'►',label:'Get',aria:'Get from '+c.name,kind:'move',press:{type:'key',code:'KeyC'}});
   const rightExtra=[];
   if('up' in ctrl)rightExtra.push({id:'contained-up',icon:'▲',label:short(ctrl.up,'Up',10),aria:ctrl.up||'Up',kind:'context',press:{type:'key',code:'KeyS'}});
   else if(c.canBuy)rightExtra.push({id:'contained-buy',icon:'★',label:'Buy',aria:'Buy',kind:'context',press:{type:'key',code:'KeyS'}});
   if('dig' in ctrl)rightExtra.push({id:'contained-dig',icon:'✦',label:short(ctrl.dig,'Use',10),aria:ctrl.dig||'Use',kind:'context',press:{type:'key',code:'KeyD'}});
   else if(c.canSell)rightExtra.push({id:'contained-sell',icon:'◈',label:'Sell',aria:'Sell',kind:'context',press:{type:'key',code:'KeyD'}});
   if(extraV)rightExtra.push(extraV);
   if(nextCrew)rightExtra.push(nextCrew);
   packRows(right,rightExtra,4);

   return {left,right,stop:{active:false,label:short(c.name,'Inside',12),code:null}};
  }

  const proc=info.procedure;

  // Digging: steer angle with Left/Right, toggle Dig2Object Collect, middle tap stops digging.
  if(proc===DFA_DIG||info.digging){
   const left=[{id:'dig-left',icon:'↺',label:'Steer',aria:'Steer dig left',kind:'move',press:{type:'key',code:'KeyZ'}}];
   const leftExtra=[];
   if(info.itemActivatable)leftExtra.push({id:'activate',icon:'✦',label:short(info.itemActivate,'Use',10),sub:info.itemActivate?'':itemSub,aria:info.itemActivate||('Use '+info.itemName),kind:'context',press:{type:'double',code:'KeyD',com:6}});
   if(extraV)leftExtra.push(extraV);
   if(extraF)leftExtra.push(extraF);
   if(prevCrew)leftExtra.push(prevCrew);
   packRows(left,leftExtra,4);

   const right=[
    {id:'dig-right',icon:'↻',label:'Steer',aria:'Steer dig right',kind:'move',press:{type:'key',code:'KeyC'}},
    {id:'dig-collect',icon:info.digMaterial?'●':'○',label:'Collect',aria:'Toggle dig material',kind:'context',on:!!info.digMaterial,press:{type:'key',code:'KeyD'}}
   ];
   if(nextCrew)right.push(nextCrew);
   return {left,right,stop:{active:true,label:'Stop dig',code:'KeyX',debounce:false}};
  }

  // Climbing a wall: facing side holds, away side jumps off, Up above Down on right rail, middle holds still!
  if(proc===DFA_SCALE){
   const wallLeft=info.facing===0;
   const left=[
    wallLeft
     ?{id:'scale-left',icon:'■',label:'Hold',aria:'Hold on wall',kind:'move',press:{type:'key',code:'KeyZ'}}
     :{id:'scale-left',icon:'◄',label:'Jump off',aria:'Jump off left',kind:'move',press:{type:'key',code:'KeyZ'}}
   ];
   const leftExtra=[];
   if(hasItem)leftExtra.push({id:'drop',icon:'↓',label:'Drop',sub:itemSub,aria:'Drop item',kind:'primary',press:{type:'key',code:'KeyA'}});
   if(extraV)leftExtra.push(extraV);
   if(extraF)leftExtra.push(extraF);
   if(prevCrew)leftExtra.push(prevCrew);
   packRows(left,leftExtra,4);

   const right=[
    wallLeft
     ?{id:'scale-right',icon:'►',label:'Jump off',aria:'Jump off right',kind:'move',press:{type:'key',code:'KeyC'}}
     :{id:'scale-right',icon:'■',label:'Hold',aria:'Hold on wall',kind:'move',press:{type:'key',code:'KeyC'}},
    {id:'scale-down',icon:'▼',label:'Down',aria:'Climb down',kind:'primary',press:{type:'key',code:'KeyX'}},
    {id:'scale-up',icon:'▲',label:'Up',aria:'Climb up',kind:'primary',press:{type:'key',code:'KeyS'}}
   ];
   if(nextCrew)right.push(nextCrew);
   return {left,right,stop:{active:true,label:'Hold',code:wallLeft?'KeyZ':'KeyC',debounce:false}};
  }

  // Hangling on ceiling: Up holds still, Down lets go, middle tap holds still safely!
  if(proc===DFA_HANGLE){
   const left=[{id:'move-left',icon:'◄',label:'Hangle',aria:'Hangle left',kind:'move',moving:movingLeft,press:{type:'key',code:'KeyZ'}}];
   const leftExtra=[];
   if(hasItem)leftExtra.push({id:'drop',icon:'↓',label:'Drop',sub:itemSub,aria:'Drop item',kind:'primary',press:{type:'key',code:'KeyA'}});
   if(extraV)leftExtra.push(extraV);
   if(extraF)leftExtra.push(extraF);
   if(prevCrew)leftExtra.push(prevCrew);
   packRows(left,leftExtra,4);

   const right=[
    {id:'move-right',icon:'►',label:'Hangle',aria:'Hangle right',kind:'move',moving:movingRight,press:{type:'key',code:'KeyC'}},
    {id:'hangle-drop',icon:'▼',label:'Let go',aria:'Let go from ceiling',kind:'context',press:{type:'key',code:'KeyX'}},
    {id:'hangle-hold',icon:'■',label:'Hold',aria:'Hold on ceiling',kind:'primary',press:{type:'key',code:'KeyS'}}
   ];
   if(nextCrew)right.push(nextCrew);
   return {left,right,stop:{active:true,label:'Hold',code:'KeyS',debounce:false}};
  }

  // Swimming: Swim Up above Dive on right rail, Drop + Use on left rail.
  if(proc===DFA_SWIM){
   const left=[{id:'move-left',icon:'◄',label:'Swim',aria:'Swim left',kind:'move',moving:movingLeft,press:{type:'key',code:'KeyZ'}}];
   const leftExtra=[];
   if(hasItem)leftExtra.push({id:'drop',icon:'↓',label:'Drop',sub:itemSub,aria:'Drop item',kind:'primary',press:{type:'key',code:'KeyA'}});
   if(info.itemActivatable)leftExtra.push({id:'activate',icon:'✦',label:short(info.itemActivate,'Use',10),sub:info.itemActivate?'':itemSub,aria:info.itemActivate||('Use '+info.itemName),kind:'context',press:{type:'double',code:'KeyD',com:6}});
   if(extraV)leftExtra.push(extraV);
   if(extraF)leftExtra.push(extraF);
   if(prevCrew)leftExtra.push(prevCrew);
   packRows(left,leftExtra,4);

   const right=[
    {id:'move-right',icon:'►',label:'Swim',aria:'Swim right',kind:'move',moving:movingRight,press:{type:'key',code:'KeyC'}},
    {id:'swim-down',icon:'▼',label:'Dive',aria:'Swim down',kind:'primary',press:{type:'key',code:'KeyX'}},
    info.canEnter
     ?{id:'enter',icon:'▲',label:'Enter',sub:short(info.enterName,'',10),aria:'Enter '+(info.enterName||''),kind:'context',press:{type:'key',code:'KeyS'}}
     :{id:'swim-up',icon:'▲',label:'Swim up',aria:'Swim up',kind:'primary',press:{type:'key',code:'KeyS'}}
   ];
   if(nextCrew)right.push(nextCrew);
   return {left,right,stop:{active:true,label:'Dive / Stop',code:'KeyX',debounce:true}};
  }

  // Pushing / operating a grabbed vehicle, cannon, elevator, lorry, etc.
  if(proc===DFA_PUSH){
   const p=info.push||{},ctrl=p.controls||{};
   const left=[
    {id:'move-left',icon:'◄',label:'left' in ctrl?short(ctrl.left,'Push',9):'Push',aria:ctrl.left||'Push left',kind:'move',moving:movingLeft,press:{type:'key',code:'KeyZ'}},
    {id:'push-throw',icon:'◆',label:'throw' in ctrl?short(ctrl.throw,'Fire',10):(p.canPut?'Put':p.canGet?'Get':'Throw'),sub:(!('throw' in ctrl)&&p.canPut)?itemSub:'',aria:'throw' in ctrl?(ctrl.throw||'Action'):(p.canPut?'Put item':p.canGet?'Get item':'Throw'),kind:('throw' in ctrl||p.canPut||p.canGet)?'context':'primary',muted:!('throw' in ctrl)&&!p.canPut&&!p.canGet&&!hasItem,press:{type:'key',code:'KeyA'}}
   ];
   const leftExtra=[{id:'ungrab',icon:'✕',label:'Let go',aria:'Let go of '+(p.name||'object'),kind:'context',press:{type:'double',code:'KeyX',com:4}}];
   if(extraF)leftExtra.push(extraF);
   if(prevCrew)leftExtra.push(prevCrew);
   packRows(left,leftExtra,4);

   const right=[
    {id:'move-right',icon:'►',label:'right' in ctrl?short(ctrl.right,'Push',9):'Push',aria:ctrl.right||'Push right',kind:'move',moving:movingRight,press:{type:'key',code:'KeyC'}},
    {id:'push-up',icon:'▲',label:'up' in ctrl?short(ctrl.up,'Up',10):(p.canEnter?'Enter':'Up'),aria:ctrl.up||(p.canEnter?'Enter':'Up'),kind:('up' in ctrl||p.canEnter)?'context':'primary',press:{type:'key',code:'KeyS'}}
   ];
   const rightExtra=[];
   if('dig' in ctrl)rightExtra.push({id:'push-dig',icon:'✦',label:short(ctrl.dig,'Action',10),aria:ctrl.dig||'Action',kind:'context',press:{type:'key',code:'KeyD'}});
   if('down' in ctrl)rightExtra.push({id:'push-down',icon:'▼',label:short(ctrl.down,'Down',10),aria:ctrl.down||'Down',kind:'context',press:{type:'key',code:'KeyX'}});
   if(extraV)rightExtra.push(extraV);
   if(nextCrew)rightExtra.push(nextCrew);
   packRows(right,rightExtra,4);

   return {left,right,stop:{active:true,label:'Stop',code:'KeyX',debounce:true}};
  }

  // Default on-foot / jumping / fighting / working.
  const left=[
   {id:'move-left',icon:'◄',label:'Left',aria:'Move left',kind:'move',moving:movingLeft,press:{type:'key',code:'KeyZ'}},
   {id:'throw',icon:'◆',label:'Throw',sub:itemSub,aria:hasItem?'Throw '+info.itemName:'Throw',kind:'primary',muted:!hasItem,press:{type:'key',code:'KeyA'}}
  ];
  const leftExtra=[];
  if(info.canBuild)leftExtra.push({id:'build',icon:'✦',label:'Build',sub:short(info.buildName,'',10),aria:'Build '+(info.buildName||''),kind:'context',press:{type:'double',code:'KeyX',com:4}});
  else if(info.canGrab)leftExtra.push({id:'grab',icon:'✦',label:'Grab',sub:short(info.grabName,'',10),aria:'Grab '+(info.grabName||''),kind:'context',press:{type:'double',code:'KeyX',com:4}});
  if(hasItem&&proc===DFA_WALK)leftExtra.push({id:'drop',icon:'↓',label:'Drop',aria:'Drop item',kind:'utility',press:{type:'drop'}});
  if(extraV)leftExtra.push(extraV);
  if(extraF)leftExtra.push(extraF);
  if(prevCrew)leftExtra.push(prevCrew);
  packRows(left,leftExtra,4);

  const right=[
   {id:'move-right',icon:'►',label:'Right',aria:'Move right',kind:'move',moving:movingRight,press:{type:'key',code:'KeyC'}},
   info.canEnter
    ?{id:'enter',icon:'▲',label:'Enter',sub:short(info.enterName,'',10),aria:'Enter '+(info.enterName||''),kind:'context',press:{type:'key',code:'KeyS'}}
    :{id:'jump',icon:'▲',label:'Jump',aria:'Up or jump',kind:'primary',press:{type:'key',code:'KeyS'}}
  ];
  if(info.canDig!==false)right.push({id:'dig',icon:'▼',label:'Dig',aria:'Dig',kind:'primary',press:{type:'key',code:'KeyD'}});
  const rightExtra=[];
  if(info.itemActivatable)rightExtra.push({id:'activate',icon:'✦',label:short(info.itemActivate,'Use',10),sub:info.itemActivate?'':itemSub,aria:info.itemActivate||('Use '+info.itemName),kind:'context',press:{type:'double',code:'KeyD',com:6}});
  else if(info.canChop)rightExtra.push({id:'chop',icon:'✦',label:'Chop',aria:'Chop '+(info.chopName||'tree'),kind:'context',press:{type:'double',code:'KeyD',com:6}});
  else if(info.selfActivatable)rightExtra.push({id:'self-activate',icon:'✦',label:short(info.selfActivate,'Action',10),aria:info.selfActivate||'Action',kind:'context',press:{type:'double',code:'KeyD',com:6}});
  if(nextCrew)rightExtra.push(nextCrew);
  packRows(right,rightExtra,4);

  return {left,right,stop:{active:true,label:'Stop',code:'KeyX',debounce:true}};
 }

 NeoclonkTouch.twoHandPlan=computePlan;
 NeoclonkTouch.twoHand=function({canvas,pad,input,read,enabled,focus=()=>{},changed=()=>{}}){
  const root=document.createElement('div');
  root.id='twohand-controls';root.hidden=true;root.setAttribute('aria-label','Two-handed touch controls');
  const leftRail=document.createElement('div');leftRail.id='touch-rail-left';leftRail.className='touch-rail touch-rail-left';leftRail.setAttribute('role','group');leftRail.setAttribute('aria-label','Left controls');
  const rightRail=document.createElement('div');rightRail.id='touch-rail-right';rightRail.className='touch-rail touch-rail-right';rightRail.setAttribute('role','group');rightRail.setAttribute('aria-label','Right controls');
  const stopPill=document.createElement('button');stopPill.id='touch-stop-pill';stopPill.type='button';stopPill.setAttribute('aria-label','Stop');
  const stopIcon=document.createElement('b');stopIcon.textContent='■';
  const stopText=document.createElement('span');stopText.textContent='Stop';
  stopPill.append(stopIcon,stopText);
  root.append(leftRail,stopPill,rightRail);
  pad.after(root);

  const pointers=new Map();
  let leftSig='',rightSig='',stopSig='',owner='',geomSig='',lastStopTime=-Infinity,lastComboTime=-Infinity,pulseTimer=0;
  let currentStop={active:true,label:'Stop',code:'KeyX',debounce:true};

  const active=()=>enabled()&&!pad.hidden&&!document.hidden;
  const pulse=code=>{input(code,true);input(code,false);};

  function releasePointer(id){
   const item=pointers.get(id);if(!item)return;
   pointers.delete(id);
   item.button?.classList.remove('active');
   if(item.code&&![...pointers.values()].some(p=>p.code===item.code))input(item.code,false);
  }
  function releaseAll(){
   for(const id of [...pointers.keys()])releasePointer(id);
  }

  function flashStop(){
   stopPill.classList.add('pulse');
   clearTimeout(pulseTimer);
   pulseTimer=setTimeout(()=>stopPill.classList.remove('pulse'),160);
  }

  function triggerStop(){
   if(!active())return false;
   const info=read();
   if(!info||!info.cursor||info.menu||info.paused||info.contained)return false;
   const plan=computePlan(info);
   if(!plan.stop.active||!plan.stop.code)return false;
   const now=performance.now();
   flashStop();
   // Avoid frantic double-stops accidentally firing COM_Down_D (Grab/Build/Drop).
   if(plan.stop.debounce&&plan.stop.code==='KeyX'&&!info.digging&&now-lastStopTime<360)return false;
   if(plan.stop.code==='KeyX')lastStopTime=now;
   pulse(plan.stop.code);
   return true;
  }

  function fireCombo(press){
   const now=performance.now();
   if(now-lastComboTime<80)return;
   lastComboTime=now;
   const info=read();
   if(press.type==='double'){
    const count=info&&info.lastCom===press.com?1:2;
    for(let i=0;i<count;i++)pulse(press.code);
   }else if(press.type==='drop'){
    const count=info&&info.lastCom===4?1:2;
    for(let i=0;i<count;i++)pulse('KeyX');
    pulse('KeyA');
   }
  }

  function bindButton(button,spec){
   button._spec=spec;
   if(button._bound)return;
   button._bound=true;
   button.addEventListener('pointerdown',event=>{
    event.preventDefault();event.stopPropagation();
    if(!active())return;
    focus();
    const s=button._spec;if(!s)return;
    try{button.setPointerCapture(event.pointerId);}catch{}
    button.classList.add('active');
    if(s.press.type==='key'){
     const code=s.press.code;
     const held=[...pointers.values()].some(p=>p.code===code);
     pointers.set(event.pointerId,{id:s.id,code,button});
     if(!held)input(code,true);
    }else{
     pointers.set(event.pointerId,{id:s.id,code:null,button});
     fireCombo(s.press);
    }
   });
   const end=event=>{event.preventDefault();event.stopPropagation();releasePointer(event.pointerId);};
   for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,end);
   button.addEventListener('contextmenu',event=>event.preventDefault());
  }

  // Absorb taps in the gaps and padding between buttons so they never trigger Stop or canvas clicks.
  for(const rail of [leftRail,rightRail]){
   for(const name of ['pointerdown','pointermove','pointerup','pointercancel','touchstart','touchmove','touchend','touchcancel','mousedown','mouseup','click']){
    rail.addEventListener(name,event=>{
     if(!event.target.closest('button')){event.preventDefault();event.stopPropagation();}
    },{passive:false});
   }
   rail.addEventListener('contextmenu',event=>event.preventDefault());
  }

  stopPill.addEventListener('pointerdown',event=>{
   event.preventDefault();event.stopPropagation();
   if(!active())return;
   focus();
   triggerStop();
  });
  for(const name of ['pointerup','pointercancel','touchstart','touchend','mousedown','mouseup','click']){
   stopPill.addEventListener(name,event=>{event.preventDefault();event.stopPropagation();},{passive:false});
  }
  stopPill.addEventListener('contextmenu',event=>event.preventDefault());

  function inMiddleZone(clientX,clientY){
   if(!active()||!canvas)return false;
   const info=read();
   if(!info||!info.cursor||info.menu||info.paused||info.contained)return false;
   const c=canvas.getBoundingClientRect();
   if(clientX<c.left||clientX>c.right||clientY<c.top||clientY>c.bottom)return false;
   const header=document.getElementById('game-header')||document.getElementById('header');
   const modeBar=document.getElementById('touch-movement-mode');
   const headerBottom=header&&!header.hidden?header.getBoundingClientRect().bottom:c.top;
   const modeBottom=modeBar?modeBar.getBoundingClientRect().bottom:c.top;
   const topLimit=Math.max(c.top+44,headerBottom+40,modeBottom+6);
   const bottomLimit=c.bottom-48;
   if(clientY<topLimit||clientY>bottomLimit)return false;
   const lr=leftRail.getBoundingClientRect(),rr=rightRail.getBoundingClientRect();
   const minX=lr.width>0?lr.right+8:c.left+64;
   const maxX=rr.width>0?rr.left-8:c.right-64;
   return clientX>=minX&&clientX<=maxX;
  }

  const consume=event=>{event.preventDefault();event.stopImmediatePropagation();};
  if(canvas){
   canvas.addEventListener('pointerdown',event=>{
    if(!inMiddleZone(event.clientX,event.clientY))return;
    consume(event);focus();triggerStop();
   },true);
   for(const name of ['pointerup','pointercancel'])canvas.addEventListener(name,event=>{
    if(inMiddleZone(event.clientX,event.clientY))consume(event);
   },true);
   for(const name of ['touchstart','touchmove','touchend','touchcancel'])canvas.addEventListener(name,event=>{
    if(!active())return;
    if([...event.changedTouches].some(t=>inMiddleZone(t.clientX,t.clientY)))consume(event);
   },{capture:true,passive:false});
  }

  function makeButton(spec){
   const button=document.createElement('button');
   button.type='button';
   button.className=`th-btn th-${spec.kind}${spec.muted?' th-muted':''}${spec.moving?' th-moving':''}${spec.on?' th-on':''}`;
   button.dataset.slot=spec.id;
   button.dataset.code=spec.press.type==='key'?spec.press.code:spec.press.type;
   button.setAttribute('aria-label',spec.aria||spec.label);
   const b=document.createElement('b');b.textContent=spec.icon||'';
   const span=document.createElement('span');span.textContent=spec.label||'';
   button.append(b,span);
   if(spec.sub){const small=document.createElement('small');small.textContent=spec.sub;button.append(small);}
   bindButton(button,spec);
   return button;
  }

  function renderRail(rail,rows){
   // Release held keys whose slot or key binding is changing before rebuilding.
   const nextById=new Map();
   for(const row of rows){
    for(const item of (row.pair||[row]))nextById.set(item.id,item);
   }
   const activeIds=new Set();
   for(const [pid,p]of [...pointers.entries()]){
    if(!rail.contains(p.button))continue;
    const next=nextById.get(p.id);
    if(!next||next.press.type!=='key'||next.press.code!==p.code)releasePointer(pid);
    else activeIds.add(pid);
   }
   const frag=document.createDocumentFragment();
   const newButtons=new Map();
   for(const row of rows){
    if(row.pair){
     const div=document.createElement('div');div.className='th-pair';
     for(const item of row.pair){const btn=makeButton(item);div.append(btn);newButtons.set(item.id,btn);}
     frag.append(div);
    }else{
     const btn=makeButton(row);frag.append(btn);newButtons.set(row.id,btn);
    }
   }
   rail.replaceChildren(frag);
   for(const pid of activeIds){
    const p=pointers.get(pid),btn=newButtons.get(p.id);
    if(btn){p.button=btn;btn.classList.add('active');}
   }
  }

  function getMetrics(containerRect){
   if(!active()||root.hidden)return {split:false,leftEdge:0,rightEdge:0,topY:0};
   const lr=leftRail.getBoundingClientRect(),rr=rightRail.getBoundingClientRect();
   if(!lr.width&&!rr.width)return {split:false,leftEdge:0,rightEdge:0,topY:0};
   const leftEdge=lr.width?Math.max(0,Math.round(lr.right-containerRect.left)):0;
   const rightEdge=rr.width?Math.max(leftEdge,Math.round(rr.left-containerRect.left)):Math.round(containerRect.width);
   const topPx=Math.min(lr.height?lr.top:containerRect.bottom,rr.height?rr.top:containerRect.bottom);
   const topY=Math.max(0,Math.round(topPx-containerRect.top));
   return {split:true,leftEdge,rightEdge,topY};
  }

  function checkGeometry(){
   if(root.hidden)return;
   const lr=leftRail.getBoundingClientRect(),rr=rightRail.getBoundingClientRect();
   const next=`${Math.round(lr.right/8)}:${Math.round(rr.left/8)}:${Math.round(Math.min(lr.top,rr.top)/8)}`;
   if(next!==geomSig){geomSig=next;changed();}
  }

  function refresh(force=false){
   const shouldShow=enabled()&&!pad.hidden;
   if(root.hidden===shouldShow){
    root.hidden=!shouldShow;
    if(!shouldShow){releaseAll();leftSig='';rightSig='';stopSig='';geomSig='';return;}
    force=true;
   }
   if(!shouldShow||document.hidden)return;
   const info=read();if(!info)return;
   const nextOwner=`${info.player}:${info.cursor}`;
   if(owner&&owner!==nextOwner)releaseAll();
   owner=nextOwner;
   const plan=computePlan(info);
   const nextLeft=JSON.stringify(plan.left),nextRight=JSON.stringify(plan.right),nextStop=JSON.stringify(plan.stop);
   let dirty=false;
   if(force||nextLeft!==leftSig){leftSig=nextLeft;renderRail(leftRail,plan.left);dirty=true;}
   if(force||nextRight!==rightSig){rightSig=nextRight;renderRail(rightRail,plan.right);dirty=true;}
   if(force||nextStop!==stopSig){
    stopSig=nextStop;currentStop=plan.stop;
    stopPill.hidden=!plan.stop.active;
    stopText.textContent=plan.stop.label||'Stop';
    stopPill.setAttribute('aria-label',plan.stop.label||'Stop');
   }
   if(dirty)checkGeometry();
  }

  function sync(){refresh(true);}

  const observer=new MutationObserver(()=>sync());
  observer.observe(pad,{attributes:true,attributeFilter:['hidden']});

  let timer=setInterval(()=>refresh(false),150);
  window.addEventListener('resize',()=>{releaseAll();if(active())checkGeometry();});
  window.addEventListener('blur',releaseAll);
  window.addEventListener('pagehide',()=>{releaseAll();clearInterval(timer);});
  window.addEventListener('pageshow',event=>{if(event.persisted){timer=setInterval(()=>refresh(false),150);sync();}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)releaseAll();else sync();});

  sync();
  return {refresh,sync,releaseAll,getMetrics,triggerStop,get element(){return root;}};
 };
})();
