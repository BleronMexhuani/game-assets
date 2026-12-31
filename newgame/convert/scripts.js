'use strict';
// Reads the little scripts that stand on the frames of the old animations: "stop here", "start the flying stone", "this is the hit".
// scripts(unpackedSwf) gives { class: { frame: [[what, on, ...values], ...] } }; `on` is '' for the clip itself or the name of a clip inside it.
module.exports = function scripts(swf) {
  const out = {}; let i = 8 + ((5 + 4 * (swf[8] >> 3) + 7) >> 3) + 4;
  while (i < swf.length) { const h = swf.readUInt16LE(i); let l = h & 63; i += 2; if (l === 63) { l = swf.readUInt32LE(i); i += 4; } if (h >> 6 === 82) { let q = i + 4; while (swf[q++]); read(swf.subarray(q, i + l), out); } i += l; if (!(h >> 6)) break; }
  return out;
};
const SHAPE = { 4: 'm', 5: 'm', 8: 'u', 0x24: 'b', 0x25: 'h', 0x2c: 's', 0x2d: 'i', 0x2e: 'n', 0x2f: 'd', 0x31: 'u', 0x32: 'uu', 0x40: 'u', 0x41: 'u', 0x42: 'u', 0x43: 'uu', 0x44: 'uu', 0x45: 'mu', 0x46: 'mu', 0x49: 'u', 0x4a: 'mu', 0x4c: 'mu', 0x4e: 'mu', 0x4f: 'mu', 0x53: 'u', 0x55: 'u', 0x56: 'u', 0x58: 'u', 0x59: 'm', 0x5a: 'u', 0x5d: 'm', 0x5e: 'm', 0x5f: 'm', 0x60: 'm', 0x61: 'm', 0x62: 'u', 0x63: 'u', 0x65: 'b', 0x66: 'm', 0x68: 'm', 0x6a: 'm', 0x6c: 'u', 0x6d: 'u', 0x6e: 'u', 0x6f: 'u', 0x80: 'm', 0x86: 'm', 0x92: 'u', 0x94: 'u', 0xb2: 'm', 0xc2: 'u', 0xc3: 'u', 0xf0: 'u', 0xf1: 'u', 0xf2: 'u' };
function read(a, out) {
  let p = 4; const u = () => { let r = 0, s = 0, c; do { c = a[p++]; r |= (c & 127) << s; s += 7; } while (c & 128 && s < 35); return r >>> 0; };
  const ints = [0], uints = [0], dbl = [NaN], str = ['']; let n = u(); for (let k = 1; k < n; k++) ints.push(u() | 0); n = u(); for (let k = 1; k < n; k++) uints.push(u());
  n = u(); for (let k = 1; k < n; k++) { dbl.push(a.readDoubleLE(p)); p += 8; } n = u(); for (let k = 1; k < n; k++) { const L = u(); str.push(a.toString('utf8', p, p + L)); p += L; }
  n = u(); for (let k = 1; k < n; k++) { p++; u(); } n = u(); for (let k = 1; k < n; k++) { const c = u(); for (let j = 0; j < c; j++) u(); }
  const names = ['*'], late = [0]; n = u(); for (let k = 1; k < n; k++) { const t = a[p++]; let s = '', l = 0; if (t === 7 || t === 13) { u(); s = str[u()]; } else if (t === 9 || t === 14) { s = str[u()]; u(); } else if (t === 15 || t === 16) s = str[u()]; else if (t === 17 || t === 18) l = 1; else if (t === 27 || t === 28) { u(); l = 1; } else if (t === 29) { u(); const c = u(); for (let j = 0; j < c; j++) u(); } names.push(s); late.push(l); }
  const mc = u(); for (let k = 0; k < mc; k++) { const pc = u(); u(); for (let j = 0; j < pc; j++) u(); u(); const f = a[p++]; if (f & 8) { const o = u(); for (let j = 0; j < o; j++) { u(); p++; } } if (f & 128) for (let j = 0; j < pc; j++) u(); }
  n = u(); for (let k = 0; k < n; k++) { u(); const c = u(); for (let j = 0; j < 2 * c; j++) u(); }
  const traits = () => { const o = [], t = u(); for (let k = 0; k < t; k++) { const name = names[u()], kd = a[p++], ty = kd & 15; u(); const id = u(); if ((ty === 0 || ty === 6) && u()) p++; if (kd & 64) { const c = u(); for (let j = 0; j < c; j++) u(); } o.push([name, ty, id]); } return o; };
  const cc = u(), want = {}; for (let k = 0; k < cc; k++) { const cls = names[u()]; u(); const f = a[p++]; if (f & 8) u(); const ic = u(); for (let j = 0; j < ic; j++) u(); u(); for (const [t, ty, id] of traits()) { const m = /^frame(\d+)$/.exec(t); if (ty === 1 && m) want[id] = [cls, +m[1]]; } }
  for (let k = 0; k < cc; k++) { u(); traits(); } const sc = u(); for (let k = 0; k < sc; k++) { u(); traits(); }
  const bodies = u();
  for (let k = 0; k < bodies; k++) {
    const id = u(); u(); u(); u(); u(); const size = u(), end = p + size, w = want[id];
    if (w) { const list = run(end); if (list.length) (out[w[0]] = out[w[0]] || {})[w[1]] = list; }
    p = end; const x = u(); for (let j = 0; j < 5 * x; j++) u(); traits();
  }
  // follows the script in a straight line; what it decides while the game runs is marked with ['if']
  function run(end) {
    const st = [], list = [], pop = c => c ? st.splice(-c) : [], path = v => v && v.path !== undefined ? v.path : '?';
    while (p < end) {
      const o = a[p++]; let m = null, x = 0, y = 0;
      if (o >= 0x0c && o <= 0x1a) { p += 3; if (o !== 0x10) { st.length = 0; list.push(['if', '']); } continue; }
      if (o === 0x1b) { p += 3; const c = u(); p += 3 * (c + 1); list.push(['if', '']); continue; }
      for (const c of SHAPE[o] || '') { if (c === 'b') x = a.readInt8(p++); else if (c === 'm') { const q = u(); m = late[q] ? null : names[q]; if (late[q] && o !== 0x5d) { const v = pop(1)[0]; m = typeof v === 'string' ? v : '?'; } } else { const v = u(); if (c === 'h') x = v << 16 >> 16; else if (c === 's') x = str[v]; else if (c === 'i') x = ints[v]; else if (c === 'n') x = uints[v]; else if (c === 'd') x = dbl[v]; else { y = x; x = v; } } }
      if ([0x24, 0x25, 0x2c, 0x2d, 0x2e, 0x2f].includes(o)) st.push(x); else if (o === 0x26) st.push(true); else if (o === 0x27) st.push(false); else if (o === 0x20 || o === 0x21) st.push(null);
      else if (o === 0xd0 || o === 0x5d || o === 0x5e) st.push({ path: '' }); else if (o === 0x60) st.push({ path: m === 'root' || m === 'this' ? '' : m }); else if (o === 0x30) pop(1); else if (o === 0x29) pop(1);
      else if (o === 0x66) { const v = pop(1)[0], b = path(v); st.push({ path: (b ? b + '.' : '') + m }); }
      else if (o === 0x4f || o === 0x46 || o === 0x4c) { const v = pop(x), t = pop(1)[0]; list.push([m, path(t), ...v.map(q => q && typeof q === 'object' ? { on: path(q) } : q)]); if (o !== 0x4f) st.push({ path: m + '()' }); }
      else if (o === 0x61 || o === 0x68) { const v = pop(1)[0], t = pop(1)[0]; list.push(['=', path(t), m, v && typeof v === 'object' ? { on: path(v) } : v]); }
      else if (o === 0x4a) { pop(x); pop(1); st.push({ path: 'new ' + m }); } else if (o === 0x80 || o === 0x82 || o === 0x73 || o === 0x75 || o === 0x76 || o === 0x85) { /* the same value in another form */ }
      else if (o === 0x47 || o === 0x48) break; else if (o >= 0xa0 && o <= 0xb1) { pop(2); st.push({ path: '?' }); } else if (o >= 0xd1 && o <= 0xd3) st.push({ path: '?' }); else if (o === 0x2a) st.push(st[st.length - 1]);
    }
    return list;
  }
}
if (require.main === module) { // node scripts.js: what the scripts of all files do, as an overview
  const fs = require('fs'), path = require('path'), { unpack } = require('../../studio/mods.js'), FROM = path.join(__dirname, '../../KodaAsset/web/cdn/swf/latest/swf'), all = {}; let files = 0;
  for (const d of process.argv.slice(2).length ? process.argv.slice(2) : ['skills', 'enemies', 'pets', 'actions', 'npc', 'items', 'maps']) for (const f of fs.readdirSync(path.join(FROM, d))) { if (!/\.swf$/.test(f)) continue; files++; let s; try { s = module.exports(unpack(fs.readFileSync(path.join(FROM, d, f)))); } catch (e) { console.log(d + '/' + f, e.message); continue; }
    for (const [c, fr] of Object.entries(s)) for (const [n, l] of Object.entries(fr)) for (const [w, on, ...v] of l) { const k = d + ' ' + w + ' on ' + (on ? on.replace(/\d+/g, '#') : 'itself') + (v.length ? ' (' + v.map(x => typeof x === 'object' && x ? '{' + x.on.replace(/\d+/g, '#') + '}' : typeof x).join(',') + ')' : ''); (all[k] = all[k] || [0, d + '/' + f + ' ' + c + ' ' + n])[0]++; } }
  console.log(files + ' files'); for (const [k, v] of Object.entries(all).sort((x, y) => y[1][0] - x[1][0])) console.log(v[0], k, '   e.g. ' + v[1]);
}
