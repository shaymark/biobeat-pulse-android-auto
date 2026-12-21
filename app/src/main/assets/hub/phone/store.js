/* אנשי קשר לחיוג מהיר. localStorage carhub.phone.contacts = [{id,name,phone,emoji,color}, ...].
   הפונקציות הטהורות בלי אחסון — הדף שומר ומשדר בעצמו. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.CarHubPhoneStore = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this), function () {
  'use strict';
  var KEY = 'carhub.phone.contacts';
  var COLORS = ['#1d4ed8', '#0f766e', '#b45309', '#be123c', '#6d28d9', '#0369a1', '#3f6212', '#9a3412'];

  function cleanPhone(s) {
    s = String(s == null ? '' : s).trim();
    var plus = s.charAt(0) === '+';
    var d = s.replace(/\D/g, '');
    if (!d) return '';
    return plus ? '+' + d : d;
  }
  function validColor(c) {
    return /^#[0-9a-fA-F]{6}$/.test(String(c || '')) ? String(c) : COLORS[0];
  }
  function cleanContact(c) {
    c = c || {};
    var name = String(c.name == null ? '' : c.name).replace(/\s+/g, ' ').trim().slice(0, 40);
    var phone = cleanPhone(c.phone);
    if (!name) return { error: 'name' };
    if (phone.replace(/\D/g, '').length < 3) return { error: 'phone' };
    var emoji = String(c.emoji == null ? '' : c.emoji).trim().slice(0, 8);
    var id = String(c.id == null ? '' : c.id).trim().slice(0, 40);
    if (!id) id = 'c' + Math.random().toString(36).slice(2, 10);
    return { contact: { id: id, name: name, phone: phone, emoji: emoji, color: validColor(c.color) } };
  }
  function normalize(raw) {
    var arr = raw;
    if (typeof raw === 'string') {
      try { arr = JSON.parse(raw); } catch (e) { return []; }
    }
    if (!Array.isArray(arr)) return [];
    var out = [], seen = {};
    arr.forEach(function (item) {
      var c = cleanContact(item);
      if (!c.contact || seen[c.contact.id]) return;
      seen[c.contact.id] = 1;
      out.push(c.contact);
    });
    return out;
  }
  function upsert(list, contact) {
    var cleaned = cleanContact(contact);
    if (!cleaned.contact) return { ok: false, error: cleaned.error, list: normalize(list) };
    var next = normalize(list).slice();
    var i = -1;
    next.forEach(function (c, idx) { if (c.id === cleaned.contact.id) i = idx; });
    if (i >= 0) next[i] = cleaned.contact;
    else next.push(cleaned.contact);
    return { ok: true, contact: cleaned.contact, list: next };
  }
  function remove(list, id) {
    id = String(id == null ? '' : id);
    return normalize(list).filter(function (c) { return c.id !== id; });
  }
  function telHref(phone) {
    var p = cleanPhone(phone);
    return p ? 'tel:' + p : '';
  }
  return {
    KEY: KEY,
    COLORS: COLORS,
    cleanPhone: cleanPhone,
    cleanContact: cleanContact,
    normalize: normalize,
    upsert: upsert,
    remove: remove,
    telHref: telHref
  };
});
