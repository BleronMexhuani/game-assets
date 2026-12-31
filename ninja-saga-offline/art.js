'use strict';
// Draws new parts onto the pictures of a jutsu file. A drawing is a list of paths [colour, line colour or null, line width, commands];
// commands are 'M x y', 'L x y' and 'Q cx cy x y' in one text. dress(swf, { shapeId: { under: [...], over: [...] } }) puts them behind or on top of a body part.
const writer = require('./abc.js');
const bits = () => { const out = []; let n = 0, cur = 0; const w = { u(v, k) { for (let q = k - 1; q >= 0; q--) { cur = cur * 2 + (Math.floor(v / 2 ** q) & 1); if (++n === 8) { out.push(cur); n = 0; cur = 0; } } }, s(v, k) { w.u(v < 0 ? v + 2 ** k : v, k); }, end() { while (n) w.u(0, 1); return Buffer.from(out); } }; return w; };
const need = (...v) => Math.max(...v.map(x => { x = Math.round(x); let k = 1; while (x < -(2 ** (k - 1)) || x >= 2 ** (k - 1)) k++; return k; }));
const rgba = c => { const h = c.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length > 6 ? parseInt(h.slice(6, 8), 16) : 255); };
function shape(id, [fill, line, width, d]) {
  const cmd = [...d.matchAll(/([MLQ])([^MLQ]*)/g)].map(m => [m[1], m[2].trim().split(/[\s,]+/).map(v => Math.round(v * 20))]);
  const xs = cmd.flatMap(c => c[1].filter((_, i) => !(i & 1))), ys = cmd.flatMap(c => c[1].filter((_, i) => i & 1)), e = Math.ceil((width || 0) * 10) + 2;
  const box = [Math.min(...xs) - e, Math.max(...xs) + e, Math.min(...ys) - e, Math.max(...ys) + e], n = need(...box), r = bits(); r.u(n, 5); box.forEach(v => r.s(v, n));
  const w = bits(), L = line ? 1 : 0; let x = 0, y = 0, sx = 0, sy = 0;
  const straight = (tx, ty) => { const dx = tx - x, dy = ty - y; if (!dx && !dy) return; const k = Math.max(2, need(dx, dy)); w.u(3, 2); w.u(k - 2, 4); w.u(1, 1); w.s(dx, k); w.s(dy, k); x = tx; y = ty; };
  let first = true;
  for (const [c, p] of cmd) {
    if (c === 'M') { if (!first) straight(sx, sy); const k = need(p[0], p[1]); w.u(0, 1); w.u(first ? 1 | 4 | (L ? 8 : 0) : 1, 5); w.u(k, 5); w.s(p[0], k); w.s(p[1], k); if (first) { w.u(1, 1); if (L) w.u(1, 1); } first = false; [x, y] = [sx, sy] = p; }
    else if (c === 'L') straight(p[0], p[1]);
    else { const a = p[0] - x, b = p[1] - y, f = p[2] - p[0], g = p[3] - p[1], k = Math.max(2, need(a, b, f, g)); w.u(2, 2); w.u(k - 2, 4); w.s(a, k); w.s(b, k); w.s(f, k); w.s(g, k); x = p[2]; y = p[3]; }
  }
  straight(sx, sy); w.u(0, 6);
  const lines = L ? [1, Math.round(width * 20) & 255, Math.round(width * 20) >> 8, ...rgba(line)] : [0];
  return writer.tag(32, Buffer.concat([Buffer.from([id & 255, id >> 8]), r.end(), Buffer.from([1, 0, ...rgba(fill), ...lines, 0x10 | L]), w.end()]));
}
const reader = (b, p) => { let B = 0; const r = { u(n) { let v = 0; while (n--) { v = v * 2 + (b[p] >> (7 - B) & 1); if (++B === 8) { B = 0; p++; } } return v; }, end: () => B ? p + 1 : p }; return r; };
const matrixEnd = (b, p) => { const r = reader(b, p); for (let k = 0; k < 2; k++) if (r.u(1)) { const n = r.u(5); r.u(n); r.u(n); } const n = r.u(5); r.u(n); r.u(n); return r.end(); };
const colorEnd = (b, p) => { const r = reader(b, p), add = r.u(1), mul = r.u(1), n = r.u(4); for (let k = 0; k < 4 * (add + mul); k++) r.u(n); return r.end(); };
const place = (depth, id) => writer.tag(26, Buffer.from([6, depth & 255, depth >> 8, id & 255, id >> 8, 0]));
function dress(swf, parts) {
  const at0 = 8 + ((5 + 4 * (swf[8] >> 3) + 7) >> 3) + 4, tags = []; let max = 0, i = at0;
  while (i < swf.length) { const at = i, h = swf.readUInt16LE(i), code = h >> 6; let l = h & 63; i += 2; if (l === 63) { l = swf.readUInt32LE(i); i += 4; }
    if ([1, 2, 6, 7, 10, 11, 14, 20, 21, 22, 32, 33, 34, 35, 36, 37, 39, 46, 48, 60, 75, 83, 84, 87, 90, 91].includes(code) && code !== 1) max = Math.max(max, swf.readUInt16LE(i)); tags.push([code, at, i, l]); i += l; if (!code) break; }
  const out = [swf.subarray(0, at0)], done = [];
  // A film clip that swaps one body part for another at the same depth keeps the old one when it is a group. So every depth gets
  // two places (2n and 2n + 1): the old part is taken away from one and the new part comes in the other.
  const timeline = () => { const now = {}, side = {}, two = n => Buffer.from([n & 255, n >> 8]), slot = d => 2 * d + (side[d] || 0);
    return (from, end, o = []) => { let i = from; while (i < end) { const at = i, h = swf.readUInt16LE(i), code = h >> 6; let l = h & 63; i += 2; if (l === 63) { l = swf.readUInt32LE(i); i += 4; } const e = i + l;
      if (code === 28) { const d = swf.readUInt16LE(i); o.push(writer.tag(28, two(slot(d)))); delete now[d]; i = e; continue; }
      if (code === 26 || code === 70) { const three = code === 70, F = swf[i], G = three ? swf[i + 1] : 0, head = three ? 2 : 1; let p = i + head; const depth = swf.readUInt16LE(p); p += 2; const a0 = p; if (G & 8 || (G & 16 && F & 2)) while (swf[p++]); const type = swf.subarray(a0, p);
        const was = now[depth]; let m = null, c = null;
        const id = F & 2 ? swf.readUInt16LE(p) : was && was.id; if (F & 2) p += 2;
        if (F & 4) { const a = p; p = matrixEnd(swf, p); m = swf.subarray(a, p); } if (F & 8) { const a = p; p = colorEnd(swf, p); c = swf.subarray(a, p); }
        let q = p; if (F & 16) q += 2; if (F & 32) while (swf[q++]); let rest = Buffer.from(swf.subarray(p, e)); if (F & 64) rest.writeUInt16LE(2 * swf.readUInt16LE(q) + 1, q - p);
        now[depth] = { id, m: m || (F & 1 && was ? was.m : null), c: c || (F & 1 && was ? was.c : null) };
        const g = Buffer.from(swf.subarray(i, i + head)), none = Buffer.alloc(0), num = F & 2 ? two(id) : none;
        if ((F & 3) === 3 && was && was.id !== id && (parts[was.id] || parts[id])) {
          const N = now[depth]; o.push(writer.tag(28, two(slot(depth)))); side[depth] = 1 - (side[depth] || 0); g[0] = (F & ~1) | (N.m ? 4 : 0) | (N.c ? 8 : 0); m = N.m; c = N.c; }
        o.push(writer.tag(code, Buffer.concat([g, two(slot(depth)), type, num, m || none, c || none, rest]))); i = e; continue; }
      if (code === 4 || code === 5) throw new Error('old kind of placement');
      o.push(swf.subarray(at, e)); i = e; if (!code) break; }
      return Buffer.concat(o); }; }, root = timeline();
  for (const [code, at, from, l] of tags) {
    const id = [2, 22, 32, 83].includes(code) ? swf.readUInt16LE(from) : 0, add = parts[id];
    if (code === 39) { out.push(writer.tag(39, Buffer.concat([swf.subarray(from, from + 4), timeline()(from + 4, from + l)]))); continue; }
    if (!id || !add) { out.push(root(at, from + l)); continue; }
    // the body part keeps its number, but is now a small group: things behind it, the part itself, things on top
    const own = ++max, copy = Buffer.from(swf.subarray(from, from + l)); copy.writeUInt16LE(own, 0); out.push(writer.tag(code, copy));
    const ids = []; for (const p of add.under || []) { out.push(shape(++max, p)); ids.push(max); } ids.push(own); for (const p of add.over || []) { out.push(shape(++max, p)); ids.push(max); }
    out.push(writer.tag(39, Buffer.concat([Buffer.from([id & 255, id >> 8, 1, 0]), ...ids.map((n, k) => place(k + 1, n)), Buffer.from([0x40, 0, 0, 0])]))); done.push(id);
  }
  for (const id in parts) if (!done.includes(Number(id))) throw new Error('body part ' + id + ' not found');
  const b = Buffer.concat(out); b.writeUInt32LE(b.length, 4); return b;
}
module.exports = { dress, shape };
