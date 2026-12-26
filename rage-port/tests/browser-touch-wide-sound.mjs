// Live Rage & Planet checks for Wide touch mode, gap/map tap suppression, and top-bar Sound button + mobile audio unlock.
import {chromium,webkit} from '../../web/node_modules/playwright/index.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const kind=process.env.BROWSER||'chromium';
const base=process.env.GAME_URL||'http://127.0.0.1:3906';
const out=`rage-port/outputs/touch-wide-sound-${kind}`;
await mkdir(out,{recursive:true});

const browser=await(kind==='webkit'?webkit:chromium).launch(
 kind==='webkit'
  ?{headless:true,env:{...process.env,LIBGL_ALWAYS_SOFTWARE:'1'}}
  :{headless:true,executablePath:'/opt/google/chrome/chrome',args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']}
);
let activePage;
const report={browser:kind,engines:[]};
const intersects=(a,b)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;

try{
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 for(const engine of (process.env.ENGINE?[process.env.ENGINE]:['rage','planet'])){
  const page=activePage=await context.newPage();
  const r={engine,errors:[],checks:[]};
  report.engines.push(r);
  page.on('pageerror',e=>r.errors.push(String(e)));
  await page.addInitScript(()=>{Date.now=()=>1770000000000;});
  await page.goto(base+(engine==='rage'
   ?'/rage/index.html?scenario=worlds.c4f/goldmine.c4s&play=1&touch=1'
   :'/planet/index.html?scenario=planet-official/easy.c4f/goldmine.c4s'));
  await page.waitForFunction(e=>e==='rage'?window.__rageBrowser?.getState().ready:window.__planetBrowser?.state().ready,engine,{timeout:90000});
  await page.evaluate(()=>{const b=Date.now(),s=performance.now();Date.now=()=>b+performance.now()-s;});
  // Wait for scenario startup (Clonk exits starting cabin and settles on ground).
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[]))?.aimValid,null,{timeout:20000});
  await page.waitForTimeout(700);

  const state=()=>page.evaluate(()=>JSON.parse(Module.ccall('nc_browser_state','string',[],[])));
  const crew=async()=>(await state()).players.find(p=>p.local).cursor;

  // 1) Verify only Tap & Hold radios + Wide checkbox exist.
  assert.equal(await page.getByRole('radio').count(),2,'Only Tap and Hold movement modes exist');
  const wideBox=page.getByRole('checkbox',{name:'Wide buttons'});
  if(engine==='planet'&&!process.env.ENGINE)assert.equal(await wideBox.isChecked(),true,'Wide preference persists from Rage to Planet');
  else assert.equal(await wideBox.isChecked(),false,'Wide starts off by default');

  // 2) Verify Sound button in top bar fits cleanly at 360px, 390px, and 844px without overlapping header buttons!
  const soundBtn=page.locator('#sound-toggle');
  assert.equal(await soundBtn.isVisible(),true,'Sound button is visible in the top bar');
  for(const [label,w,h]of [['narrow-360',360,780],['portrait-390',390,844],['landscape-844',844,390]]){
   await page.setViewportSize({width:w,height:h});
   await page.waitForTimeout(180);
   const sb=await soundBtn.boundingBox();
   const exitBox=await page.locator(engine==='rage'?'#game-exit':'#exit').boundingBox();
   const zoomBox=await page.locator('#zoom-out').boundingBox();
   assert(sb.x>=0&&sb.y>=0&&sb.x+sb.width<=w,'Sound button fits inside '+label);
   assert(!intersects(sb,exitBox),'Sound button clears Exit in '+label);
   assert(!intersects(sb,zoomBox),'Sound button clears Zoom in '+label);
   if(engine==='rage'){
    const logoBox=await page.locator('#main-menu').boundingBox();
    assert(!intersects(sb,logoBox),'Sound button clears Rage logo in '+label);
   }
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(200);
  r.checks.push('Top-bar Sound button fits cleanly at 360px, 390px, and 844px');

  // 3) Verify Sound button unlocks a suspended mobile AudioContext on first tap (without muting), then mutes & unmutes!
  const hasCtx=await page.evaluate(()=>window.__neoclonkAudio.getState().states.length>0);
  assert(hasCtx,'Engine created a live WebAudio AudioContext');
  if(kind==='chromium'){
   // Simulate mobile autoplay suspension:
   await page.evaluate(async()=>{
    const ctxs=[window.SDL?.audioContext,...(window.miniaudio?.devices||[]).map(d=>d?.webaudio)].filter(Boolean);
    for(const c of ctxs)if(c.state==='running')await c.suspend();
    window.__neoclonkAudio.sync();
   });
   await page.waitForFunction(()=>window.__neoclonkAudio.getState().locked===true,null,{timeout:3000});
   assert.equal(await soundBtn.getAttribute('data-audio-state'),'locked','Locked state cues user to tap');
   // First tap unlocks instead of muting!
   await soundBtn.click();
   await page.waitForFunction(()=>window.__neoclonkAudio.getState().states.every(s=>s==='running')&&!window.__neoclonkAudio.getState().muted,null,{timeout:4000});
   assert.equal(await soundBtn.getAttribute('data-audio-state'),'on');
   // Next tap mutes cleanly (suspends context & persists).
   await soundBtn.click();
   await page.waitForFunction(()=>window.__neoclonkAudio.getState().muted===true&&window.__neoclonkAudio.getState().states.every(s=>s==='suspended'),null,{timeout:4000});
   assert.equal(await soundBtn.getAttribute('data-audio-state'),'muted');
   assert.equal(await page.evaluate(()=>localStorage.getItem('neoclonk.audio.muted')),'1');
   // Tap again unmutes and resumes!
   await soundBtn.click();
   await page.waitForFunction(()=>window.__neoclonkAudio.getState().muted===false&&window.__neoclonkAudio.getState().states.every(s=>s==='running'),null,{timeout:4000});
   assert.equal(await page.evaluate(()=>localStorage.getItem('neoclonk.audio.muted')),'0');
  }else{
   // Headless Linux WebKit without a sound daemon can stall ctx.suspend() promises; verify toggle + persistence cleanly.
   if(await soundBtn.getAttribute('data-audio-state')==='locked')await soundBtn.click();
   await soundBtn.click();
   assert.equal(await soundBtn.getAttribute('data-audio-state'),'muted');
   assert.equal(await page.evaluate(()=>localStorage.getItem('neoclonk.audio.muted')),'1');
   await soundBtn.click();
   assert.equal(await page.evaluate(()=>localStorage.getItem('neoclonk.audio.muted')),'0');
  }
  r.checks.push('Sound button unlocks suspended mobile AudioContext, mutes, and unmutes');

  // 4) Toggle Wide ON and verify full-width buttons, gap/map tap suppression, movement, and screenshots!
  if(!await wideBox.isChecked())await wideBox.check();
  await page.waitForTimeout(250);
  const padPortrait=await page.locator('#touchpad').boundingBox();
  assert(padPortrait.width>=390-24,`Wide pad spans full width in ${engine} portrait (got ${padPortrait.width})`);
  assert(padPortrait.x<=12&&padPortrait.x+padPortrait.width>=378,'Wide pad hugs both left and right edges');

  // Tap in the gap between Wide buttons AND tap open map -> ZERO MoveTo!
  const beforeGap=await crew();
  await page.touchscreen.tap(padPortrait.x+2,padPortrait.y+padPortrait.height-2);
  await page.touchscreen.tap(195,260);
  await page.waitForTimeout(450);
  const afterGap=await crew();
  assert.equal(afterGap.x,beforeGap.x,'Wide pad gap taps and open map taps must not move Clonk');
  if(Array.isArray(afterGap.commands))assert.equal(afterGap.commands.length,0,'No MoveTo command queued');
  r.checks.push('Wide pad spans full width and ignores gap/map taps');

  // Verify movement works on the Wide buttons (Right + Stop).
  await page.locator('#touchpad [data-code="KeyC"]').tap();
  await page.waitForFunction(x=>JSON.parse(Module.ccall('nc_browser_state','string',[],[])).players.find(p=>p.local).cursor.x>x+20,afterGap.x,{timeout:5000});
  await page.locator('#touchpad [data-code="KeyX"]').tap();
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).commandDirection===0,null,{timeout:2500});
  r.checks.push('Wide pad movement and Stop work');

  // Verify Rage native menu rises cleanly ABOVE the Wide pad and stays tappable!
  if(engine==='rage'){
   await page.evaluate(()=>{
    const objs=JSON.parse(Module.ccall('nc_browser_objects','string',['number','number','number'],[0,0,0]));
    const hut=objs.find(o=>o.id==='HUT2'&&o.owner===0);
    Module.ccall('nc_browser_command','number',['number','number','number','number','number','number','number','number'],[0,3,hut.number,0,0,0,0,0]);
   });
   await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_state','string',[],[])).players[0].cursor.contained>0,null,{timeout:12000});
   await page.locator('#touchpad [data-code="KeyS"]').tap();
   await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).menu&&!document.querySelector('[data-code=KeyQ]').hidden,null,{timeout:4000});
   await page.waitForTimeout(250);
   const menu=(await page.evaluate(()=>JSON.parse(Module.ccall('nc_browser_menus','string',[],[])))).find(m=>m.objectMenu);
   assert.ok(menu,'Native Buy menu opened in Wide mode');
   const padNow=await page.locator('#touchpad').boundingBox();
   assert(!intersects(menu,padNow),'Native menu sits clear above Wide pad');
   await page.screenshot({path:`${out}/rage-wide-menu-portrait.png`});
   const flint=menu.items.find(i=>i.id==='FLNT');
   const wealthBefore=(await state()).players[0].wealth;
   await page.touchscreen.tap(flint.x+flint.width/2,flint.y+flint.height/2);
   await page.waitForFunction(w=>JSON.parse(Module.ccall('nc_browser_state','string',[],[])).players[0].wealth<w,wealthBefore,{timeout:4000});
   // Stay outside original C4FullScreen's 400ms double-click window before tapping the close icon.
   await page.waitForTimeout(450);
   const open=(await page.evaluate(()=>JSON.parse(Module.ccall('nc_browser_menus','string',[],[])))).find(m=>m.objectMenu);
   await page.touchscreen.tap(open.x+open.width-10,open.y+10);
   await page.waitForFunction(()=>!JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).menu,null,{timeout:3000});
   await page.locator('#touchpad [data-code="KeyX"]').tap();
   await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_state','string',[],[])).players[0].cursor.contained===0,null,{timeout:4000});
   r.checks.push('Native menu sits clear above Wide pad and stays directly tappable');
  }

  // Capture portrait & landscape screenshots in Wide mode!
  for(const [name,width,height]of [['portrait',390,844],['landscape',844,390]]){
   await page.setViewportSize({width,height});
   await page.waitForTimeout(300);
   const pad=await page.locator('#touchpad').boundingBox();
   assert(pad.width>=width-24,`Wide pad spans full width in ${engine} ${name}`);
   assert(pad.y>=0&&pad.y+pad.height<=height,`Wide pad fits vertically in ${engine} ${name}`);
   await page.screenshot({path:`${out}/${engine}-wide-${name}.png`});
  }

  assert.deepEqual(r.errors,[]);
  await page.close();
 }
 report.passed=true;
}catch(e){
 report.failure=String(e.stack||e);
 process.exitCode=1;
 if(activePage){try{await activePage.screenshot({path:`${out}/failure.png`});}catch{}}
}finally{
 await writeFile(`${out}/report.json`,JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
 await browser.close();
}
