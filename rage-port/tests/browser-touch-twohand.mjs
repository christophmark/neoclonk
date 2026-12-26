import {chromium,webkit} from '../../web/node_modules/playwright/index.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';

const kind=process.env.BROWSER||'chromium';
const base=process.env.GAME_URL||'http://127.0.0.1:3906';
const out=`rage-port/outputs/touch-twohand-${kind}`;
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
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[]))?.cursor>0,null,{timeout:20000});
  await page.waitForTimeout(250);

  const info=()=>page.evaluate(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])));
  const state=()=>page.evaluate(()=>JSON.parse(Module.ccall('nc_browser_state','string',[],[])));
  const crew=async()=>(await state()).players.find(p=>p.local).cursor;

  // 1) In Tap mode, tapping between buttons on the pad AND tapping the open map must NEVER send MoveTo!
  if(engine==='rage'){
   await page.getByRole('radio',{name:'Tap',exact:true}).check();
   await page.waitForTimeout(150);
   const padBox=await page.locator('#touchpad').boundingBox();
   const beforeTap=await crew();
   // Tap in the gap / edge of #touchpad AND tap open terrain on the map.
   await page.touchscreen.tap(padBox.x+2,padBox.y+padBox.height-2);
   await page.touchscreen.tap(160,300);
   await page.waitForTimeout(550);
   const afterTap=await crew();
   assert.equal(afterTap.x,beforeTap.x,'Tap mode: tapping pad gaps or the open map must not move the Clonk');
   if(Array.isArray(afterTap.commands))assert.equal(afterTap.commands.length,0,'No MoveTo command queued on map tap');
   r.checks.push('Tap mode ignores gap and map taps');
  }

  // 2) Switch to 2-Hand mode (and verify Planet inherits the shared preference).
  const radio=page.getByRole('radio',{name:'2-Hand',exact:true});
  if(engine==='planet'&&!process.env.ENGINE)assert(await radio.isChecked(),'2-Hand preference follows player to Planet');
  else await radio.check();
  await page.locator('#twohand-controls').waitFor({state:'visible'});
  await page.waitForTimeout(200);

  // Verify solo Clonk hides crew switchers, and left/right rails sit on opposite edges near bottom.
  assert.equal(await page.locator('#twohand-controls [data-slot="crew-prev"]').count(),0,'Crew switch hidden for solo Clonk');
  assert.equal(await page.locator('#twohand-controls [data-slot="crew-next"]').count(),0,'Crew switch hidden for solo Clonk');
  const leftBox=await page.locator('#touch-rail-left').boundingBox();
  const rightBox=await page.locator('#touch-rail-right').boundingBox();
  assert(leftBox.x<40&&rightBox.x+rightBox.width>350,'Left and right rails sit on opposite sides');
  assert(leftBox.y+leftBox.height>650&&rightBox.y+rightBox.height>650,'Movement anchors sit near the bottom');
  r.checks.push('2-Hand rails placed on left/right bottom with crew switch hidden');

  // 3) Tapping Right button starts continuous movement; tapping anywhere in the middle stops!
  const startCrew=await crew();
  await page.locator('[data-slot="move-right"]').tap();
  await page.waitForFunction(x=>JSON.parse(Module.ccall('nc_browser_state','string',[],[])).players.find(p=>p.local).cursor.x>x+25,startCrew.x,{timeout:5000});
  r.walkedRight=await crew();
  // Tap open middle of screen to stop!
  await page.touchscreen.tap(195,380);
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).commandDirection===0,null,{timeout:2500});
  await page.waitForTimeout(300);
  const stoppedRight=await crew();
  await page.waitForTimeout(350);
  assert.equal((await crew()).x,stoppedRight.x,'Middle tap stops horizontal movement and keeps Clonk stopped');
  r.checks.push('Right button starts continuous walk and middle tap stops');

  // 4) Tapping Left button starts moving left; middle tap stops!
  await page.locator('[data-slot="move-left"]').tap();
  await page.waitForFunction(x=>JSON.parse(Module.ccall('nc_browser_state','string',[],[])).players.find(p=>p.local).cursor.x<x-18,stoppedRight.x,{timeout:5000});
  await page.touchscreen.tap(195,320);
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).commandDirection===0,null,{timeout:2500});
  r.checks.push('Left button starts continuous walk and middle tap stops');

  // 5) Walk right clear of the hut doorway and foundation (staying on solid earth before the pond).
  const beforeWalkClear=await crew();
  await page.locator('[data-slot="move-right"]').tap();
  await page.waitForFunction(x=>{const s=JSON.parse(Module.ccall('nc_browser_state','string',[],[])),t=JSON.parse(Module.ccall('nc_browser_touch','string',[],[]));return s.players.find(p=>p.local).cursor.x>x+35&&!t.canEnter;},beforeWalkClear.x,{timeout:6000});
  await page.touchscreen.tap(195,360);
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).commandDirection===0,null,{timeout:2500});
  await page.waitForTimeout(180);

  // 6) Jump button lifts Clonk off flat ground (not entering a door).
  const beforeJump=await crew();
  await page.locator('[data-slot="jump"]').tap();
  let jumped=false;
  for(let i=0;i<14;i++){await page.waitForTimeout(45);const c=await crew(),t=await info();if(!t.contained&&c.y<beforeJump.y-3){jumped=true;break;}}
  assert(jumped,'Jump button lifts Clonk off the ground');
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).procedure===0,null,{timeout:3000});
  r.checks.push('Jump works in 2-Hand mode');

  // 7) Throw button dispatches original Throw (5).
  await page.locator('[data-slot="throw"]').tap();
  await page.waitForFunction(()=>((JSON.parse(Module.ccall('nc_browser_state','string',[],[])).players.find(p=>p.local).lastCommand)&15)===5,null,{timeout:2500});
  r.checks.push('Throw button dispatches original Throw');

  // 8) Start digging into solid earth (facing left so we stay well inside earth away from the pond), steer angle, toggle Collect, stop with middle tap!
  await page.locator('[data-slot="move-left"]').tap();
  await page.waitForTimeout(180);
  await page.touchscreen.tap(195,360);
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).commandDirection===0,null,{timeout:2500});
  await page.waitForTimeout(150);
  await page.locator('[data-slot="dig"]').tap();
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).digging,null,{timeout:4000});
  await page.locator('[data-slot="dig-collect"]').waitFor({state:'visible',timeout:3000});
  const digStart=await info();
  await page.locator('[data-slot="dig-right"]').tap();
  await page.waitForFunction(d=>{const t=JSON.parse(Module.ccall('nc_browser_touch','string',[],[]));return t.digging&&t.commandDirection<d;},digStart.commandDirection,{timeout:2500});
  await page.locator('[data-slot="dig-collect"]').tap();
  await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).digMaterial,null,{timeout:2500});
  await page.touchscreen.tap(195,360);
  await page.waitForFunction(()=>!JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).digging,null,{timeout:2500});
  r.checks.push('Digging dynamically shows Steer/Collect and stops on middle tap');

  // 8) Rage doorway -> Enter -> inside Hut (Buy/Sell/Exit) -> Buy menu clear of rails -> recruit 2nd Clonk -> crew switchers appear!
  if(engine==='rage'){
   await page.evaluate(()=>{
    const objs=JSON.parse(Module.ccall('nc_browser_objects','string',['number','number','number'],[0,0,0]));
    const hut=objs.find(o=>o.id==='HUT2'&&o.owner===0);
    if(!hut)throw Error('Missing hut');
    Module.ccall('nc_browser_command','number',['number','number','number','number','number','number','number','number'],[0,2,0,hut.x-10,hut.y+12,0,0,0]);
   });
   await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).canEnter,null,{timeout:12000});
   await page.locator('[data-slot="enter"]').waitFor({state:'visible',timeout:3000});
   r.checks.push('Jump dynamically transforms into Enter at hut doorway');
   await page.locator('[data-slot="enter"]').tap();
   await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).contained,null,{timeout:5000});
   await page.locator('[data-slot="contained-buy"]').waitFor({state:'visible',timeout:3000});
   await page.locator('[data-slot="contained-sell"]').waitFor({state:'visible',timeout:3000});
   await page.locator('[data-slot="contained-exit"]').waitFor({state:'visible',timeout:3000});
   await page.screenshot({path:`${out}/rage-contained-portrait.png`});
   r.checks.push('Inside hut dynamically shows Buy, Sell, and Exit');

   // Open Buy menu and verify it avoids both rails and is directly tappable!
   await page.locator('[data-slot="contained-buy"]').tap();
   await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).menu,null,{timeout:4000});
   await page.locator('[data-slot="menu-close"]').waitFor({state:'visible',timeout:3000});
   await page.waitForTimeout(250);
   const menu=(await page.evaluate(()=>JSON.parse(Module.ccall('nc_browser_menus','string',[],[])))).find(m=>m.objectMenu);
   assert.ok(menu,'Native Buy menu opened');
   const lr=await page.locator('#touch-rail-left').boundingBox();
   const rr=await page.locator('#touch-rail-right').boundingBox();
   assert(!intersects(menu,lr),'Native menu does not overlap left rail');
   assert(!intersects(menu,rr),'Native menu does not overlap right rail');
   await page.screenshot({path:`${out}/rage-menu-portrait.png`});
   const clnk=menu.items.find(i=>i.id==='CLNK');
   assert.ok(clnk,'Buy menu contains recruitable Clonk');
   await page.touchscreen.tap(clnk.x+clnk.width/2,clnk.y+clnk.height/2);
   await page.waitForFunction(()=>JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).crewCount>=2,null,{timeout:5000});
   await page.locator('[data-slot="menu-close"]').tap();
   await page.waitForFunction(()=>!JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).menu,null,{timeout:3000});
   await page.locator('[data-slot="contained-exit"]').tap();
   await page.waitForFunction(()=>!JSON.parse(Module.ccall('nc_browser_touch','string',[],[])).contained,null,{timeout:5000});
   await page.locator('[data-slot="crew-prev"]').waitFor({state:'visible',timeout:3000});
   await page.locator('[data-slot="crew-next"]').waitFor({state:'visible',timeout:3000});
   r.checks.push('Native menu clear of rails, directly tappable, and crew switchers appear after recruiting 2nd Clonk');
  }

  // 9) Capture portrait & landscape screenshots and check layout bounds.
  for(const [name,width,height]of [['portrait',390,844],['landscape',844,390]]){
   await page.setViewportSize({width,height});
   await page.waitForTimeout(350);
   const lr=await page.locator('#touch-rail-left').boundingBox();
   const rr=await page.locator('#touch-rail-right').boundingBox();
   const modeBox=await page.locator('#touch-movement-mode').boundingBox();
   assert(lr.x>=0&&lr.y>=0&&lr.y+lr.height<=height,`Left rail fits ${engine} ${name}`);
   assert(rr.x>=0&&rr.y>=0&&rr.x+rr.width<=width&&rr.y+rr.height<=height,`Right rail fits ${engine} ${name}`);
   assert(modeBox.y>=0&&modeBox.x>=0&&modeBox.x+modeBox.width<=width,`Mode bar fits ${engine} ${name}`);
   if(engine==='planet'){
    const exitBox=await page.locator('#exit').boundingBox(),zoomBox=await page.locator('#zoom-out').boundingBox();
    assert(!intersects(modeBox,exitBox),`Mode bar does not overlap Planet Exit in ${name}`);
    assert(!intersects(modeBox,zoomBox),`Mode bar does not overlap Planet Zoom in ${name}`);
   }
   assert(!intersects(lr,rr),`Rails never overlap in ${engine} ${name}`);
   await page.screenshot({path:`${out}/${engine}-${name}.png`});
  }

  assert.deepEqual(r.errors,[]);
  await page.close();
 }
 report.passed=true;
}catch(e){
 report.failure=String(e.stack||e);
 process.exitCode=1;
 if(activePage){
  try{
   report.diagnostics=await activePage.evaluate(()=>({
    touch:JSON.parse(Module.ccall('nc_browser_touch','string',[],[])),
    state:JSON.parse(Module.ccall('nc_browser_state','string',[],[]))
   }));
   await activePage.screenshot({path:`${out}/failure.png`});
  }catch{}
 }
}finally{
 await writeFile(`${out}/report.json`,JSON.stringify(report,null,2));
 console.log(JSON.stringify(report));
 await browser.close();
}
