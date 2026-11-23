package com.shaymark.aawebview

/**
 * JavaScript injected into City Pulse (biobeat-pulse-city.vercel.app) by the car renderer only.
 * It does not change the site; it drives the game's own on-screen controls with PointerEvents
 * so that, despite Android Auto giving us only single-finger gestures:
 *  - the walk/steer stick is pressed exactly at the joystick's real on-screen centre,
 *  - GAS / BRAKE / DRIFT (hold buttons) become tap-to-toggle while in a vehicle,
 *  - other buttons (JUMP, E, F, CAM, ...) get a proper short press,
 *  - stick and buttons use separate pointer ids, so walking + jumping can overlap.
 */
object CityPulseBridge {
    const val HOST_PREFIX = "biobeat-pulse-city"

    val JS = """
(function(){
if (window.__aa) return 'ok';
var IDS = {KeyW:21, KeyS:22, Space:23};
var S = {stick:null, latched:{}, lastCar:null, pedal:0, pw:{}, lastMove:0, cycSign:0, cycT0:0};
// Analog pedal (car only), cruise style: drag up = more gas, down = less, past zero = brake/reverse.
// The level stays after the finger lifts; a tap on an empty spot resets to coast.
var PEDAL_RANGE = 140;  // CSS px of vertical drag from 0 to full throttle/brake
var DEAD = 0.08;        // |pedal| below this = coast
var FULL = 0.95;        // |pedal| above this = button held continuously
var CYCLE = 4000;       // ms per PWM cycle: GAS held for pedal*CYCLE, released for the rest (75% = 3s on, 1s off)
var PW = {KeyW:31, KeyS:32};
function root(){ return document.getElementById('touch'); }
function active(){ var t=root(); return !!(t && !t.classList.contains('hidden') && !t.classList.contains('kbd')); }
function inCar(){ var t=root(); return !!(t && t.classList.contains('car')); }
function center(el){ var r=el.getBoundingClientRect(); return [r.left+r.width/2, r.top+r.height/2]; }
function fire(el,type,id,x,y){
  el.dispatchEvent(new PointerEvent(type,{pointerId:id,pointerType:'touch',isPrimary:false,
    bubbles:true,cancelable:true,composed:true,clientX:x,clientY:y,button:0,buttons:type==='pointerup'?0:1}));
}
function unlatch(code){ var b=S.latched[code]; if(!b) return; var c=center(b); fire(b,'pointerup',IDS[code],c[0],c[1]); delete S.latched[code]; }
function press(b,ms){ var c=center(b), id=40+Math.floor(Math.random()*900);
  fire(b,'pointerdown',id,c[0],c[1]); setTimeout(function(){ fire(b,'pointerup',id,c[0],c[1]); }, ms); }
function carBtn(code){ var t=root(); return t ? t.querySelector('.t-btn.car-only[data-code="'+code+'"]') : null; }
function pwSet(code,want,force){
  if (S.latched[code] && !force) return;
  if (!!S.pw[code]===want) return;
  var b=carBtn(code); if (!b) { S.pw[code]=false; return; }
  var c=center(b); fire(b, want?'pointerdown':'pointerup', PW[code], c[0], c[1]); S.pw[code]=want;
}
function stickRelease(){ var st=S.stick; if (!st) return; fire(st.s,'pointerup',11,st.ox+st.dx,st.oy+st.dy); S.stick=null; }
function pedalReset(){ S.pedal=0; pwSet('KeyW',false,true); pwSet('KeyS',false,true); bar(); }
var barEl=null, fillEl=null;
function bar(){
  if (!barEl) {
    barEl=document.createElement('div'); fillEl=document.createElement('div');
    barEl.style.cssText='position:fixed;left:6px;top:35%;height:30%;width:12px;border-radius:6px;'+
      'background:rgba(16,13,52,.55);border:2px solid rgba(255,255,255,.35);z-index:99999;pointer-events:none;display:none';
    fillEl.style.cssText='position:absolute;left:0;right:0;border-radius:4px';
    barEl.appendChild(fillEl); document.body.appendChild(barEl);
  }
  var show=active() && inCar(); barEl.style.display=show?'block':'none'; if (!show) return;
  var v=S.pedal, h=Math.min(1,Math.abs(v))*50;
  if (v>DEAD) { fillEl.style.background='#3ecb80'; fillEl.style.bottom='50%'; fillEl.style.top=''; fillEl.style.height=h+'%'; }
  else if (v<-DEAD) { fillEl.style.background='#ff5a5a'; fillEl.style.top='50%'; fillEl.style.bottom=''; fillEl.style.height=h+'%'; }
  else { fillEl.style.background='#fff'; fillEl.style.top='49%'; fillEl.style.bottom=''; fillEl.style.height='2%'; }
}
setInterval(function(){ var c=inCar();
  // Leaving/entering the car or losing the touch UI: release everything so the car never drives unattended.
  if (S.lastCar!==null && c!==S.lastCar) { for (var k in S.latched) unlatch(k); S.latched={}; pedalReset(); S.pw={}; stickRelease(); }
  S.lastCar=c; if (!active() && S.stick) stickRelease();
  if (!active() && (S.pedal!==0 || Object.keys(S.latched).length)) { for (var k2 in S.latched) unlatch(k2); S.latched={}; pedalReset(); S.pw={}; } }, 300);
setInterval(function(){
  if (!active() || !inCar()) return;
  var now=performance.now();
  var v=S.pedal, a=Math.abs(v), sign=v>DEAD?1:(v<-DEAD?-1:0);
  if (sign!==S.cycSign) { S.cycSign=sign; S.cycT0=now; }          // new gas/brake phase starts ON immediately
  var t=((now-S.cycT0)%CYCLE)/CYCLE;
  var on = a>=FULL || (a>DEAD && t<a);
  pwSet('KeyW', v>DEAD && on); pwSet('KeyS', v<-DEAD && on);
}, 15);
window.__aa = {
  active: function(){ return active(); },
  state: function(){ return JSON.stringify({active:active(), car:inCar(), latched:Object.keys(S.latched), pedal:S.pedal}); },
  tap: function(px,py,W){
    if (!active()) return 'native';
    var k=innerWidth/W, x=px*k, y=py*k;
    var el=document.elementFromPoint(x,y), b=el && el.closest ? el.closest('.t-btn') : null;
    if (!b) { if (inCar()) { if (S.pedal!==0) pedalReset(); } else if (S.stick) { stickRelease(); return 'stopped'; } return 'native'; }  // tap empty = coast / stop walking
    var code=b.dataset.code;
    if (inCar() && (code==='KeyW' || code==='KeyS')) pedalReset();
    if (inCar() && IDS[code]) {
      if (S.latched[code]) { unlatch(code); return 'off'; }
      if (code==='KeyW') unlatch('KeyS');
      if (code==='KeyS') unlatch('KeyW');
      var c=center(b); fire(b,'pointerdown',IDS[code],c[0],c[1]); S.latched[code]=b; return 'on';
    }
    press(b, b.dataset.act ? 60 : 180); return 'tap';
  },
  jump: function(){
    if (!active() || inCar()) return 'no';
    var b=root().querySelector('.t-btn.foot-only.b-main'); if (!b) return 'no';
    press(b,180); return 'tap';
  },
  stickStart: function(){
    if (!active()) return 'native';
    var t=root(), s=t.querySelector('.t-surface'), base=t.querySelector('.t-base');
    if (!s || !base) return 'native';
    if (S.stick) return 'ok';
    var c=center(base);
    S.stick={s:s, ox:c[0], oy:c[1], dx:0, dy:0};
    fire(s,'pointerdown',11,c[0],c[1]); return 'ok';
  },
  stickMove: function(dpx,dpy,W){
    var st=S.stick; if (!st) return;
    var k=innerWidth/W, ddx=dpx*k, ddy=dpy*k;
    if (inCar()) {
      // Vertical drag moves the pedal (kept after the finger lifts); horizontal drag steers.
      S.pedal=Math.max(-1, Math.min(1, S.pedal - ddy/PEDAL_RANGE)); S.lastMove=performance.now();
      if (S.pedal>0 && S.latched.KeyS) unlatch('KeyS');
      if (S.pedal<0 && S.latched.KeyW) unlatch('KeyW');
      bar(); st.dx+=ddx; st.dy=0;
    } else { st.dx+=ddx; st.dy+=ddy; }
    var r=Math.hypot(st.dx,st.dy), R=56;
    if (r>R) { st.dx=st.dx/r*R; st.dy=st.dy/r*R; }
    fire(st.s,'pointermove',11,st.ox+st.dx,st.oy+st.dy);
  },
  stickEnd: function(){
    if (!S.stick) return;
    if (active() && !inCar()) return 'held';   // walking cruise: keep the stick at its offset until a tap on empty space
    stickRelease();
  },
  stickRelease: function(){ stickRelease(); },
  fling: function(){ return (active() && inCar()) ? 'car' : 'foot'; },  // fling ends steering only; pedal keeps cruising
  pedal: function(v){ if (v===undefined) return S.pedal; S.pedal=Math.max(-1,Math.min(1,v)); S.lastMove=performance.now(); bar(); return S.pedal; },
  touch: function(){ S.lastMove=performance.now(); },
  releaseAll: function(){ stickRelease(); for (var k in S.latched) unlatch(k); pedalReset(); }
};
return 'ok';
})();
""".trimIndent()
}
