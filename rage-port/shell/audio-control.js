/* Shared top-bar sound control and reliable mobile WebAudio unlock for Rage and Planet. */
'use strict';
window.NeoclonkAudio = {
 create({button, onAfterClick = () => {}} = {}) {
  const storageKey = 'neoclonk.audio.muted';
  // Valid 46-byte 8 kHz 16-bit mono silent WAV used to wake iOS Safari audio sessions.
  const silentWav = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQIAAAAAAA==';
  let muted = false;
  try { muted = localStorage.getItem(storageKey) === '1'; } catch {}
  const observed = new WeakSet();
  let silentAudio = null, lastWake = 0;

  const iconOn = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 4V5L7 9H3zm12.5 3a3.5 3.5 0 0 0-2-3.16v6.32A3.5 3.5 0 0 0 15.5 12zm-2-7.45v2.06a6 6 0 0 1 0 10.78v2.06a8 8 0 0 0 0-14.9z"/></svg>';
  const iconOff = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 4V5L7 9H3zm13.5 3 2.75-2.75-1.41-1.41L15.09 10.6 12.34 7.84l-1.41 1.41L13.68 12l-2.75 2.75 1.41 1.41 2.75-2.75 2.75 2.75 1.41-1.41L16.5 12z"/></svg>';
  const iconLocked = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 9v6h4l5 4V5L7 9H3zm12.5 3a3.5 3.5 0 0 0-2-3.16v6.32A3.5 3.5 0 0 0 15.5 12z"/><circle cx="19" cy="6" r="3" fill="#ffdf6b"/></svg>';

  function getContexts() {
   const out = [];
   if (window.SDL?.audioContext) out.push(window.SDL.audioContext);
   const devices = window.miniaudio?.devices;
   if (Array.isArray(devices)) {
    for (const device of devices) if (device?.webaudio) out.push(device.webaudio);
   }
   return [...new Set(out)];
  }

  function observeContexts(contexts) {
   for (const ctx of contexts) {
    if (observed.has(ctx)) continue;
    observed.add(ctx);
    ctx.addEventListener?.('statechange', repaint);
   }
  }

  function syncMediaElements() {
   const media = window.SDL?.music?.audio;
   if (media && typeof HTMLMediaElement !== 'undefined' && media instanceof HTMLMediaElement) {
    media.muted = muted;
   }
  }

  function needsUnlock(contexts = getContexts()) {
   if (muted || !contexts.length) return false;
   return contexts.some(ctx => ctx.state !== 'running');
  }

  function repaint() {
   const contexts = getContexts();
   observeContexts(contexts);
   syncMediaElements();
   if (!button) return;
   const locked = needsUnlock(contexts);
   button.classList.toggle('muted', muted);
   button.classList.toggle('needs-unlock', locked);
   button.dataset.audioState = muted ? 'muted' : locked ? 'locked' : 'on';
   button.setAttribute('aria-pressed', muted ? 'true' : 'false');
   const label = muted ? 'Unmute sound' : locked ? 'Enable sound' : 'Mute sound';
   button.setAttribute('aria-label', label);
   button.title = muted ? 'Sound off (tap to unmute)' : locked ? 'Tap to enable sound' : 'Sound on (tap to mute)';
   const nextIcon = muted ? iconOff : locked ? iconLocked : iconOn;
   if (button._icon !== nextIcon) { button._icon = nextIcon; button.innerHTML = nextIcon; }
  }

  function wakeMobileSession(explicit) {
   // iOS 17+ Safari routes WebAudio through the playback channel (audible even with Silent switch).
   if ('audioSession' in navigator) {
    try { navigator.audioSession.type = 'playback'; } catch {}
   }
   if (!explicit) return;
   const now = performance.now();
   if (now - lastWake < 250) return;
   lastWake = now;
   try {
    if (!silentAudio) {
     silentAudio = new Audio(silentWav);
     silentAudio.setAttribute('playsinline', '');
     silentAudio.volume = 0.01;
    }
    silentAudio.currentTime = 0;
    const p = silentAudio.play();
    if (p && typeof p.catch === 'function') p.catch(() => {});
   } catch {}
  }

  function unlock(explicit = false) {
   if (muted) return false;
   wakeMobileSession(explicit);
   const contexts = getContexts();
   observeContexts(contexts);
   const miniaudioDevices = Array.isArray(window.miniaudio?.devices)
    ? window.miniaudio.devices.filter(device => device?.webaudio && device.state === window.miniaudio.device_state?.started && device.webaudio.state !== 'running')
    : [];
   const notifyUnlocked = pDevice => {
    const fn = window.Module?._ma_device__on_notification_unlocked || window._ma_device__on_notification_unlocked;
    if (typeof fn === 'function' && pDevice) {
     try { fn(pDevice); } catch {}
    }
   };
   let resumed = false;
   for (const ctx of contexts) {
    if (ctx.state !== 'running') {
     resumed = true;
     const devicesForCtx = miniaudioDevices.filter(device => device.webaudio === ctx);
     const onResumed = () => {
      for (const device of devicesForCtx) notifyUnlocked(device.pDevice);
      repaint();
     };
     try {
      const p = ctx.resume();
      if (p && typeof p.then === 'function') p.then(onResumed, repaint);
      else onResumed();
     } catch {}
     // One-sample silent buffer reliably wakes WebKit audio hardware inside a user gesture.
     try {
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate || 24000);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
     } catch {}
    }
   }
   syncMediaElements();
   repaint();
   return resumed;
  }

  function enforceMuteState() {
   const contexts = getContexts();
   observeContexts(contexts);
   syncMediaElements();
   if (muted) {
    for (const ctx of contexts) {
     if (ctx.state === 'running') {
      try {
       const p = ctx.suspend();
       if (p && typeof p.then === 'function') p.then(repaint, repaint);
      } catch {}
     }
    }
   }
   repaint();
  }

  function setMuted(value) {
   muted = Boolean(value);
   try { localStorage.setItem(storageKey, muted ? '1' : '0'); } catch {}
   if (muted) enforceMuteState();
   else unlock(true);
  }

  if (button) {
   button.addEventListener('click', event => {
    event.preventDefault();
    if (muted) setMuted(false);
    else if (needsUnlock()) unlock(true);
    else setMuted(true);
    onAfterClick();
   });
  }

  // Persistent capture-phase unlockers replace Emscripten/miniaudio one-shot handlers
  // that drop out during loading or fail on iOS touchstart / prevented pointerdowns.
  function onGesture(event) {
   if (button && button.contains(event.target)) return;
   if (muted) { enforceMuteState(); return; }
   const contexts = getContexts();
   if (contexts.some(ctx => ctx.state !== 'running')) unlock(event.type === 'pointerup' || event.type === 'touchend' || event.type === 'click');
   else if ('audioSession' in navigator) {
    try { if (navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch {}
   }
  }
  for (const name of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']) {
   window.addEventListener(name, onGesture, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', () => {
   if (!document.hidden) {
    if (muted) enforceMuteState();
    else unlock(false);
   }
  });
  window.addEventListener('pageshow', () => { if (muted) enforceMuteState(); else unlock(false); });

  let timer = setInterval(() => {
   if (document.hidden) return;
   if (muted) enforceMuteState();
   else repaint();
  }, 1000);
  window.addEventListener('pagehide', () => clearInterval(timer));
  window.addEventListener('pageshow', event => {
   if (event.persisted) {
    timer = setInterval(() => { if (!document.hidden) { if (muted) enforceMuteState(); else repaint(); } }, 1000);
   }
  });

  repaint();
  const api = {
   unlock,
   setMuted,
   sync: enforceMuteState,
   getState: () => {
    const contexts = getContexts();
    return { muted, locked: needsUnlock(contexts), states: contexts.map(c => c.state) };
   }
  };
  window.__neoclonkAudio = api;
  return api;
 }
};
