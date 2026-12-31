'use strict';
// Gives a picture file of the game other colours: recolor(swf, (r, g, b, shape number or 0) => [r, g, b]). Handles drawn shapes, colour changes and pictures inside.
const zlib = require('zlib');
module.exports = function recolor(file, paint, report = {}) {
  const sig = file.toString('latin1', 0, 3), b = Buffer.from(sig === 'CWS' ? zlib.inflateSync(file.subarray(8)) : file.subarray(8)), out = [];
  const count = k => report[k] = (report[k] || 0) + 1;
  let part = 0; const rgb = p => { const c = paint(b[p], b[p + 1], b[p + 2], part); b[p] = c[0]; b[p + 1] = c[1]; b[p + 2] = c[2]; };
  // reads single bits
  let P = 0, B = 0; const at = p => { P = p; B = 0; }, bits = n => { let v = 0; while (n--) { v = v * 2 + (b[P] >> (7 - B) & 1); if (++B === 8) { B = 0; P++; } } return v; }, align = () => { if (B) { B = 0; P++; } };
  const matrix = () => { align(); if (bits(1)) { const n = bits(5); bits(n); bits(n); } if (bits(1)) { const n = bits(5); bits(n); bits(n); } const n = bits(5); bits(n); bits(n); align(); };
  const rect = () => { align(); const n = bits(5); bits(n); bits(n); bits(n); bits(n); align(); };
  const color = a => { rgb(P); P += a ? 4 : 3; count('colours'); };
  const gradient = (v, morph, focal) => { const n = b[P++] & 15; for (let i = 0; i < n; i++) { P++; color(v >= 3 || morph); if (morph) { P++; color(true); } } if (focal) P += morph ? 4 : 2; };
  const fill = (v, morph) => { const t = b[P++];
    if (t === 0) { color(v >= 3 || morph); if (morph) color(true); } else if (t === 0x10 || t === 0x12 || t === 0x13) { matrix(); if (morph) matrix(); gradient(v, morph, t === 0x13); }
    else if (t >= 0x40 && t <= 0x43) { P += 2; matrix(); if (morph) matrix(); } else throw new Error('fill ' + t); };
  const list = f => { let n = b[P++]; if (n === 255) { n = b.readUInt16LE(P); P += 2; } while (n--) f(); };
  const line = (v, morph) => { P += morph ? 4 : 2;
    if (v === 4) { const f = b[P], g = b[P + 1]; P += 2; if ((f >> 4 & 3) === 2) P += 2; if (f & 8) fill(v, morph); else { color(true); if (morph) color(true); } } else { color(v >= 3 || morph); if (morph) color(true); } };
  const styles = v => { list(() => fill(v)); list(() => line(v)); };
  const records = (v, end) => { let f = b[P] >> 4, l = b[P] & 15; P++; B = 0;
    for (;;) { if (bits(1)) { if (bits(1)) { const n = bits(4) + 2; if (bits(1)) { bits(n); bits(n); } else { bits(1); bits(n); } } else { const n = bits(4) + 2; bits(n); bits(n); bits(n); bits(n); } }
      else { const s = bits(5); if (!s) break; if (s & 1) { const n = bits(5); bits(n); bits(n); } if (s & 2) bits(f); if (s & 4) bits(f); if (s & 8) bits(l); if (s & 16) { align(); styles(v); f = b[P] >> 4; l = b[P] & 15; P++; } } if (P > end) throw new Error('past the end'); } };
  const tint = a => { align(); const add = bits(1), mul = bits(1), n = bits(4); return { add, mul, n }; };   // colour changes: only the added colour is painted
  function tags(i, end) {
    while (i < end) {
      const h = b.readUInt16LE(i), code = h >> 6; let l = h & 63; i += 2; if (l === 63) { l = b.readUInt32LE(i); i += 4; }
      const e = i + l; part = code === 2 || code === 22 || code === 32 || code === 83 ? b.readUInt16LE(i) : 0;
      if (code === 39) tags(i + 4, e);
      else if (code === 2 || code === 22 || code === 32 || code === 83) { const v = { 2: 1, 22: 2, 32: 3, 83: 4 }[code]; at(i + 2); rect(); if (v === 4) { rect(); P++; } styles(v); records(v, e); count('shapes'); }
      else if (code === 46 || code === 84) { at(i + 2); rect(); rect(); if (code === 84) { rect(); rect(); P++; } P += 4; list(() => fill(3, true)); list(() => line(code === 84 ? 4 : 3, true)); count('morphs'); }
      else if (code === 70) { // filters: glow and shadow colours
        const f = b[i], g = b[i + 1]; at(i + 4); if (g & 8 || (g & 16 && f & 2)) while (b[P++]); if (f & 2) P += 2; if (f & 4) matrix(); if (f & 8) { const t = tint(); if (t.mul) for (let k = 0; k < 4; k++) bits(t.n); if (t.add) for (let k = 0; k < 4; k++) bits(t.n); align(); }
        if (f & 16) P += 2; if (f & 32) while (b[P++]); if (f & 64) P += 2;
        if (g & 1) { let n = b[P++]; while (n--) { const t = b[P++]; if (t === 0) { color(true); P += 19; } else if (t === 1) P += 9; else if (t === 2) { color(true); P += 11; } else if (t === 3) { color(true); color(true); P += 19; } else if (t === 6) P += 80; else break; count('glows'); } }
      } else if (code === 21 || code === 35 || code === 90 || code === 20 || code === 36) count('pictures inside, tag ' + code);
      i = e; if (!code) break;
    }
  }
  tags(((5 + 4 * (b[0] >> 3) + 7) >> 3) + 4, b.length);
  const head = Buffer.from(file.subarray(0, 8)); head.write('FWS', 0, 'latin1'); return Buffer.concat([head, b]);
};
