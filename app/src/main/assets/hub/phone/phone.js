/* חיוג מהיר: משבצות אנשי קשר. לחיצה מחייגת (AACar.callNumber, אחרת tel:).
   אנשי הקשר ב-localStorage ומסונכרנים בין מסכים ב-BroadcastChannel + storage. */
(function () {
  'use strict';
  var S = window.CarHubPhoneStore;
  var $ = function (id) { return document.getElementById(id); };
  var bc = null, editing = false, list = [], editId = null, color = S.COLORS[0];

  function load() { list = S.normalize((function () { try { return localStorage.getItem(S.KEY); } catch (e) { return null; } })()); }
  function persist() {
    try { localStorage.setItem(S.KEY, JSON.stringify(list)); } catch (e) {}
    try { if (bc) bc.postMessage(list.length); } catch (e) {}
    render();
  }
  try { if (window.BroadcastChannel) { bc = new BroadcastChannel('carhub-phone'); bc.onmessage = function () { load(); render(); }; } } catch (e) {}
  window.addEventListener('storage', function (e) { if (!e || e.key === S.KEY || e.key === null) { load(); render(); } });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { load(); render(); checkPerm(); } });

  function initials(name) {
    var p = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '☎';
    return (p[0].charAt(0) + (p[1] ? p[1].charAt(0) : '')).slice(0, 2);
  }
  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.classList.add('hidden'); }, 2600);
  }
  function parseMaybe(v) {
    if (v == null) return null;
    if (typeof v === 'string') { try { return JSON.parse(v); } catch (e) { return { raw: v }; } }
    return v;
  }
  function permGranted(v) {
    if (v === true) return true;
    if (v === false) return false;
    var j = parseMaybe(v);
    if (j === true) return true;
    if (j === false) return false;
    if (!j || typeof j !== 'object') return true;
    if (j.granted === false || j.ok === false || j.perm === 'denied' || j.perm === 'prompt' || j.perm === 'need') return false;
    if (j.granted === true || j.ok === true || j.perm === 'granted') return true;
    return true;
  }
  function checkPerm() {
    var box = $('perm');
    var A = window.AACar;
    if (!A || typeof A.callAccess !== 'function') { box.classList.add('hidden'); return; }
    var ok = true;
    try { ok = permGranted(A.callAccess()); } catch (e) { ok = true; }
    box.classList.toggle('hidden', ok);
  }
  function howLabel(how) {
    how = String(how || '');
    if (/direct|native|call/i.test(how)) return 'חיוג ישיר';
    if (/dial|intent|chooser/i.test(how)) return 'נפתח חייגן';
    return how;
  }
  function placeCall(contact) {
    var phone = S.cleanPhone(contact.phone);
    var A = window.AACar;
    if (A && typeof A.callNumber === 'function') {
      try {
        var j = parseMaybe(A.callNumber(phone));
        if (j && j.ok) {
          toast('מתקשר אל ' + contact.name + (j.how ? ' · ' + howLabel(j.how) : ''));
          return;
        }
        if (j && (j.perm === 'denied' || j.perm === 'prompt' || j.perm === 'need' || j.ok === false)) {
          toast(j.perm && j.perm !== 'granted' ? 'אין הרשאה לחיוג ישיר' : 'החיוג נכשל');
          checkPerm();
          if (j.perm === 'denied' || j.perm === 'prompt' || j.perm === 'need') return;
        }
      } catch (e) { /* נפילה ל-tel: */ }
    }
    var href = S.telHref(phone);
    if (!href) { toast('מספר לא תקין'); return; }
    toast('מחייג אל ' + contact.name);
    location.href = href;
  }

  function render() {
    var grid = $('grid');
    grid.innerHTML = '';
    $('hint').textContent = list.length ? (editing ? 'לחצו על איש קשר כדי לערוך' : 'לחצו על איש קשר כדי לחייג') : 'עדיין אין אנשי קשר. הוסיפו אחד לחיוג בנגיעה.';
    $('editBtn').textContent = editing ? 'סיום' : 'עריכה';
    list.forEach(function (c) {
      var a = document.createElement('button');
      a.type = 'button';
      a.className = 'tile' + (editing ? ' editing' : '');
      a.style.background = c.color || S.COLORS[0];
      var ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = c.emoji || initials(c.name);
      var b = document.createElement('b'); b.textContent = c.name;
      var s = document.createElement('span'); s.className = 'num'; s.textContent = c.phone;
      a.appendChild(ic); a.appendChild(b); a.appendChild(s);
      a.addEventListener('click', function () { if (editing) openEditor(c); else placeCall(c); });
      grid.appendChild(a);
    });
    var add = document.createElement('button');
    add.type = 'button';
    add.className = 'tile t26';
    add.innerHTML = '<div class="ic">＋</div><b>הוספת איש קשר</b><span>שם ומספר</span>';
    add.addEventListener('click', function () { openEditor(null); });
    grid.appendChild(add);
  }

  function paintColors() {
    var box = $('colors');
    box.innerHTML = '';
    S.COLORS.forEach(function (col) {
      var b = document.createElement('button');
      b.type = 'button';
      b.style.background = col;
      b.className = col.toLowerCase() === String(color).toLowerCase() ? 'on' : '';
      b.setAttribute('aria-label', col);
      b.addEventListener('click', function () { color = col; paintColors(); });
      box.appendChild(b);
    });
  }
  function openEditor(c) {
    editId = c ? c.id : null;
    $('sheetTitle').textContent = c ? 'עריכת איש קשר' : 'איש קשר חדש';
    $('fName').value = c ? c.name : '';
    $('fPhone').value = c ? c.phone : '';
    $('fEmoji').value = c ? (c.emoji || '') : '';
    color = c && c.color ? c.color : S.COLORS[Math.floor(Math.random() * S.COLORS.length)];
    $('delBtn').classList.toggle('hidden', !c);
    paintColors();
    $('sheet').classList.remove('hidden');
    try { $('fName').focus(); } catch (e) {}
  }
  function closeEditor() { $('sheet').classList.add('hidden'); editId = null; }

  $('form').addEventListener('submit', function (e) {
    e.preventDefault();
    var res = S.upsert(list, { id: editId || undefined, name: $('fName').value, phone: $('fPhone').value, emoji: $('fEmoji').value, color: color });
    if (!res.ok) { toast(res.error === 'phone' ? 'הזינו מספר טלפון' : 'הזינו שם'); return; }
    list = res.list;
    persist();
    closeEditor();
    toast('נשמר');
  });
  $('delBtn').addEventListener('click', function () {
    if (!editId) return;
    list = S.remove(list, editId);
    persist();
    closeEditor();
    toast('נמחק');
  });
  $('cancelBtn').addEventListener('click', closeEditor);
  $('sheet').addEventListener('click', function (e) { if (e.target === this) closeEditor(); });
  $('editBtn').addEventListener('click', function () { editing = !editing; render(); });
  $('homeBtn').addEventListener('click', function () { location.href = '/'; });
  $('permBtn').addEventListener('click', function () {
    var A = window.AACar;
    if (!A || typeof A.requestCallAccess !== 'function') { toast('אישור ההרשאה זמין באפליקציה'); return; }
    try {
      var r = A.requestCallAccess();
      if (r && typeof r.then === 'function') r.then(checkPerm, checkPerm);
    } catch (e) {}
    toast('אשרו את החיוג בטלפון');
    setTimeout(checkPerm, 800);
  });

  load();
  render();
  checkPerm();
})();
