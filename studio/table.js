'use strict';
// Reads the game's own tables (jutsu and so on) out of language/data_library_en.swf as plain objects:
// readTable(unpackedSwf, 'skill813') gives { skill1: {...}, skill2: {...}, ... }
module.exports = function readTable(swf, sample) {
  let i = 8 + ((5 + 4 * (swf[8] >> 3) + 7) >> 3) + 4;
  while (i < swf.length) {
    const h = swf.readUInt16LE(i); let l = h & 63; i += 2; if (l === 63) { l = swf.readUInt32LE(i); i += 4; }
    if (h >> 6 === 82) { let q = i + 4; while (swf[q++]); const r = code(swf.subarray(q, i + l), sample); if (r) return r; }
    i += l; if (!(h >> 6)) break;
  }
  throw new Error('table not found: ' + sample);
};
function code(a, sample) {
  let p = 4; const u = () => { let r = 0, s = 0, c; do { c = a[p++]; r |= (c & 127) << s; s += 7; } while (c & 128 && s < 35); return r >>> 0; };
  const ints = [0], uints = [0], dbl = [NaN], str = ['']; let n = u(); for (let k = 1; k < n; k++) ints.push(u() | 0); n = u(); for (let k = 1; k < n; k++) uints.push(u());
  n = u(); for (let k = 1; k < n; k++) { dbl.push(a.readDoubleLE(p)); p += 8; } n = u(); for (let k = 1; k < n; k++) { const L = u(); str.push(a.toString('utf8', p, p + L)); p += L; }
  const want = str.indexOf(sample); if (want < 0) return null;
  n = u(); for (let k = 1; k < n; k++) { p++; u(); } n = u(); for (let k = 1; k < n; k++) { const c = u(); for (let j = 0; j < c; j++) u(); }
  n = u(); for (let k = 1; k < n; k++) { const t = a[p++]; if ([7, 13, 9, 14].includes(t)) { u(); u(); } else if ([15, 16, 27, 28].includes(t)) u(); else if (t === 29) { u(); const c = u(); for (let j = 0; j < c; j++) u(); } }
  const mc = u(); for (let k = 0; k < mc; k++) { const pc = u(); u(); for (let j = 0; j < pc; j++) u(); u(); const f = a[p++]; if (f & 8) { const o = u(); for (let j = 0; j < o; j++) { u(); p++; } } if (f & 128) for (let j = 0; j < pc; j++) u(); }
  n = u(); for (let k = 0; k < n; k++) { u(); const c = u(); for (let j = 0; j < 2 * c; j++) u(); }
  const traits = () => { const t = u(); for (let k = 0; k < t; k++) { u(); const kd = a[p++], ty = kd & 15; u(); u(); if ((ty === 0 || ty === 6) && u()) p++; if (kd & 64) { const c = u(); for (let j = 0; j < c; j++) u(); } } };
  const cc = u(); for (let k = 0; k < cc; k++) { u(); u(); const f = a[p++]; if (f & 8) u(); const ic = u(); for (let j = 0; j < ic; j++) u(); u(); traits(); }
  for (let k = 0; k < cc; k++) { u(); traits(); } const sc = u(); for (let k = 0; k < sc; k++) { u(); traits(); }
  const bodies = u(), key = Buffer.from([0x2c, ...(x => { const o = []; do { o.push(x & 127 | (x > 127 ? 128 : 0)); x >>>= 7; } while (x); return o; })(want)]);
  for (let k = 0; k < bodies; k++) {
    u(); u(); u(); u(); u(); const size = u(), end = p + size;
    if (a.subarray(p, end).indexOf(key) >= 0) { const r = run(end); if (r) return r; }
    p = end; const x = u(); for (let j = 0; j < 5 * x; j++) u(); traits();
  }
  return null;
  // only what builds plain data is followed; anything else empties the stack
  function run(end) {
    const st = []; let best = null;
    while (p < end) {
      const o = a[p++];
      if (o === 0x2c) st.push(str[u()]); else if (o === 0x2d) st.push(ints[u()]); else if (o === 0x2e) st.push(uints[u()]); else if (o === 0x2f) st.push(dbl[u()]);
      else if (o === 0x24) st.push(a.readInt8(p++)); else if (o === 0x25) st.push(u() << 16 >> 16); else if (o === 0x20 || o === 0x21) st.push(null); else if (o === 0x26) st.push(true); else if (o === 0x27) st.push(false); else if (o === 0x28) st.push(NaN);
      else if (o === 0x55) { const c = u(), v = st.splice(Math.max(0, st.length - 2 * c)), r = {}; for (let j = 0; j < v.length; j += 2) r[v[j]] = v[j + 1]; st.push(r); if (r[sample] && typeof r[sample] === 'object') best = r; }
      else if (o === 0x56) { const c = u(); st.push(st.splice(st.length - c)); }
      else if (o === 0x5d || o === 0x60 || o === 0x5e) { u(); st.push({}); } else if (o === 0x4a) { u(); const c = u(); st.splice(st.length - c - 1); const r = {}; st.push(r); }
      else if (o === 0x61 || o === 0x68) { u(); st.splice(-2); } else if (o === 0x66) { u(); } else if (o === 0xd0) st.push({}); else if (o === 0x30 || o === 0x47 || o === 0x29) st.pop(); else return best;
    }
    return best;
  }
}
