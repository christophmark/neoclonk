import {chromium,webkit} from '../../web/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';
const kind=process.env.BROWSER||'chromium';
const browser=await(kind==='webkit'?webkit:chromium).launch(kind==='webkit'?{headless:true}:{headless:true,executablePath:'/opt/google/chrome/chrome',args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 await page.route('http://touch.test/**',r=>r.fulfill({contentType:'text/html',body:`<!doctype html><style>body{margin:0;width:100vw;height:100vh;overflow:hidden}#game-header{position:fixed;top:0;left:0;right:0;height:64px}canvas{position:fixed;inset:0;width:100%;height:100%}#touchpad{position:fixed;right:10px;bottom:86px;display:grid;grid-template-columns:repeat(3,50px);gap:6px}[hidden]{display:none!important}</style><div id="game-header"></div><canvas></canvas><div id="touchpad"><button data-code="KeyZ">Z</button><button data-code="KeyX">X</button><button data-code="KeyC">C</button></div>`}));
 await page.goto('http://touch.test');
 // Verify saved legacy 'swipe' preference migrates cleanly to 'twohand'.
 await page.evaluate(()=>localStorage.setItem('neoclonk.touch.movement-mode','swipe'));
 await page.addStyleTag({path:'rage-port/shell/assets/touch-movement.css'});
 for(const name of ['adaptive-touch','touch-twohand','touch-movement'])await page.addScriptTag({path:`rage-port/shell/${name}.js`});
 await page.evaluate(()=>{
  let now=1000;Object.defineProperty(performance,'now',{value:()=>now});
  window.tick=ms=>{now+=ms;};
  window.events=[];window.canvasClicks=0;
  const canvas=document.querySelector('canvas');
  canvas.addEventListener('pointerdown',()=>window.canvasClicks++);
  window.baseInfo=()=>({
   player:0,cursor:1,crewCount:1,menu:false,paused:false,digging:false,
   commandDirection:0,procedure:0,facing:1,lastCom:0,digMaterial:false,
   canDig:true,contained:false,itemCount:0,itemName:'',itemActivatable:false,itemActivate:'',
   selfActivatable:false,selfActivate:'',canEnter:false,enterName:'',canBuild:false,buildName:'',
   canGrab:false,grabName:'',canChop:false,chopName:'',canLine:false,push:null,container:null,
   extras:[{control:11,variants:[{gesture:'press',label:'Menu'}]}]
  });
  window.info=baseInfo();
  window.movement=NeoclonkTouch.movement({
   pad:document.querySelector('#touchpad'),canvas,
   read:()=>window.info,enabled:()=>true,
   input:(code,down)=>events.push([code,down])
  });
  for(const b of document.querySelectorAll('#touchpad button'))movement.bind(b);
  window.setInfo=patch=>{window.info={...baseInfo(),...patch};movement.sync();};
  window.reset=(patch={})=>{movement.releaseAll();events=[];canvasClicks=0;tick(500);setInfo(patch);};
  window.tapBtn=(selector,id=1)=>{
   const el=document.querySelector(selector);assert_el(el,selector);
   el.dispatchEvent(new PointerEvent('pointerdown',{pointerId:id,pointerType:'touch',bubbles:true,cancelable:true}));
   el.dispatchEvent(new PointerEvent('pointerup',{pointerId:id,pointerType:'touch',bubbles:true,cancelable:true}));
  };
  window.assert_el=(el,s)=>{if(!el)throw Error('Missing '+s);};
  window.tapCanvas=(x,y,id=1)=>{
   const c=document.querySelector('canvas');
   c.dispatchEvent(new PointerEvent('pointerdown',{pointerId:id,pointerType:'touch',clientX:x,clientY:y,bubbles:true,cancelable:true}));
   c.dispatchEvent(new PointerEvent('pointerup',{pointerId:id,pointerType:'touch',clientX:x,clientY:y,bubbles:true,cancelable:true}));
  };
 });
 assert(await page.getByRole('radio',{name:'2-Hand',exact:true}).isChecked(),'Legacy swipe preference migrates to 2-Hand');
 assert.equal(await page.locator('#twohand-controls').isVisible(),true);
 // Single Clonk hides crew-switching buttons.
 assert.equal(await page.locator('#twohand-controls [data-slot="crew-prev"]').count(),0,'Crew prev hidden for solo Clonk');
 assert.equal(await page.locator('#twohand-controls [data-slot="crew-next"]').count(),0,'Crew next hidden for solo Clonk');

 const downs=()=>page.evaluate(()=>events.filter(([,d])=>d).map(([c])=>c));

 // Left/Right buttons start continuous movement (no Stop on release).
 await page.evaluate(()=>{reset();tapBtn('[data-slot="move-left"]');tapBtn('[data-slot="move-right"]');});
 assert.deepEqual(await downs(),['KeyZ','KeyC'],'Left and Right send continuous movement keys without Stop on release');

 // Tapping anywhere in the middle sends Stop and does not leak to canvas.
 await page.evaluate(()=>{reset();tapCanvas(195,400);});
 assert.deepEqual(await downs(),['KeyX'],'Middle tap sends Stop');
 assert.equal(await page.evaluate(()=>canvasClicks),0,'Middle tap is consumed and never leaks to canvas');

 // Rapid double-tap in the middle does not send a second KeyX (avoids accidental COM_Down_D).
 await page.evaluate(()=>{reset();tapCanvas(195,400);tick(100);tapCanvas(195,400);});
 assert.deepEqual(await downs(),['KeyX'],'Rapid double middle tap debounces to one Stop');
 await page.evaluate(()=>{tick(400);tapCanvas(195,400);});
 assert.deepEqual(await downs(),['KeyX','KeyX'],'Separate middle taps after debounce work normally');

 // Tapping gaps inside left/right rails neither sends Stop nor leaks to canvas.
 await page.evaluate(()=>{
  reset();
  for(const id of ['touch-rail-left','touch-rail-right']){
   const r=document.getElementById(id),b=r.getBoundingClientRect();
   r.dispatchEvent(new PointerEvent('pointerdown',{pointerId:9,pointerType:'touch',clientX:b.left+2,clientY:b.top+2,bubbles:true,cancelable:true}));
   r.dispatchEvent(new PointerEvent('pointerup',{pointerId:9,pointerType:'touch',clientX:b.left+2,clientY:b.top+2,bubbles:true,cancelable:true}));
  }
 });
 assert.deepEqual(await downs(),[],'Gap taps on side rails never fire Stop or buttons');
 assert.equal(await page.evaluate(()=>canvasClicks),0,'Gap taps on side rails never reach canvas');

 // Multi-touch: holding Left while tapping Jump works simultaneously.
 await page.evaluate(()=>{
  reset();
  const l=document.querySelector('[data-slot="move-left"]'),j=document.querySelector('[data-slot="jump"]');
  l.dispatchEvent(new PointerEvent('pointerdown',{pointerId:1,pointerType:'touch',bubbles:true,cancelable:true}));
  j.dispatchEvent(new PointerEvent('pointerdown',{pointerId:2,pointerType:'touch',bubbles:true,cancelable:true}));
  j.dispatchEvent(new PointerEvent('pointerup',{pointerId:2,pointerType:'touch',bubbles:true,cancelable:true}));
  l.dispatchEvent(new PointerEvent('pointerup',{pointerId:1,pointerType:'touch',bubbles:true,cancelable:true}));
 });
 assert.deepEqual(await page.evaluate(()=>events),[['KeyZ',true],['KeyS',true],['KeyS',false],['KeyZ',false]],'Multi-touch two-hand simultaneous input works cleanly');

 // Dynamic situation: doorway changes Jump to Enter.
 await page.evaluate(()=>reset({canEnter:true,enterName:'Hut'}));
 assert.equal(await page.locator('[data-slot="enter"] span').textContent(),'Enter');
 await page.evaluate(()=>tapBtn('[data-slot="enter"]'));
 assert.deepEqual(await downs(),['KeyS'],'Enter button sends KeyS');

 // Dynamic situation: carrying item with activation + Drop.
 await page.evaluate(()=>reset({itemCount:1,itemName:'Dynamite',itemActivatable:true,itemActivate:'Place'}));
 assert.equal(await page.locator('[data-slot="activate"] span').textContent(),'Place');
 assert.equal(await page.locator('[data-slot="drop"]').count(),1,'Drop appears when carrying an item');
 await page.evaluate(()=>tapBtn('[data-slot="activate"]'));
 assert.deepEqual(await downs(),['KeyD','KeyD'],'Activate sends original double Dig');
 await page.evaluate(()=>{events=[];tick(120);tapBtn('[data-slot="drop"]');});
 assert.deepEqual(await downs(),['KeyX','KeyX','KeyA'],'Drop sends original double Down then Throw');

 // Dynamic situation: Grab / Build / Chop.
 await page.evaluate(()=>reset({canGrab:true,grabName:'Lorry',canChop:true,chopName:'Tree'}));
 await page.evaluate(()=>{tapBtn('[data-slot="grab"]');tick(120);tapBtn('[data-slot="chop"]');});
 assert.deepEqual(await downs(),['KeyX','KeyX','KeyD','KeyD'],'Grab sends double Down and Chop sends double Dig');

 // Dynamic situation: Digging (steer left/right, Collect toggle, middle Stop).
 await page.evaluate(()=>reset({procedure:5,digging:true,digMaterial:false}));
 assert.equal(await page.locator('[data-slot="dig-collect"]').count(),1);
 await page.evaluate(()=>{tapBtn('[data-slot="dig-left"]');tapBtn('[data-slot="dig-right"]');tapBtn('[data-slot="dig-collect"]');tapCanvas(195,400);});
 assert.deepEqual(await downs(),['KeyZ','KeyC','KeyD','KeyX'],'Digging steers, toggles material collection, and stops on middle tap');

 // Dynamic situation: Climbing a wall (middle tap holds wall instead of sliding down!).
 await page.evaluate(()=>reset({procedure:3,facing:0}));
 assert.equal(await page.locator('[data-slot="scale-left"] span').textContent(),'Hold');
 assert.equal(await page.locator('[data-slot="scale-right"] span').textContent(),'Jump off');
 await page.evaluate(()=>{tapBtn('[data-slot="scale-up"]');tapBtn('[data-slot="scale-down"]');tapCanvas(195,400);});
 assert.deepEqual(await downs(),['KeyS','KeyX','KeyZ'],'Wall climb maps Up/Down and middle tap holds on left wall');

 // Dynamic situation: Hangling on ceiling (middle tap holds instead of dropping!).
 await page.evaluate(()=>reset({procedure:4}));
 await page.evaluate(()=>{tapCanvas(195,400);tapBtn('[data-slot="hangle-drop"]');});
 assert.deepEqual(await downs(),['KeyS','KeyX'],'Hangling middle tap holds safely and Let go drops');

 // Dynamic situation: Swimming (Swim up above Dive).
 await page.evaluate(()=>reset({procedure:6,itemCount:1,itemName:'Gold'}));
 const swimUp=await page.locator('[data-slot="swim-up"]').boundingBox();
 const swimDown=await page.locator('[data-slot="swim-down"]').boundingBox();
 assert(swimUp.y<swimDown.y,'Swim up sits physically above Dive');
 await page.evaluate(()=>{tapBtn('[data-slot="swim-up"]');tapBtn('[data-slot="swim-down"]');tapBtn('[data-slot="drop"]');});
 assert.deepEqual(await downs(),['KeyS','KeyX','KeyA']);

 // Dynamic situation: Pushing a vehicle (custom controls + Let go).
 await page.evaluate(()=>reset({procedure:10,push:{name:'Cannon',canPut:true,canGet:false,canEnter:false,controls:{throw:'Fire',dig:'Aim'}}}));
 assert.equal(await page.locator('[data-slot="push-throw"] span').textContent(),'Fire');
 await page.evaluate(()=>{tapBtn('[data-slot="push-throw"]');tick(120);tapBtn('[data-slot="ungrab"]');});
 assert.deepEqual(await downs(),['KeyA','KeyX','KeyX'],'Push uses custom label and Let go sends double Down');

 // Dynamic situation: Inside a base (Buy, Sell, Put, Exit; middle tap does not exit!).
 await page.evaluate(()=>reset({contained:true,itemCount:1,itemName:'Gold',container:{name:'Hut',canBuy:true,canSell:true,hasItems:true,downOverride:false,downDouble:false,leftOverride:false,rightOverride:false,controls:{}}}));
 await page.evaluate(()=>{tapCanvas(195,400);});
 assert.deepEqual(await downs(),[],'Middle tap inside a building does not accidentally exit');
 await page.evaluate(()=>{tapBtn('[data-slot="contained-buy"]');tapBtn('[data-slot="contained-sell"]');tapBtn('[data-slot="contained-throw"]');tapBtn('[data-slot="contained-exit"]');});
 assert.deepEqual(await downs(),['KeyS','KeyD','KeyA','KeyX']);

 // Dynamic situation: Native menu open (middle tap passes through to canvas for menu clicks!).
 await page.evaluate(()=>reset({menu:true}));
 await page.evaluate(()=>{tapCanvas(195,400);tapBtn('[data-slot="menu-ok"]');tapBtn('[data-slot="menu-close"]');});
 assert.equal(await page.evaluate(()=>canvasClicks),1,'Native menu receives direct canvas taps');
 assert.deepEqual(await downs(),['KeyA','KeyD'],'Menu Select and Close buttons work');

 // Dynamic situation: Multiple Clonks show Prev/Next crew switchers.
 await page.evaluate(()=>reset({crewCount:3}));
 assert.equal(await page.locator('[data-slot="crew-prev"]').count(),1);
 assert.equal(await page.locator('[data-slot="crew-next"]').count(),1);
 await page.evaluate(()=>{tapBtn('[data-slot="crew-prev"]');tapBtn('[data-slot="crew-next"]');});
 assert.deepEqual(await downs(),['KeyQ','KeyE']);

 // Switching to Tap hides 2-Hand overlay and guards classic pad gaps too.
 await page.getByRole('radio',{name:'Tap',exact:true}).check();
 assert.equal(await page.locator('#twohand-controls').isVisible(),false);
 assert.equal(await page.evaluate(()=>localStorage.getItem('neoclonk.touch.movement-mode')),'tap');
 await page.evaluate(()=>{
  canvasClicks=0;
  const pad=document.getElementById('touchpad'),b=pad.getBoundingClientRect();
  pad.dispatchEvent(new PointerEvent('pointerdown',{pointerId:7,pointerType:'touch',clientX:b.left+1,clientY:b.top+1,bubbles:true,cancelable:true}));
 });
 assert.equal(await page.evaluate(()=>canvasClicks),0,'Classic pad gap taps do not reach canvas');

 console.log(`PASS ${kind}: 2-Hand migration, movement, middle stop + debounce, gap shields, multi-touch, all dynamic situations, menus, and crew visibility`);
}finally{await browser.close();}
