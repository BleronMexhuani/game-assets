'use strict';
// The words in the old files. Fixed words become outlines like every other drawing (their letters come from the font inside the file);
// fields whose words change while playing become { text, size, c, al, b } and are written by the engine.
module.exports = function texts(swf) {
  const out = {}, fonts = {}; let i = 8 + ((5 + 4 * (swf[8] >> 3) + 7) >> 3) + 4, b = swf, P = 0, bp = 0;
  const bits = n => { let v = 0; while (n--) { v = v * 2 + (b[P] >> 7 - bp & 1); if (++bp === 8) { bp = 0; P++; } } return v; }, sb = n => { const v = bits(n); return n && v >= 2 ** (n - 1) ? v - 2 ** n : v; }, align = () => { if (bp) { bp = 0; P++; } };
  const u8 = () => b[P++], u16 = () => { P += 2; return b[P - 2] | b[P - 1] << 8; }, s16 = () => u16() << 16 >> 16, u32 = () => { P += 4; return b.readUInt32LE(P - 4); };
  const rect = () => { align(); const n = bits(5), r = [sb(n), sb(n), sb(n), sb(n)]; align(); return r.map(v => v / 20); };
  const matrix = () => { align(); let a = 1, d = 1, s0 = 0, s1 = 0; if (bits(1)) { const n = bits(5); a = sb(n) / 65536; d = sb(n) / 65536; } if (bits(1)) { const n = bits(5); s0 = sb(n) / 65536; s1 = sb(n) / 65536; } const n = bits(5), x = sb(n) / 20, y = sb(n) / 20; align(); return [a, s0, s1, d, x, y]; };
  const colour = alpha => { const c = [u8(), u8(), u8()]; if (alpha) { const a = u8(); if (a < 255) c.push(a); } return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); }, zstr = () => { const s = P; while (b[P]) P++; return b.toString('utf8', s, P++); };
  // one letter: a list of commands in font units
  function glyph(at) {
    P = at; bp = 0; let f = bits(4), l = bits(4), x = 0, y = 0; const o = [];
    for (;;) {
      if (bits(1)) { const line = bits(1), n = bits(4) + 2; if (line) { let dx = 0, dy = 0; if (bits(1)) { dx = sb(n); dy = sb(n); } else if (bits(1)) dy = sb(n); else dx = sb(n); x += dx; y += dy; o.push(['l', x, y]); } else { const cx = x + sb(n), cy = y + sb(n); x = cx + sb(n); y = cy + sb(n); o.push(['q', cx, cy, x, y]); } continue; }
      const s = bits(5); if (!s) break; if (s & 1) { const n = bits(5); x = sb(n); y = sb(n); o.push(['M', x, y]); } if (s & 2) bits(f); if (s & 4) bits(f); if (s & 8) bits(l); if (s & 16) break;
    }
    return o;
  }
  const num = v => Math.round(v * 100) / 100;
  while (i < b.length) {
    const h = b.readUInt16LE(i); let l = h & 63; i += 2; if (l === 63) { l = b.readUInt32LE(i); i += 4; } const code = h >> 6, end = i + l; P = i; bp = 0;
    if (code === 48 || code === 75) {
      const id = u16(), fl = u8(); u8(); const nl = u8(), name = b.toString('utf8', P, P + nl).replace(/\0/g, ''); P += nl; const n = u16(), base = P, wide = fl & 8, off = []; for (let k = 0; k < n; k++) off.push(wide ? u32() : u16()); if (wide) u32(); else u16();
      fonts[id] = { name, bold: fl & 1, k: code === 75 ? 20480 : 1024, at: off.map(v => base + v), glyphs: {} };
    } else if (code === 88) { const f = fonts[u16()]; if (f) f.name = zstr() || f.name; }
    else if (code === 11 || code === 33) {
      const id = u16(), box = rect(), m = matrix(), gb = u8(), ab = u8(), d = []; let font = null, size = 12, c = '#000000', x = 0, y = 0;
      for (;;) {
        const f = u8(); if (!f) break; if (f & 8) font = fonts[u16()]; if (f & 4) c = colour(code === 33); if (f & 1) x = s16() / 20; if (f & 2) y = s16() / 20; if (f & 8) size = u16() / 20;
        const n = u8(), run = []; for (let k = 0; k < n; k++) run.push([bits(gb), sb(ab) / 20]); align(); const back = P; let s = '';
        for (const [g, adv] of run) {
          if (font && font.at[g] !== undefined) { const o = font.glyphs[g] = font.glyphs[g] || glyph(font.at[g]), k = size / font.k, p = (X, Y) => { const u = x + X * k, v = y + Y * k; return Math.round((m[0] * u + m[2] * v + m[4]) * 20) + ' ' + Math.round((m[1] * u + m[3] * v + m[5]) * 20); }; let open = false; for (const [t, ...v] of o) { if (t === 'M') { if (open) s += 'z'; s += 'M' + p(v[0], v[1]); open = true; } else { if (!open) { s += 'M' + p(0, 0); open = true; } s += t === 'l' ? 'L' + p(v[0], v[1]) : 'Q' + p(v[0], v[1]) + ' ' + p(v[2], v[3]); } } if (open) s += 'z'; }
          x += adv;
        }
        if (s) d.push([c, s]); P = back; bp = 0;
      }
      const q = [[box[0], box[2]], [box[1], box[2]], [box[0], box[3]], [box[1], box[3]]].map(([u, v]) => [m[0] * u + m[2] * v + m[4], m[1] * u + m[3] * v + m[5]]); out[id] = { d, b: [Math.min(...q.map(v => v[0])), Math.max(...q.map(v => v[0])), Math.min(...q.map(v => v[1])), Math.max(...q.map(v => v[1]))].map(num) };
    } else if (code === 37) {
      const id = u16(), box = rect(), f = u8(), g = u8(), o = { b: box.map(num), size: 12, c: '#000000' }; let font = null; if (f & 1) font = fonts[u16()]; if (g & 128) zstr(); if (f & 1 || g & 128) o.size = u16() / 20; if (f & 4) o.c = colour(true); if (f & 2) u16(); if (g & 32) { const a = u8(); if (a) o.al = a; P += 6; o.gap = s16() / 20 || undefined; } zstr(); let t = f & 128 ? zstr() : ''; if (g & 2) t = t.replace(/<\/p>(?=.)/gi, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); o.text = t.replace(/\r/g, '\n').trimEnd(); if (f & 32) o.wrap = 1; if (font && font.bold) o.bold = 1; if (font) o.font = font.name; out[id] = o;
    }
    i = end; if (!code) break;
  }
  return out;
};
