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
var S = {stick:null, latched:{}, lastCar:null};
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
setInterval(function(){ var c=inCar(); if (S.lastCar!==null && c!==S.lastCar) S.latched={}; S.lastCar=c;
  if (!active()) { S.latched={}; } }, 300);
window.__aa = {
  active: function(){ return active(); },
  state: function(){ return JSON.stringify({active:active(), car:inCar(), latched:Object.keys(S.latched)}); },
  tap: function(px,py,W){
    if (!active()) return 'native';
    var k=innerWidth/W, x=px*k, y=py*k;
    var el=document.elementFromPoint(x,y), b=el && el.closest ? el.closest('.t-btn') : null;
    if (!b) return 'native';
    var code=b.dataset.code;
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
    var k=innerWidth/W; st.dx+=dpx*k; st.dy+=dpy*k;
    var r=Math.hypot(st.dx,st.dy), R=56;
    if (r>R) { st.dx=st.dx/r*R; st.dy=st.dy/r*R; }
    fire(st.s,'pointermove',11,st.ox+st.dx,st.oy+st.dy);
  },
  stickEnd: function(){
    var st=S.stick; if (!st) return;
    fire(st.s,'pointerup',11,st.ox+st.dx,st.oy+st.dy); S.stick=null;
  },
  releaseAll: function(){ __aa.stickEnd(); for (var k in S.latched) unlatch(k); }
};
return 'ok';
})();
""".trimIndent()
}
