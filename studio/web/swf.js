// Reads a SWF file of the game and gives its pictures and animations as plain data (vector paths, timelines, layer
// names), so that they can be drawn on a canvas and edited. Works in the browser and in Node.
// The game code inside the file is not read. The bytes must be unpacked already ("FWS"); the studio server does that.
//
// path  = { fill | line, subs: [[x, y], [x, y] or [cx, cy, x, y], ...][] }   all numbers in pixels
// fill  = { t: 'solid', c } | { t: 'linear' | 'radial', m, stops, focal, spread } | { t: 'bitmap', id, m, repeat }
// char  = { t: 'shape', paths } | { t: 'morph', a, b } | { t: 'sprite', frames, labels } | { t: 'image', ... }
(function (root) {
  'use strict';
  const ID = [1, 0, 0, 1, 0, 0];

  function parse(b) {
    if (String.fromCharCode(b[0], b[1], b[2]) !== 'FWS') throw new Error('not an unpacked SWF');
    let P = 8, B = 0;
    const bit = () => { const v = b[P] >> (7 - B) & 1; if (++B === 8) { B = 0; P++; } return v; };
    const ub = n => { let v = 0; while (n--) v = v * 2 + bit(); return v; };
    const sb = n => { if (!n) return 0; const v = ub(n); return v >= 2 ** (n - 1) ? v - 2 ** n : v; };
    const align = () => { if (B) { B = 0; P++; } };
    const u8 = () => b[P++], u16 = () => { P += 2; return b[P - 2] | b[P - 1] << 8; }, s16 = () => u16() << 16 >> 16;
    const u32 = () => (u16() + u16() * 65536), f32 = () => { P += 4; return new DataView(b.buffer, b.byteOffset + P - 4, 4).getFloat32(0, true); };
    const text = () => { const s = P; while (b[P]) P++; return new TextDecoder().decode(b.subarray(s, P++)); };
    const rect = () => { align(); const n = ub(5), r = [sb(n), sb(n), sb(n), sb(n)].map(v => v / 20); align(); return r; };
    const matrix = () => { align(); let a = 1, d = 1, r0 = 0, r1 = 0; if (bit()) { const n = ub(5); a = sb(n) / 65536; d = sb(n) / 65536; } if (bit()) { const n = ub(5); r0 = sb(n) / 65536; r1 = sb(n) / 65536; } const n = ub(5), x = sb(n) / 20, y = sb(n) / 20; align(); return [a, r0, r1, d, x, y]; };
    const cxform = alpha => { align(); const add = bit(), mul = bit(), n = ub(4), k = alpha ? 4 : 3, m = [1, 1, 1, 1], a = [0, 0, 0, 0]; if (mul) for (let i = 0; i < k; i++) m[i] = sb(n) / 256; if (add) for (let i = 0; i < k; i++) a[i] = sb(n); align(); return m.concat(a); };
    const color = alpha => [u8(), u8(), u8(), alpha ? u8() / 255 : 1];

    // --- shapes ---
    const gradient = (alpha, focal) => { const h = u8(), n = h & 15, stops = []; for (let i = 0; i < n; i++) stops.push([u8() / 255, color(alpha)]); return { stops, spread: h >> 4, focal: focal ? s16() / 256 : 0 }; };
    const px = m => [m[0] / 20, m[1] / 20, m[2] / 20, m[3] / 20, m[4], m[5]];           // fills are measured in 1/20 pixel
    const fill = v => { const t = u8();
      if (t === 0) return { t: 'solid', c: color(v >= 3) };
      if (t === 0x10 || t === 0x12 || t === 0x13) { const m = matrix(); return { t: t === 0x10 ? 'linear' : 'radial', m: px(m), ...gradient(v >= 3, t === 0x13) }; }
      if (t >= 0x40 && t <= 0x43) { const id = u16(); return { t: 'bitmap', id, repeat: !(t & 1), m: px(matrix()) }; }
      throw new Error('fill type ' + t); };
    const line = v => { const w = u16() / 20; if (v < 4) return { w, c: color(v >= 3), cap: 'round', join: 'round' };
      const f = u8(), g = u8(), cap = ['round', 'butt', 'square'][f >> 6] || 'round', join = ['round', 'bevel', 'miter'][f >> 4 & 3] || 'round'; if ((f >> 4 & 3) === 2) P += 2;
      if (f & 8) { const q = fill(4); return { w, c: q.c || (q.stops ? q.stops[0][1] : [0, 0, 0, 1]), cap, join }; } return { w, c: color(true), cap, join }; };
    const many = (f, big) => { let n = u8(); if (n === 255 && big) n = u16(); const o = []; while (n--) o.push(f()); return o; };
    const styles = v => ({ fills: many(() => fill(v), v > 1), lines: many(() => line(v), v > 1) });

    // the list of steps of a drawing: { set, x, y, f0, f1, l, st } or [x, y] or [cx, cy, x, y]
    function records(v, end) {
      const list = []; let fb = ub(4), lb = ub(4), x = 0, y = 0;
      for (;;) {
        if (bit()) {
          const straight = bit(), n = ub(4) + 2;
          if (straight) { if (bit()) { x += sb(n); y += sb(n); } else if (bit()) y += sb(n); else x += sb(n); list.push([x / 20, y / 20]); }
          else { const cx = x + sb(n), cy = y + sb(n); x = cx + sb(n); y = cy + sb(n); list.push([cx / 20, cy / 20, x / 20, y / 20]); }
        } else {
          const s = ub(5); if (!s) break; const r = { set: 1 };
          if (s & 1) { const n = ub(5); x = sb(n); y = sb(n); r.x = x / 20; r.y = y / 20; }
          if (s & 2) r.f0 = ub(fb); if (s & 4) r.f1 = ub(fb); if (s & 8) r.l = ub(lb);
          if (s & 16) { align(); r.st = styles(v); fb = ub(4); lb = ub(4); }
          list.push(r);
        }
        if (P > end) throw new Error('drawing goes past its end');
      }
      align(); return list;
    }

    function shape(code, end) {
      const v = { 2: 1, 22: 2, 32: 3, 83: 4 }[code], bounds = rect(); if (v === 4) { rect(); P++; }
      const st = styles(v); return { t: 'shape', bounds, paths: build(records(v, end), st) };
    }
    function morph(code) {
      const a = rect(), z = rect(); if (code === 84) { rect(); rect(); P++; } const off = u32(), at = P;
      const two = () => { const t = u8(); if (t === 0) return [{ t: 'solid', c: color(true) }, { t: 'solid', c: color(true) }];
        if (t === 0x10 || t === 0x12 || t === 0x13) { const m = px(matrix()), n = px(matrix()), k = u8() & 15, s = [], e = []; for (let i = 0; i < k; i++) { s.push([u8() / 255, color(true)]); e.push([u8() / 255, color(true)]); } if (t === 0x13) P += 4; const ty = t === 0x10 ? 'linear' : 'radial'; return [{ t: ty, m, stops: s, focal: 0 }, { t: ty, m: n, stops: e, focal: 0 }]; }
        const id = u16(), m = px(matrix()), n = px(matrix()), repeat = !(t & 1); return [{ t: 'bitmap', id, repeat, m }, { t: 'bitmap', id, repeat, m: n }]; };
      const fills = many(two, true), lines = many(() => { const w = u16() / 20, w2 = u16() / 20; let cap = 'round', join = 'round';
        if (code === 84) { const f = u8(); P++; if ((f >> 4 & 3) === 2) P += 2; if (f & 8) { const q = two(); return q.map((s, i) => ({ w: i ? w2 : w, c: s.c || [0, 0, 0, 1], cap, join })); } }
        return [{ w, c: color(true), cap, join }, { w: w2, c: color(true), cap, join }]; }, true);
      const ra = records(3, b.length); P = at + off; B = 0; const rb = records(3, b.length);
      const side = i => ({ fills: fills.map(f => f[i]), lines: lines.map(l => l[i]) });
      return { t: 'morph', bounds: a, end: z, a: { list: ra, st: side(0) }, b: { list: rb, st: side(1) } };
    }

    // --- timelines ---
    const filters = () => { let n = u8(); const o = []; while (n--) { const t = u8(), fx = () => { const v = u32() | 0; return v / 65536; };
      if (t === 0) { const c = color(true), x = fx(), y = fx(), an = fx(), d = fx(), s = u16() / 256, f = u8(); o.push({ t: 'shadow', c, x, y, dx: Math.cos(an) * d, dy: Math.sin(an) * d, s, inner: f >> 7 }); }
      else if (t === 1) { const x = fx(), y = fx(); u8(); o.push({ t: 'blur', x, y }); }
      else if (t === 2) { const c = color(true), x = fx(), y = fx(), s = u16() / 256, f = u8(); o.push({ t: 'glow', c, x, y, s, inner: f >> 7 }); }
      else if (t === 3) P += 27; else if (t === 4 || t === 7) { const k = u8(); P += 5 * k + 19; } else if (t === 5) { const w = u8(), h = u8(); P += 8 + 4 * w * h + 5; } else if (t === 6) { const m = []; for (let i = 0; i < 20; i++) m.push(f32()); o.push({ t: 'matrix', m }); } else throw new Error('filter ' + t); }
      return o; };
    function place(code, end) {
      if (code === 4) { const id = u16(), depth = u16(), m = matrix(); return { op: 'place', id, depth, m, cx: P < end ? cxform(false) : undefined }; }
      const f = u8(), g = code === 70 ? u8() : 0, o = { op: f & 1 ? (f & 2 ? 'replace' : 'move') : 'place', depth: u16() };
      if (g & 8 || (g & 16 && f & 2)) o.cls = text(); if (f & 2) o.id = u16(); if (f & 4) o.m = matrix(); if (f & 8) o.cx = cxform(true); if (f & 16) o.ratio = u16() / 65535; if (f & 32) o.name = text(); if (f & 64) o.clip = u16();
      if (g & 1) o.filters = filters(); if (g & 2) o.blend = u8(); if (g & 4) u8(); if (g & 32) o.visible = u8() !== 0; return o;
    }
    const chars = {}, symbols = {}, skipped = {}, IGNORE = new Set([0, 1, 9, 24, 41, 43, 56, 58, 63, 64, 65, 66, 69, 72, 73, 76, 77, 78, 82, 86, 88, 17, 89]);
    let tables = null;
    function timeline(end) {
      const frames = []; let now = [], tune = null; const labels = {};
      while (P < end) {
        const h = u16(), code = h >> 6; let l = h & 63; if (l === 63) l = u32(); const e = P + l; B = 0;
        if (code === 0) { P = e; break; }
        try {
          if (code === 1) { frames.push(now); now = []; }
          else if (code === 4 || code === 26 || code === 70) now.push(place(code, e));
          else if (code === 5) { u16(); now.push({ op: 'remove', depth: u16() }); } else if (code === 28) now.push({ op: 'remove', depth: u16() });
          else if (code === 43) labels[text()] = frames.length;
          else if (code === 39) { const id = u16(); u16(); chars[id] = { t: 'sprite', ...timeline(e) }; }
          else if (code === 2 || code === 22 || code === 32 || code === 83) { const id = u16(); chars[id] = shape(code, e); }
          else if (code === 46 || code === 84) { const id = u16(); chars[id] = morph(code); }
          else if (code === 76) { let n = u16(); while (n--) { const id = u16(); symbols[text()] = id; } }
          else if (code === 14) { const id = u16(), f = u8(), n = u32(); chars[id] = { t: 'sound', mp3: f >> 4 === 2, format: f >> 4, samples: n, data: b.subarray(P + (f >> 4 === 2 ? 2 : 0), e) }; }
          else if (code === 15) { const id = u16(), g = b[P]; now.push({ op: 'sound', id, stop: !!(g & 32), depth: 0 }); }
          else if (code === 18 || code === 45) { u8(); const f = u8(); tune = { mp3: f >> 4 === 2, last: -9, list: [] }; }
          else if (code === 19 && tune && tune.mp3) { if (e - P > 4) { if (frames.length - tune.last > 2) tune.list.push({ at: frames.length, parts: [] }); tune.last = frames.length; tune.list[tune.list.length - 1].parts.push(b.subarray(P + 4, e)); } }
          else if (code === 8) tables = b.subarray(P, e);
          else if (code === 6 || code === 21) { const id = u16(); chars[id] = { t: 'image', kind: 'jpeg', data: b.subarray(P, e), tables: code === 6 ? tables : null }; }
          else if (code === 35 || code === 90) { const id = u16(), n = u32(); if (code === 90) u16(); chars[id] = { t: 'image', kind: 'jpeg', data: b.subarray(P, P + n), alpha: b.subarray(P + n, e) }; }
          else if (code === 20 || code === 36) { const id = u16(), f = u8(), w = u16(), hh = u16(), n = f === 3 ? u8() + 1 : 0; chars[id] = { t: 'image', kind: 'raw', format: f, w, h: hh, colors: n, alphaOn: code === 36, data: b.subarray(P, e) }; }
          else if (!IGNORE.has(code)) skipped[code] = (skipped[code] || 0) + 1;
        } catch (err) { skipped['error: ' + err.message] = (skipped['error: ' + err.message] || 0) + 1; }
        P = e; B = 0;
      }
      if (now.length) frames.push(now);
      return tune && tune.list.length ? { frames, labels, tune: tune.list } : { frames, labels };
    }
    const stage = rect(), fps = (u8() / 256) + u8(); u16();
    const main = timeline(b.length);
    return { stage, fps, chars, symbols, main: { t: 'sprite', ...main }, skipped };
  }

  // turns the steps of a drawing into closed areas per colour, followed by the lines
  function build(list, st) {
    const out = []; let F = [], L = [], cur = st, x = 0, y = 0, f0 = 0, f1 = 0, l = 0;
    const flush = () => {
      F.forEach((edges, i) => { const fill = cur.fills[i - 1]; if (edges && fill) out.push({ fill, subs: join(edges) }); });
      L.forEach((edges, i) => { const s = cur.lines[i - 1]; if (edges && s) out.push({ line: s, subs: chain(edges) }); }); F = []; L = [];
    };
    for (const r of list) {
      if (r.set) {
        if (r.st) { flush(); cur = r.st; f0 = f1 = l = 0; }
        if (r.x !== undefined) { x = r.x; y = r.y; } if (r.f0 !== undefined) f0 = r.f0; if (r.f1 !== undefined) f1 = r.f1; if (r.l !== undefined) l = r.l; continue;
      }
      const n = r.length, ex = r[n - 2], ey = r[n - 1], go = [x, y, r];
      if (f1) (F[f1] = F[f1] || []).push(go); if (f0) (F[f0] = F[f0] || []).push([ex, ey, n === 2 ? [x, y] : [r[0], r[1], x, y]]); if (l) (L[l] = L[l] || []).push(go);
      x = ex; y = ey;
    }
    flush(); return out;
  }
  const key = (x, y) => Math.round(x * 20) + ',' + Math.round(y * 20);
  function join(edges) {        // edges of one colour come in any order: follow each one to the next until the area is closed
    const from = new Map(); edges.forEach(e => { const k = key(e[0], e[1]); if (!from.has(k)) from.set(k, []); from.get(k).push(e); });
    const subs = [], used = new Set();
    for (const s of edges) {
      if (used.has(s)) continue; used.add(s); const sub = [[s[0], s[1]], s[2]], start = key(s[0], s[1]); let r = s[2], k = key(r[r.length - 2], r[r.length - 1]);
      while (k !== start) { const o = from.get(k); let e; while (o && o.length && used.has(e = o[o.length - 1])) { o.pop(); e = null; } if (!e || used.has(e)) break; used.add(e); sub.push(e[2]); r = e[2]; k = key(r[r.length - 2], r[r.length - 1]); }
      subs.push(sub);
    }
    return subs;
  }
  function chain(edges) { const subs = []; let k = null; for (const e of edges) { if (key(e[0], e[1]) !== k) subs.push([[e[0], e[1]]]); subs[subs.length - 1].push(e[2]); k = key(e[2][e[2].length - 2], e[2][e[2].length - 1]); } return subs; }

  const mix = (a, b, t) => a + (b - a) * t, mixAll = (a, b, t) => a.map((v, i) => mix(v, b[i], t));
  function morphAt(c, t) {      // the drawing between the first and the last form
    const style = (s, e) => s.t === 'solid' ? { t: 'solid', c: mixAll(s.c, e.c, t) } : s.stops ? { ...s, m: mixAll(s.m, e.m, t), stops: s.stops.map((q, i) => [mix(q[0], e.stops[i][0], t), mixAll(q[1], e.stops[i][1], t)]) } : { ...s, m: mixAll(s.m, e.m, t) };
    const st = { fills: c.a.st.fills.map((f, i) => style(f, c.b.st.fills[i])), lines: c.a.st.lines.map((l, i) => ({ ...l, w: mix(l.w, c.b.st.lines[i].w, t), c: mixAll(l.c, c.b.st.lines[i].c, t) })) };
    const list = [], eb = c.b.list; let j = 0, ax = 0, ay = 0, bx = 0, by = 0;
    for (const r of c.a.list) {
      if (r.set) { if (r.x !== undefined) { ax = r.x; ay = r.y; if (eb[j] && eb[j].set) { bx = eb[j].x ?? bx; by = eb[j].y ?? by; j++; } list.push({ ...r, x: mix(ax, bx, t), y: mix(ay, by, t) }); } else list.push(r); continue; }
      while (eb[j] && eb[j].set) { bx = eb[j].x ?? bx; by = eb[j].y ?? by; j++; } const e = eb[j++]; if (!e) break;
      const full = (q, x, y) => q.length === 4 ? q : [(x + q[0]) / 2, (y + q[1]) / 2, q[0], q[1]], qa = r.length === 2 && e.length === 2 ? r : full(r, ax, ay), qb = r.length === 2 && e.length === 2 ? e : full(e, bx, by);
      list.push(mixAll(qa, qb, t)); ax = r[r.length - 2]; ay = r[r.length - 1]; bx = e[e.length - 2]; by = e[e.length - 1];
    }
    return build(list, st);
  }
  const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
  const api = { parse, build, morphAt, mul, ID };
  if (typeof module !== 'undefined') module.exports = api; else root.SWF = api;
})(this);
