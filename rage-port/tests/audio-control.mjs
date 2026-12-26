import {chromium,webkit} from '../../web/node_modules/playwright/index.mjs';
import assert from 'node:assert/strict';

const kind=process.env.BROWSER||'chromium';
const browser=await(kind==='webkit'?webkit:chromium).launch(kind==='webkit'?{headless:true}:{headless:true,executablePath:'/opt/google/chrome/chrome',args:['--no-sandbox']});
try{
 const page=await browser.newPage();
 await page.route('http://audio.test/**',r=>r.fulfill({contentType:'text/html',body:'<button id="sound-toggle" type="button"></button><button id="play" type="button">Play</button>'}));
 await page.goto('http://audio.test/');
 await page.addScriptTag({path:'rage-port/shell/audio-control.js'});
 await page.evaluate(()=>{
  window.makeCtx=(initial='suspended')=>{
   const listeners=new Set();
   return {
    state:initial,sampleRate:24000,resumes:0,suspends:0,buffers:0,destination:{},
    addEventListener(type,fn){if(type==='statechange')listeners.add(fn);},
    _emit(){for(const fn of listeners)fn();},
    resume(){this.resumes++;this.state='running';this._emit();return Promise.resolve();},
    suspend(){this.suspends++;this.state='suspended';this._emit();return Promise.resolve();},
    createBuffer(){this.buffers++;return {};},
    createBufferSource(){return {connect(){},start(){}};}
   };
  };
  window.audioSessionLog=[];
  try{Object.defineProperty(navigator,'audioSession',{configurable:true,value:{_type:'auto',get type(){return this._type;},set type(v){this._type=v;window.audioSessionLog.push(v);}}});}catch{}
  window.SDL={audioContext:makeCtx('suspended')};
  window.miniaudio={device_state:{stopped:0,started:1},devices:[{state:1,pDevice:42,webaudio:makeCtx('suspended')}]};
  window.unlockedCallbacks=0;
  window._ma_device__on_notification_unlocked=()=>{window.unlockedCallbacks++;};
  window.audio=NeoclonkAudio.create({button:document.getElementById('sound-toggle')});
 });

 const btn=page.locator('#sound-toggle');
 // Initially unmuted, both contexts suspended -> button cues 'locked'.
 assert.equal(await btn.getAttribute('data-audio-state'),'locked');
 assert.equal(await btn.getAttribute('aria-label'),'Enable sound');

 // Tapping sound button while locked unlocks both Rage and Planet contexts WITHOUT muting!
 await btn.click();
 assert.equal(await btn.getAttribute('data-audio-state'),'on');
 assert.equal(await page.evaluate(()=>window.audio.getState().muted),false);
 assert.deepEqual(await page.evaluate(()=>window.audio.getState().states),['running','running']);
 assert.equal(await page.evaluate(()=>window.SDL.audioContext.buffers>=1),true,'Silent wake buffer fired');
 assert.equal(await page.evaluate(()=>window.unlockedCallbacks>=1),true,'Planet miniaudio unlock callback invoked');
 assert.equal(await page.evaluate(()=>navigator.audioSession.type),'playback','iOS audioSession switched to playback');

 // Simulate iOS screen lock ('interrupted'): persistent gesture listener recovers without removing itself!
 await page.evaluate(()=>{window.SDL.audioContext.state='interrupted';window.SDL.audioContext._emit();});
 assert.equal(await btn.getAttribute('data-audio-state'),'locked');
 await page.locator('#play').click();
 assert.equal(await btn.getAttribute('data-audio-state'),'on','Subsequent user gesture recovers interrupted iOS AudioContext');

 // Click while running -> mutes and suspends all contexts, persisted in localStorage.
 await btn.click();
 assert.equal(await btn.getAttribute('data-audio-state'),'muted');
 assert.equal(await btn.getAttribute('aria-pressed'),'true');
 assert.deepEqual(await page.evaluate(()=>window.audio.getState().states),['suspended','suspended']);
 assert.equal(await page.evaluate(()=>localStorage.getItem('neoclonk.audio.muted')),'1');

 // User gestures while muted must NOT unmute!
 await page.locator('#play').click();
 assert.equal(await btn.getAttribute('data-audio-state'),'muted');
 assert.deepEqual(await page.evaluate(()=>window.audio.getState().states),['suspended','suspended']);

 // Click while muted -> unmutes and resumes!
 await btn.click();
 assert.equal(await btn.getAttribute('data-audio-state'),'on');
 assert.deepEqual(await page.evaluate(()=>window.audio.getState().states),['running','running']);
 assert.equal(await page.evaluate(()=>localStorage.getItem('neoclonk.audio.muted')),'0');

 console.log(`PASS ${kind}: audio button unlock, iOS interrupted recovery, audioSession playback, mute/unmute, and Rage+Planet persistence`);
}finally{await browser.close();}
