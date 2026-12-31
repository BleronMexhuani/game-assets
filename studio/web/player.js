// Draws what swf.js has read on a canvas, frame by frame.
(function (root) {
  'use strict';
  const { morphAt, mul, ID } = root.SWF, NOCX = [1, 1, 1, 1, 0, 0, 0, 0];
  const BLEND = { 3: 'multiply', 4: 'screen', 5: 'lighten', 6: 'darken', 7: 'difference', 8: 'lighter', 13: 'overlay', 14: 'hard-light' };
  const cxMul = (o, i) => o === NOCX ? i : [0, 1, 2, 3].map(k => o[k] * i[k]).concat([0, 1, 2, 3].map(k => o[k] * i[k + 4] + o[k + 4]));
  const css = (c, x) => { const v = k => Math.max(0, Math.min(255, Math.round(c[k] * x[k] + x[k + 4]))), a = Math.max(0, Math.min(1, c[3] * x[3] + x[7] / 255)); return 'rgba(' + v(0) + ',' + v(1) + ',' + v(2) + ',' + a.toFixed(3) + ')'; };
  const pathOf = p => p.path || (p.path = toPath(p.subs, p.fill));
  function toPath(subs, close) { const q = new Path2D(); for (const s of subs) { q.moveTo(s[0][0], s[0][1]); for (let i = 1; i < s.length; i++) { const e = s[i]; e.length === 2 ? q.lineTo(e[0], e[1]) : q.quadraticCurveTo(e[0], e[1], e[2], e[3]); } if (close) q.closePath(); } return q; }

  const inflate = async data => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  // the pictures inside a file are unpacked once, before the first frame
  async function images(movie) {
    for (const c of Object.values(movie.chars)) {
      if (c.t !== 'image' || c.canvas) continue;
      try {
        if (c.kind === 'raw') {
          const d = await inflate(c.data), cv = c.canvas = new OffscreenCanvas(c.w, c.h), x = cv.getContext('2d'), im = x.createImageData(c.w, c.h), o = im.data, n = c.w * c.h, un = (v, a) => a ? Math.min(255, v * 255 / a) : 0;
          if (c.format === 5) for (let i = 0; i < n; i++) { const a = c.alphaOn ? d[i * 4] : 255; for (let k = 0; k < 3; k++) o[i * 4 + k] = un(d[i * 4 + 1 + k], a); o[i * 4 + 3] = a; }
          else if (c.format === 3) { const e = c.alphaOn ? 4 : 3, row = c.w + 3 & ~3, base = c.colors * e; for (let y = 0; y < c.h; y++) for (let q = 0; q < c.w; q++) { const p = d[base + y * row + q] * e, i = (y * c.w + q) * 4, a = c.alphaOn ? d[p + 3] : 255; for (let k = 0; k < 3; k++) o[i + k] = un(d[p + k], a); o[i + 3] = a; } }
          x.putImageData(im, 0, 0);
        } else {
          let j = c.data; if (j[0] === 0xff && j[1] === 0xd9 && j[2] === 0xff && j[3] === 0xd8) j = j.subarray(4);
          if (c.tables && c.tables.length > 4) j = new Uint8Array([...c.tables.subarray(0, c.tables.length - 2), ...j.subarray(2)]);
          const im = await createImageBitmap(new Blob([j])), cv = c.canvas = new OffscreenCanvas(im.width, im.height), x = cv.getContext('2d'); x.drawImage(im, 0, 0);
          if (c.alpha && c.alpha.length) { const a = await inflate(c.alpha), q = x.getImageData(0, 0, cv.width, cv.height); for (let i = 0; i < a.length; i++) q.data[i * 4 + 3] = a[i]; x.putImageData(q, 0, 0); }
        }
      } catch (e) { console.warn('picture not read', e); c.canvas = new OffscreenCanvas(1, 1); }
    }
    return movie;
  }

  // one running copy of a sprite: what lies on which depth, and which frame it is on
  class Clip {
    constructor(movie, char) { this.movie = movie; this.char = char; this.reset(); }
    reset() { this.frame = -1; this.list = new Map(); this.step(); }
    step() {
      const f = this.char.frames; if (this.frame >= 0) for (const o of this.list.values()) if (o.clip2) o.clip2.step();
      if (f.length < 2 && this.frame === 0) return;
      if (++this.frame >= f.length) { this.frame = 0; const old = this.list; this.list = new Map(); this.old = old; }
      for (const p of f[this.frame] || []) this.put(p); this.old = null;
    }
    put(p) {
      if (p.op === 'sound') return;
      if (p.op === 'remove') return void this.list.delete(p.depth);
      const had = this.list.get(p.depth); let o;
      if (p.op === 'move') { if (!had) return; o = had; } else {
        o = { m: ID, cx: NOCX }; if (p.op === 'replace' && had) Object.assign(o, had, { clip2: null });
        o.id = p.id ?? o.id; o.char = this.movie.chars[o.id]; const before = this.old && this.old.get(p.depth);
        if (o.char && o.char.t === 'sprite') o.clip2 = before && before.id === o.id && before.clip2 ? before.clip2 : new Clip(this.movie, o.char); this.list.set(p.depth, o);
      }
      if (p.m) o.m = p.m; if (p.cx) o.cx = p.cx; if (p.ratio !== undefined) o.ratio = p.ratio; if (p.name) o.name = p.name; if (p.clip) o.mask = p.clip; if (p.filters) o.filters = p.filters; if (p.blend !== undefined) o.blend = p.blend; if (p.visible !== undefined) o.visible = p.visible;
    }
  }

  function drawPaths(ctx, movie, paths, cx, tint) {
    for (const p of paths) {
      if (p.fill) {
        const f = p.fill; let s;
        if (f.t === 'solid') s = css(tint ? tint(f.c) : f.c, cx);
        else if (f.stops) { ctx.save(); const g = f.t === 'linear' ? ctx.createLinearGradient(-16384, 0, 16384, 0) : ctx.createRadialGradient(f.focal * 16384, 0, 0, 0, 0, 16384); for (const [o, c] of f.stops) g.addColorStop(Math.max(0, Math.min(1, o)), css(tint ? tint(c) : c, cx)); const m = f.m; ctx.clip(pathOf(p), 'evenodd'); if (Math.abs(m[0] * m[3] - m[1] * m[2]) > 1e-12) { ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]); ctx.fillStyle = g; ctx.fillRect(-1e6, -1e6, 2e6, 2e6); } ctx.restore(); continue; }
        else { const im = movie.chars[f.id]; if (!im || !im.canvas) continue; const q = ctx.createPattern(im.canvas, f.repeat ? 'repeat' : 'no-repeat'), m = f.m; q.setTransform(new DOMMatrix([m[0] , m[1], m[2], m[3], m[4], m[5]])); s = q; ctx.save(); ctx.globalAlpha *= Math.max(0, Math.min(1, cx[3])); ctx.fillStyle = s; ctx.fill(pathOf(p), 'evenodd'); ctx.restore(); continue; }
        ctx.fillStyle = s; ctx.fill(pathOf(p), 'evenodd');
      } else { const l = p.line, t = ctx.getTransform(), k = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c)) || 1; ctx.strokeStyle = css(tint ? tint(l.c) : l.c, cx); ctx.lineWidth = Math.max(l.w, 1 / k); ctx.lineCap = l.cap; ctx.lineJoin = l.join; ctx.stroke(pathOf(p)); }
    }
  }
  const pathsAt = o => o.char.t === 'shape' ? o.char.paths : o.char.t === 'morph' ? morphAt(o.char, o.ratio || 0) : [];
  function outline(clip, m, into) { for (const o of clip.list.values()) { const q = mul(m, o.m); if (o.clip2) outline(o.clip2, q, into); else if (o.char) for (const p of pathsAt(o)) if (p.fill) into.addPath(toPath(p.subs, true), new DOMMatrix(q)); } return into; }

  // opt.tint(name, colour) can change the colour of a named layer, opt.hide(name) leaves one out
  function drawClip(ctx, clip, cx, opt, name) {
    const all = [...clip.list.entries()].sort((a, b) => a[0] - b[0]); let until = 0, open = 0;
    for (const [depth, o] of all) {
      if (open && depth > until) { ctx.restore(); open = 0; }
      if (o.mask && opt.whole) continue; if (o.mask) { if (open) ctx.restore(); ctx.save(); const part = { list: new Map([[1, o]]) }; ctx.clip(outline(part, ID, new Path2D())); until = o.mask; open = 1; continue; }
      if (!o.char || o.visible === false) continue; const nm = o.name || name; if (opt.hide && opt.hide(nm)) continue;
      const c = cxMul(cx, o.cx); if (c[3] <= 0 && c[7] <= 0) continue;
      const fx = (o.filters || []).filter(f => f.t !== 'matrix' && !f.inner), layer = fx.length || BLEND[o.blend]; let to = ctx;
      if (layer) { to = new OffscreenCanvas(ctx.canvas.width, ctx.canvas.height).getContext('2d'); to.setTransform(ctx.getTransform()); }
      to.save(); to.transform(o.m[0], o.m[1], o.m[2], o.m[3], o.m[4], o.m[5]);
      if (o.clip2) drawClip(to, o.clip2, c, opt, nm); else drawPaths(to, clip.movie, pathsAt(o), c, opt.tint && (k => opt.tint(nm, k)));
      to.restore();
      if (layer) { ctx.save(); const t = ctx.getTransform(), k = Math.hypot(t.a, t.b); ctx.setTransform(1, 0, 0, 1, 0, 0); if (BLEND[o.blend]) ctx.globalCompositeOperation = BLEND[o.blend];
        ctx.filter = fx.map(f => f.t === 'blur' ? 'blur(' + (f.x * k / 3).toFixed(2) + 'px)' : 'drop-shadow(' + ((f.dx || 0) * k).toFixed(1) + 'px ' + ((f.dy || 0) * k).toFixed(1) + 'px ' + (f.x * k / 3).toFixed(1) + 'px ' + css(f.c, NOCX) + ')').join(' ') || 'none'; ctx.drawImage(to.canvas, 0, 0); ctx.restore(); }
    }
    if (open) ctx.restore();
  }

  // the space a clip needs, looking at up to `steps` frames
  function boundsOf(movie, char, steps = 1) {
    const clip = new Clip(movie, char), r = [1e9, 1e9, -1e9, -1e9];
    const look = (c, m) => { for (const o of c.list.values()) { if (!o.char || o.mask) continue; const q = mul(m, o.m); if (o.clip2) look(o.clip2, q); else if (o.char.bounds) { const [a, z, t, b] = o.char.bounds; for (const [x, y] of [[a, t], [z, t], [a, b], [z, b]]) { const u = q[0] * x + q[2] * y + q[4], v = q[1] * x + q[3] * y + q[5]; r[0] = Math.min(r[0], u); r[1] = Math.min(r[1], v); r[2] = Math.max(r[2], u); r[3] = Math.max(r[3], v); } } } };
    for (let i = 0; i < Math.min(steps, char.frames.length); i++) { look(clip, ID); clip.step(); } return r[0] > r[2] ? [0, 0, 1, 1] : r;
  }
  root.Player = { images, Clip, drawClip, drawPaths, boundsOf, toPath, NOCX };
})(window);
