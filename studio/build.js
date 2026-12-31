'use strict';
// Writes edited drawings back into a game file: replaceShapes(unpackedSwf, { shapeId: paths }). Everything that is not
// named stays exactly as it was. For what a path looks like, see web/swf.js.
const { tag } = require('../ninja-saga-offline/abc.js');
const writer = () => { const out = []; let cur = 0, n = 0; const w = { u(v, k) { for (let q = k - 1; q >= 0; q--) { cur = cur * 2 + (Math.floor(v / 2 ** q) & 1); if (++n === 8) { out.push(cur); n = 0; cur = 0; } } }, s(v, k) { w.u(v < 0 ? v + 2 ** k : v, k); },
  align() { while (n) w.u(0, 1); }, byte(...v) { w.align(); for (const x of v) out.push(x & 255); }, two(v) { w.byte(v, v >> 8); }, done() { w.align(); return Buffer.from(out); } }; return w; };
const size = (...v) => Math.max(...v.map(x => { let k = 1; while (x < -(2 ** (k - 1)) || x >= 2 ** (k - 1)) k++; return k; }));
const tw = v => Math.round(v * 20), byte = v => Math.max(0, Math.min(255, Math.round(v)));
const rgba = (w, c) => w.byte(byte(c[0]), byte(c[1]), byte(c[2]), byte(c[3] * 255));
function matrix(w, m) {
  w.align(); const f = m.slice(0, 4).map(v => Math.round(v * 20 * 65536)), x = tw(m[4]), y = tw(m[5]); let k = size(f[0], f[3]);
  w.u(1, 1); w.u(k, 5); w.s(f[0], k); w.s(f[3], k); if (f[1] || f[2]) { k = size(f[1], f[2]); w.u(1, 1); w.u(k, 5); w.s(f[1], k); w.s(f[2], k); } else w.u(0, 1); k = size(x, y); w.u(k, 5); w.s(x, k); w.s(y, k); w.align();
}
function styles(w, p) {
  if (!p) { w.byte(0, 0); return; }
  const f = p.fill; w.byte(f ? 1 : 0);
  if (f && f.t === 'solid') { w.byte(0); rgba(w, f.c); } else if (f && f.stops) { w.byte(f.t === 'linear' ? 0x10 : f.focal ? 0x13 : 0x12); matrix(w, f.m); const s = f.stops.slice(0, 15); w.byte((f.spread || 0) << 4 | s.length); for (const [o, c] of s) { w.byte(byte(o * 255)); rgba(w, c); } if (f.t !== 'linear' && f.focal) w.two(Math.round(f.focal * 256)); }
  else if (f) { w.byte(f.repeat ? 0x40 : 0x41); w.two(f.id); matrix(w, f.m); }
  w.byte(f ? 0 : 1); if (!f) { const l = p.line, cap = Math.max(0, ['round', 'butt', 'square'].indexOf(l.cap)), join = Math.max(0, ['round', 'bevel', 'miter'].indexOf(l.join)); w.two(Math.max(1, tw(l.w))); w.byte(cap << 6 | join << 4, cap); if (join === 2) w.two(3 << 8); rgba(w, l.c); }
}
function shapeTag(id, paths) {
  paths = paths.filter(p => p.subs && p.subs.some(s => s.length > 1)); const xs = [0], ys = [0]; let e = 0; if (paths.length) xs.length = ys.length = 0;
  for (const p of paths) { if (p.line) e = Math.max(e, tw(p.line.w)); for (const s of p.subs) for (const q of s) for (let i = 0; i < q.length; i += 2) { if (!Number.isFinite(q[i]) || !Number.isFinite(q[i + 1]) || Math.abs(q[i]) > 3000 || Math.abs(q[i + 1]) > 3000) throw new Error('a point lies too far away'); xs.push(tw(q[i])); ys.push(tw(q[i + 1])); } }
  const lim = (a, f) => a.reduce((x, y) => f(x, y)), box = [lim(xs, Math.min) - e, lim(xs, Math.max) + e, lim(ys, Math.min) - e, lim(ys, Math.max) + e];
  const w = writer(); w.two(id); const k = size(...box); for (let i = 0; i < 2; i++) { w.u(k, 5); box.forEach(v => w.s(v, k)); w.align(); } w.byte(1); styles(w, paths[0]); w.align(); w.u(1, 4); w.u(1, 4);
  let x = 0, y = 0;
  paths.forEach((p, n) => {
    // before new styles the old filling and line are switched off: a number that points to nothing stops the player
    if (n) { w.u(0, 1); w.u(28, 5); w.u(0, 2); styles(w, p); w.align(); w.u(1, 4); w.u(1, 4); }    // every path has its own style, so the order of painting stays
    let first = true;
    for (const s of p.subs) {
      if (s.length < 2) continue; const X = tw(s[0][0]), Y = tw(s[0][1]), b = size(X, Y);
      w.u(0, 1); w.u(first ? (p.fill ? 5 : 9) : 1, 5); w.u(b, 5); w.s(X, b); w.s(Y, b); if (first) w.u(1, 1); first = false; x = X; y = Y;
      const go = (tx, ty) => { const dx = tx - x, dy = ty - y; if (!dx && !dy) return; const q = Math.max(2, size(dx, dy)); if (q > 17) { go(x + Math.trunc(dx / 2), y + Math.trunc(dy / 2)); return go(tx, ty); } w.u(3, 2); w.u(q - 2, 4); w.u(1, 1); w.s(dx, q); w.s(dy, q); x = tx; y = ty; };
      for (const r of s.slice(1)) { if (r.length === 2) { go(tw(r[0]), tw(r[1])); continue; }
        const [a, b2, c, d] = r.map(tw), q = Math.max(2, size(a - x, b2 - y, c - a, d - b2)); if (q > 17) { go(c, d); continue; } if (a === x && b2 === y && c === x && d === y) continue; w.u(2, 2); w.u(q - 2, 4); for (const v of [a - x, b2 - y, c - a, d - b2]) w.s(v, q); x = c; y = d; }
      if (p.fill) go(X, Y);
    }
  });
  w.u(0, 6); return tag(83, w.done());
}
function replaceShapes(swf, shapes) {
  const parts = []; let i = 8 + ((5 + 4 * (swf[8] >> 3) + 7) >> 3) + 4, last = 0, done = 0;
  while (i < swf.length) { const at = i, h = swf.readUInt16LE(i), code = h >> 6; let l = h & 63; i += 2; if (l === 63) { l = swf.readUInt32LE(i); i += 4; }
    if ([2, 22, 32, 83].includes(code)) { const id = swf.readUInt16LE(i); if (shapes[id]) { parts.push(swf.subarray(last, at), shapeTag(id, shapes[id])); last = i + l; done++; } } i += l; if (!code) break; }
  if (done !== Object.keys(shapes).length) throw new Error('a drawing is not in this file');
  parts.push(swf.subarray(last)); const out = Buffer.concat(parts); out.writeUInt32LE(out.length, 4); return out;
}
module.exports = { shapeTag, replaceShapes };
