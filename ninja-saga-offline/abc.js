'use strict';
// Writes a small class in the game's own code format. Used for the reset window and for the Events menu.
const u30 = n => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
module.exports = function () {
  const strs = [''], S = s => { let i = strs.indexOf(s); if (i < 0) i = strs.push(s) - 1; return u30(i + 1); };
  const spaces = [], N = s => { S(s); let i = spaces.indexOf(s); if (i < 0) i = spaces.push(s) - 1; return i + 1; };
  const names = [], Q = (n, space = '') => { const k = space + '::' + n; let i = names.findIndex(x => x.k === k); if (i < 0) i = names.push({ k, a: N(space), b: S(n) }) - 1; return u30(i + 1); };
  const a = { Q, lex: (n, s) => [0x60, ...Q(n, s)], get: n => [0x66, ...Q(n)], str: s => [0x2c, ...S(s)], loc: n => [0xd0 + n], put: n => [0xd4 + n],
    call: (n, c) => [0x46, ...Q(n), c], run: (n, c, s) => [0x4f, ...Q(n, s), c], make: (n, s, args) => [0x5d, ...Q(n, s), ...args.flat(), 0x4a, ...Q(n, s), args.length],
    unless: code => [0x11, code.length & 255, code.length >> 8, 0, ...code], when: code => [0x12, code.length & 255, code.length >> 8, 0, ...code], end: [0x47] };
  // methods: [name, number of arguments ('any' = whatever is sent), code]; the class extends base, start runs when it is made
  // getters: [name, code] are read from the class itself; statics: [name, number of arguments, code] are called on the class itself
  a.build = ({ name, space, base, baseSpace, start = [], methods, getters = [], statics = [], makeOne }) => {
    const me = Q(name, space), up = Q(base, baseSpace), obj = [0xd0, 0x30], wrap = c => [...obj, ...c, ...a.end];
    const bodies = [[0, wrap([])], [0, wrap([0xd0, 0x49, 0, ...start])], ...methods.map(m => [m[1], wrap(m[2])]), ...getters.map(g => [0, wrap(g[1])]), ...statics.map(m => [m[1], wrap(m[2])]),
      [0, wrap([0x65, 0, 0x60, ...up, 0x30, 0x60, ...up, 0x58, 0, 0x1d, 0x68, ...me, ...(makeOne ? [0x5d, ...me, 0x4a, ...me, 0, 0x29] : [])])]];
    const last = bodies.length - 1;
    const tail = [...u30(bodies.length), ...bodies.flatMap(([n]) => n === 'any' ? [0, 0, 0, 4] : [n, 0, ...Array(n).fill(0), 0, 0]), 0, 1, ...me, ...up, 0x01, 0, 1,
      ...u30(methods.length), ...methods.flatMap((m, i) => [...Q(m[0]), 0x01, 0, 2 + i]), 0, ...u30(getters.length + statics.length), ...getters.flatMap((g, i) => [...Q(g[0]), 0x02, 0, 2 + methods.length + i]), ...statics.flatMap((g, i) => [...Q(g[0]), 0x01, 0, 2 + methods.length + getters.length + i]), 1, last, 1, ...me, 0x04, 1, 0, ...u30(bodies.length),
      ...bodies.flatMap(([n, code], i) => [i, 12, (n === 'any' ? 1 : n) + 4, 1, 9, ...u30(code.length), ...code, 0, 0])];
    return Buffer.from([16, 0, 46, 0, 0, 0, 0, ...u30(strs.length + 1), ...strs.flatMap(s => [...u30(Buffer.byteLength(s)), ...Buffer.from(s)]),
      ...u30(spaces.length + 1), ...spaces.flatMap(s => [0x16, ...S(s)]), 0, ...u30(names.length + 1), ...names.flatMap(x => [0x07, x.a, ...x.b]), ...tail]);
  };
  return a;
};
module.exports.tag = (code, data) => { const h = Buffer.alloc(6); h.writeUInt16LE(code << 6 | 63); h.writeUInt32LE(data.length, 2); return Buffer.concat([h, data]); };
