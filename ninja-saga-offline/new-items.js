'use strict';
// New things for the private game: a jutsu, a weapon, an outfit and a back item. Each is made in memory from a file
// that is already there: new number, new colours, new values. The files on disk are not changed.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const recolor = require('./recolor.js'), writer = require('./abc.js');
const hsl = (R, G, B) => { R /= 255; G /= 255; B /= 255; const M = Math.max(R, G, B), m = Math.min(R, G, B), l = (M + m) / 2, d = M - m; if (!d) return [0, 0, l];
  return [(M === R ? (G - B) / d + (G < B ? 6 : 0) : M === G ? (B - R) / d + 2 : (R - G) / d + 4) * 60, l > .5 ? d / (2 - M - m) : d / (M + m), l]; };
const rgb = (h, s, l) => { const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * Math.max(0, Math.min(1, l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))))); }; return [f(0), f(8), f(4)]; };
const paint = (from, to, hue, sat = 1, light = 1, least = .12) => (R, G, B) => { let [h, s, l] = hsl(R, G, B); if (h > 300) h -= 360; return s < least || h < from || h > to ? [R, G, B] : rgb(hue(h), Math.min(1, s * sat), Math.min(.97, l * light)); };
const emerald = paint(-60, 18, () => 152, .85, 1.1, .3);
const frostBlade = (R, G, B) => { const [h, s, l] = hsl(R, G, B); return h > 150 && h < 260 && s > .12 ? rgb(150, Math.min(1, s * 1.35), Math.min(.95, l * 1.12)) : [R, G, B]; };
const ice = (R, G, B) => { let [h, s, l] = hsl(R, G, B); if (s < .2) return [R, G, B]; if (h > 300) h -= 360; return h < 70 ? rgb(196, .85, Math.min(.92, .28 + l * .85)) : rgb(172, .6, Math.min(.92, .3 + l * .7)); };

// what is new: the row it starts from, its own number and its own values
const JADE = 'Shisui\'s first Susanoo: a skeleton of jade. Increase 65% damage for 5 turns. The Susanoo attacks the target whenever you attack, and every blow makes the target bleed for 2 turns (20% more damage taken).';
const EMERALD = 'Shisui\'s second Susanoo: an emerald warrior in gold. Increase 70% damage and reduce 70% damage taken for 5 turns. The Susanoo attacks the target whenever you attack. Every blow restores 5% of your HP and has a 35% chance to stun the target for 1 turn. If not, the target burns.';
const PERFECT = 'Shisui\'s perfect Susanoo with wings and a spiral lance. Increase 80% damage and reduce 80% damage taken for 6 turns. The Susanoo attacks the target whenever you attack. Every blow takes 10% of its HP and has a 50% chance to remove all its positive status. (This buff cannot be dispersed)';
const ROWS = [
  { from: 'skill813', key: 'skill967', set: { dbid: 967, name: 'Shisui\'s Susanoo: Jade Skeleton', swfName: 'skill_967', vendor: true, crystal: 500, damage: 500, cp: 500, cooldown: 14, description: JADE, tooltip: JADE }, effect: { amount: 65, duration: 6 } },
  { from: 'skill814', key: 'skill968', set: { dbid: 968, name: 'Shisui\'s Susanoo: Emerald Warrior', swfName: 'skill_968', vendor: true, crystal: 1000, damage: 600, cp: 600, cooldown: 15, description: EMERALD, tooltip: EMERALD }, effect: { amount: 70, duration: 6 } },
  { from: 'skill815', key: 'skill816', set: { dbid: 816, name: 'Shisui\'s Perfect Green Susanoo', swfName: 'skill_816', vendor: true, crystal: 2000, damage: 700, cp: 700, cooldown: 15, description: PERFECT, tooltip: PERFECT }, effect: { amount: 80, duration: 7 } },
  { from: 'wpn1702', key: 'wpn1802', set: { name: 'Shisui\'s Frost Blade 2027', swfName: 'wpn_1802', damage: 1000, crystal: 0, level: 1, rarity: 5 }, more: 'New Year 2027 gift, forged for the green Susanoo. ' },
  { from: 'set2282', key: 'set2888', set: { name: 'Emerald New Year Armor 2027', swfName: 'set_2188_0', crystal: 0, level: 1, rarity: 5, description: 'New Year 2027 gift. The armor of the green Susanoo.' } },
  { from: 'set2283', key: 'set2889', set: { name: 'Emerald New Year Armor 2027', swfName: 'set_2188_1', crystal: 0, level: 1, rarity: 5, description: 'New Year 2027 gift. The armor of the green Susanoo.' } },
  { from: 'back704', key: 'back904', set: { name: 'Nine Tails of Ice 2027', swfName: 'back_904', crystal: 0, level: 1, rarity: 5 }, more: 'New Year 2027 gift. ' },
];
// The jutsu made in the studio come after the built-in ones
const mods = require('../studio/mods.js'), rows = () => ROWS.concat(mods.jutsuRows());
const forms = require('./susanoo.js'), { dress } = require('./art.js');
const FILES = { 'skills/skill_967.swf': ['skills/skill_813.swf', '813', '967', forms.jade.paint, forms.jade.parts], 'skills/skill_968.swf': ['skills/skill_814.swf', '814', '968', forms.warrior.paint, forms.warrior.parts], 'skills/skill_816.swf': ['skills/skill_815.swf', '815', '816', forms.perfect.paint, forms.perfect.parts],
  'items/wpn_1802.swf': ['items/wpn_1702.swf', '1702', '1802', frostBlade],
  'items/set_2188_0.swf': ['items/set_1188_0.swf', '1188', '2188', emerald], 'items/set_2188_1.swf': ['items/set_1188_1.swf', '1188', '2188', emerald], 'items/back_904.swf': ['items/back_704.swf', '704', '904', ice] };

const plain = b => b.toString('latin1', 0, 3) === 'CWS' ? Buffer.concat([Buffer.from('FWS'), b.subarray(3, 8), zlib.inflateSync(b.subarray(8))]) : Buffer.from(b);
const cache = {};
function file(name, folder) {
  const hair = mods.hairFile(name, folder); if (hair) return hair;
  const mod = mods.jutsuFile(name), f = mod ? mod.from : FILES[name]; if (!f) return null;
  if (cache[name] && cache[name].of === (mod && mod.of)) return cache[name].b;
  const b = make(f, folder); cache[name] = { b, of: mod && mod.of }; return b;
}
file.build = (j, folder) => make(mods.jutsuParts(j), folder);
function make(f, folder) {
  let b = plain(recolor(plain(fs.readFileSync(path.join(folder, f[0]))), f[3])); if (f[4]) b = dress(b, f[4]); const kind = /[a-z]+(?=_)/.exec(f[0].split('/')[1])[0];
  let named = 0; for (const m of b.toString('latin1').matchAll(new RegExp('(' + kind + '_?)' + f[1] + '(?!\\d)', 'gi'))) { b.write(f[2], m.index + m[1].length, 'latin1'); named++; }
  if (!named) throw new Error('This one cannot be copied: its file does not carry its own number. Start from another one.'); return b;
}

const num = n => { const o = []; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return Buffer.from(o); };
const eachTag = (b, f) => { let i = 8 + ((5 + 4 * (b[8] >> 3) + 7) >> 3) + 4; while (i < b.length) { const at = i, h = b.readUInt16LE(i); let l = h & 63; i += 2; if (l === 63) { l = b.readUInt32LE(i); i += 4; } if (f(h >> 6, i, l, at)) return; i += l; if (!(h >> 6)) return; } };

// adds the rows to the game's table (language/data_library_en.swf)
function table(swf) {
  let out = swf;
  eachTag(swf, (code, start, len, tagAt) => {
    if (code !== 82) return false;
    let q = start + 4; while (swf[q++]); const a = swf.subarray(q, start + len); let p = 4;
    const u = () => { let r = 0, s = 0, c; do { c = a[p++]; r |= (c & 127) << s; s += 7; } while (c & 128 && s < 35); return r >>> 0; };
    let n = u(); for (let k = 1; k < n; k++) u(); n = u(); for (let k = 1; k < n; k++) u(); n = u(); if (n) p += 8 * (n - 1);
    const countAt = p, texts = ['']; n = u(); const countEnd = p; for (let k = 1; k < n; k++) { const L = u(); texts.push(a.toString('utf8', p, p + L)); p += L; }
    const poolEnd = p, added = [], id = s => { let i = texts.indexOf(s); if (i < 1) { const b = Buffer.from(s); i = texts.push(s) - 1; added.push(Buffer.concat([num(b.length), b])); } return i; };
    if (texts.indexOf('skill815') < 0) return false;
    // skip to the code of the method that builds the table
    n = u(); for (let k = 1; k < n; k++) { p++; u(); } n = u(); for (let k = 1; k < n; k++) { const c = u(); for (let j = 0; j < c; j++) u(); }
    n = u(); for (let k = 1; k < n; k++) { const t = a[p++]; if ([7, 13, 9, 14].includes(t)) { u(); u(); } else if ([15, 16, 27, 28].includes(t)) u(); else if (t === 29) { u(); const c = u(); for (let j = 0; j < c; j++) u(); } }
    const mc = u(); for (let k = 0; k < mc; k++) { const pc = u(); u(); for (let j = 0; j < pc; j++) u(); u(); const f = a[p++]; if (f & 8) { const o = u(); for (let j = 0; j < o; j++) { u(); p++; } } if (f & 128) for (let j = 0; j < pc; j++) u(); }
    n = u(); for (let k = 0; k < n; k++) { u(); const c = u(); for (let j = 0; j < 2 * c; j++) u(); }
    const traits = () => { const t = u(); for (let k = 0; k < t; k++) { u(); const kd = a[p++], ty = kd & 15; u(); u(); if ((ty === 0 || ty === 6) && u()) p++; if (kd & 64) { const c = u(); for (let j = 0; j < c; j++) u(); } } };
    const cc = u(); for (let k = 0; k < cc; k++) { u(); u(); const f = a[p++]; if (f & 8) u(); const ic = u(); for (let j = 0; j < ic; j++) u(); u(); traits(); }
    for (let k = 0; k < cc; k++) { u(); traits(); } const sc = u(); for (let k = 0; k < sc; k++) { u(); traits(); }
    const bodies = u(), push = s => Buffer.concat([Buffer.from([0x2c]), num(id(s))]);
    for (let k = 0; k < bodies; k++) {
      u(); const stackAt = p, stack = u(), stackEnd = p; u(); u(); u(); const lenAt = p, size = u(), from = p; const c = a.subarray(from, from + size);
      const need = push(ROWS[0].from); if (c.indexOf(need) < 0) { p = from + size; const x = u(); for (let j = 0; j < 5 * x; j++) u(); traits(); continue; }
      // one step of the code: [next position, how many values it leaves, kind, value]
      const step = i => { const o = c[i]; let j = i + 1, v = 0, s = 0, x; const w = () => { v = 0; s = 0; do { x = c[j++]; v |= (x & 127) << s; s += 7; } while (x & 128); return v >>> 0; };
        if (o === 0x2c || o === 0x2d || o === 0x2e || o === 0x2f || o === 0x25) { w(); return [j, 1, o, v]; } if (o === 0x24) return [j + 1, 1, o, c.readInt8(j)]; if (o === 0x20 || o === 0x26 || o === 0x27 || o === 0x21) return [j, 1, o];
        if (o === 0x55) { w(); return [j, 1 - 2 * v, o, v]; } if (o === 0x56) { w(); return [j, 1 - v, o, v]; } if (o === 0x5d) { w(); return [j, 1, o, v]; } if (o === 0x4a) { w(); const m = w(); return [j, -m, o]; } throw new Error('table step ' + o.toString(16) + ' at ' + i); };
      const edits = []; let extra = 0;
      const int = v => v >= 0 && v < 128 ? Buffer.from([0x24, v]) : Buffer.concat([Buffer.from([0x25]), num(v)]), value = v => typeof v === 'boolean' ? Buffer.from([v ? 0x26 : 0x27]) : typeof v === 'number' ? int(v) : push(v);
      for (const r of rows()) { const before = edits.length; try {
        const key = push(r.from); let at = -1, body;
        // the row itself: its number, directly followed by a field name and values that end as one object
        while ((at = c.indexOf(key, at + 1)) >= 0) { const t = step(at + key.length); if (t[2] === 0x2c && ['id', 'name'].includes(texts[t[3]]) || t[2] === 0x2c && texts[step(t[0])[3]] === r.from) break; }
        if (at < 0) { console.log('new items: ' + r.from + ' not found'); continue; }
        body = at + key.length; const parts = [push(r.key)]; let i = body;
        for (;;) { const t = step(i); if (t[2] === 0x55) { parts.push(c.subarray(i, t[0])); i = t[0]; break; }
          const name = texts[t[3]], v0 = t[0]; let v1 = v0;
          // a value is one push, or a list or object that starts with its own pushes: take steps until the next field name is reached
          const first = step(v0); const simple = first[2] !== 0x55 && first[2] !== 0x56 && !(name === 'effect' || name === 'extra_effect' || name === 'forge_material');
          if (simple) v1 = first[0]; else { let depth = 0; v1 = v0; for (;;) { const s = step(v1); depth += s[1]; v1 = s[0]; if (depth === 1) { const after = step(v1); if (after[2] === 0x55 || after[2] === 0x2c && /^(extra_effect|forge_|development|relate_set|hash|level|expiry)/.test(texts[after[3]] || '')) break; } if (v1 - v0 > 600) throw new Error('long value in ' + r.key); } }
          let val = c.subarray(v0, v1);
          if (texts[first[3]] === r.from && first[2] === 0x2c && simple) val = push(r.key);
          if (r.set[name] !== undefined) val = value(r.set[name]); else if (name === 'description' && r.more) val = push(r.more + texts[first[3]]);
          if (name === 'effect' && r.effect) { const bits = []; let j = v0; while (j < v1) { const s = step(j), nm = s[2] === 0x2c && texts[s[3]]; bits.push(c.subarray(j, s[0])); j = s[0]; if (nm && r.effect[nm] !== undefined) { const w = step(j); bits.push(value(r.effect[nm])); j = w[0]; } } val = Buffer.concat(bits); }
          parts.push(c.subarray(i, v0), val); i = v1; }
        // the list this row belongs to gets one more entry
        let depth = 0, j = i; for (;;) { const t = step(j); depth += t[1]; if (depth < 0) { edits.push([j, t[0], n => Buffer.concat([Buffer.from([0x55]), num(n)]), t[3]]); break; } j = t[0]; }
        edits.push([i, i, Buffer.concat(parts)]); extra += 2;
      } catch (e) { if (!r.mod) throw e; edits.length = before; console.log('jutsu from the studio left out: ' + r.key + ', ' + e.message); } }
      const counts = {}; for (const e of edits) if (typeof e[2] === 'function') { counts[e[0]] = counts[e[0]] || { e, add: 0 }; counts[e[0]].add++; }
      const all = [...edits.filter(e => typeof e[2] !== 'function'), ...Object.values(counts).map(({ e, add }) => [e[0], e[1], e[2](e[3] + add)])].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      const pieces = []; let last = 0; for (const [s, e, b] of all) { pieces.push(c.subarray(last, s), b); last = e; } pieces.push(c.subarray(last)); const code2 = Buffer.concat(pieces);
      const abc = Buffer.concat([a.subarray(0, countAt), num(texts.length), a.subarray(countEnd, poolEnd), ...added, a.subarray(poolEnd, stackAt), num(stack + extra + 100), a.subarray(stackEnd, lenAt), num(code2.length), code2, a.subarray(from + size)]);
      const data = Buffer.concat([swf.subarray(start, q), abc]);
      out = Buffer.concat([swf.subarray(0, tagAt), writer.tag(82, data), swf.subarray(start + len)]); out.writeUInt32LE(out.length, 4);
      console.log('new items in the table: ' + edits.filter(e => typeof e[2] !== 'function').length); return true;
    }
    return false;
  });
  return out;
}

// adds the icons of the new jutsu to the icon file they belong to (one file holds ten); the pictures are in the folder icons
function icons(swf, name) {
  const first = Number(/skill_icon_(\d+)-/.exec(name)[1]), mine = rows().map(r => r.set.dbid).filter(n => n >= first && n < first + 10); let max = 0, at = 0;
  if (!mine.length) return swf;
  eachTag(swf, (code, i, l, tagAt) => { if (code === 1 && !at) at = tagAt; if ([2, 6, 7, 10, 11, 14, 20, 21, 22, 32, 33, 34, 35, 36, 37, 39, 46, 48, 60, 75, 83, 84, 87, 90, 91].includes(code)) max = Math.max(max, swf.readUInt16LE(i)); });
  const two = n => [n & 255, n >> 8], add = [], links = [];
  // some free numbers still have an old icon in the file: its name is pointed at the new picture
  swf = Buffer.from(swf); const old = {}; eachTag(swf, (code, i) => { if (code !== 76) return; let p = i + 2; for (let k = swf.readUInt16LE(i); k--;) { const z = swf.indexOf(0, p + 2); old[swf.toString('latin1', p + 2, z).toLowerCase()] = p; p = z + 1; } });
  for (const n of mine) {
    const pic = mods.jutsuIcon(n) || fs.readFileSync(path.join(__dirname, 'icons', n + '.bin')), w = pic.readUInt16LE(0), size = SIZE * 20, scale = Math.round(size / w * 65536), bits = [];
    const put = (v, k) => { for (let q = k - 1; q >= 0; q--) bits.push(Math.floor((v < 0 ? v + 2 ** 32 : v) / 2 ** q) & 1); }, flush = () => { while (bits.length % 8) bits.push(0); const o = []; for (let i = 0; i < bits.length; i += 8) o.push(parseInt(bits.slice(i, i + 8).join(''), 2)); bits.length = 0; return o; };
    const [picture, square, clip] = [++max, ++max, ++max];
    add.push(writer.tag(36, Buffer.concat([Buffer.from([...two(picture), 5]), pic])));
    put(16, 5); for (const v of [0, size, 0, size]) put(v, 16); const box = flush();
    put(1, 1); put(24, 5); put(scale, 24); put(scale, 24); put(0, 1); put(0, 5); const matrix = flush();
    put(0, 1); put(3, 5); put(1, 5); put(0, 1); put(0, 1); put(1, 1); // start at 0,0 with the picture as the filling
    for (const [x, y] of [[size, 0], [0, size], [-size, 0], [0, -size]]) { put(3, 2); put(14, 4); put(1, 1); put(x & 65535, 16); put(y & 65535, 16); } put(0, 6);
    add.push(writer.tag(32, Buffer.from([...two(square), ...box, 1, 0x41, ...two(picture), ...matrix, 0, 0x10, ...flush()])));
    add.push(writer.tag(39, Buffer.concat([Buffer.from([...two(clip), 1, 0]), writer.tag(26, Buffer.from([6, 1, 0, ...two(square), 0])), Buffer.from([0x40, 0, 0, 0])])));
    if (old['skill_' + n]) { swf.writeUInt16LE(clip, old['skill_' + n]); continue; }
    const a = writer(), abc = a.build({ name: 'skill_' + n, space: '', base: 'MovieClip', baseSpace: 'flash.display', methods: [] });
    add.push(writer.tag(82, Buffer.concat([Buffer.from([1, 0, 0, 0]), Buffer.from('new' + n + '\0'), abc]))); links.push(Buffer.from([...two(clip)]), Buffer.from('skill_' + n + '\0'));
  }
  if (links.length) add.push(writer.tag(76, Buffer.concat([Buffer.from(two(links.length / 2)), ...links])));
  const out = Buffer.concat([swf.subarray(0, at), ...add, swf.subarray(at)]); out.writeUInt32LE(out.length, 4); return out;
}
const SIZE = 42.7;
// The fight code has three blows that follow the attacks of a Susanoo (jutsu 813, 814 and 815), each with fixed effects.
// Here it asks offline.SusanooStrike (bridge.js) which jutsu strikes and what the blow does.
const OWN = ['SusanooStrike', 'rowC', 'rowA', 'rowB', 'hitC', 'hitA', 'bite', 'luck'];
function strike(swf) {
  let out = null;
  eachTag(swf, (code, start, len, tagAt) => {
    if (code !== 82) return false;
    let q = start + 4; while (swf[q++]); const a = swf.subarray(q, start + len); let p = 4;
    const u = () => { let r = 0, s = 0, c; do { c = a[p++]; r |= (c & 127) << s; s += 7; } while (c & 128 && s < 35); return r >>> 0; };
    let n = u(); for (let k = 1; k < n; k++) u(); n = u(); for (let k = 1; k < n; k++) u(); n = u(); if (n) p += 8 * (n - 1);
    const s0 = p, strings = u(), s1 = p, text = {}; for (let k = 1; k < strings; k++) { const L = u(); if (L < 14) text[a.toString('latin1', p, p + L)] = k; p += L; }
    if (!text.skill815) return false;
    const n0 = p, spaces = u(), n1 = p; for (let k = 1; k < spaces; k++) { p++; u(); } const n2 = p;
    n = u(); for (let k = 1; k < n; k++) { const c = u(); for (let j = 0; j < c; j++) u(); }
    const m0 = p, names = u(), m1 = p; for (let k = 1; k < names; k++) { const t = a[p++]; if ([7, 13, 9, 14].includes(t)) { u(); u(); } else if ([15, 16, 27, 28].includes(t)) u(); else if (t === 29) { u(); const c = u(); for (let j = 0; j < c; j++) u(); } } const m2 = p;
    const rest = Buffer.from(a.subarray(m2)), own = OWN.reduce((o, k, i) => ({ ...o, [k]: num(names + i) }), {}), B = (...x) => Buffer.concat(x.map(v => Buffer.isBuffer(v) ? v : Buffer.from(v)));
    const need = (ok, what) => { if (!ok) throw new Error('the Susanoo blow was not found: ' + what); };
    const put = (from, to, code) => { need(code.length <= to - from, 'too long'); rest.fill(2, from, to); code.copy(rest, from); };
    // which jutsu strikes: Central.main.SKILL_DATA["skill813"] becomes SusanooStrike.rowC(attacker)
    for (const [skill, method] of [['skill813', 'rowC'], ['skill814', 'rowA'], ['skill815', 'rowB']]) {
      const read = B([0x2c], num(text[skill]), [0x66]), at = rest.indexOf(read), from = at - 9, to = at + read.length + 2;
      need(at > 0 && rest.indexOf(read, at + 1) < 0 && rest[from] === 0x60 && rest[from + 3] === 0x66 && rest[from + 6] === 0x66 && rest[to] === 0x80 && rest[from - 13] === 0x60 && rest[from - 6] === 0x55, skill);
      put(from, to, B([0x60], own.SusanooStrike, Buffer.from(rest.subarray(from - 13, from - 10)), [0x46], own[method], [1]));
    }
    // what the blow does: {type: burn, duration: 3, amount: 5} becomes SusanooStrike.hitC(this.attacker), then the same for hitA
    const type = B([0x2c], num(text.type), [0x60]), time = B([0x2c], num(text.duration), [0x24, 3, 0x2c], num(text.amount), [0x24, 5, 0x55, 3]), found = [];
    for (let at = -1; (at = rest.indexOf(time, at + 1)) >= 0;) { const from = at - 6 - type.length + 1; if (from > 0 && rest.subarray(from, from + type.length).equals(type)) found.push([from, at + time.length]); }
    // both are followed by "this.canpetburn = true", and that by "Boolean(this.attacker..."
    const blows = found.filter(([, to]) => { const r = rest.subarray(to, to + 40); return r[0] === 0x80 && r[2] === 0x63 && r[4] === 0xd0 && r[5] === 0x26 && r[6] === 0x68; }).map(([from, to]) => { let k = to; while (k < to + 60 && !(rest[k] === 0x5d && rest[k + 2] === 0xd0 && rest[k + 3] === 0x66)) k++; return k < to + 60 ? [from, to, rest.subarray(k + 2, k + 6)] : null; }).filter(Boolean);
    // the two stand close together; the same burn elsewhere in the game stays as it is
    const first = blows.findIndex((b, i) => blows[i + 1] && blows[i + 1][0] - b[0] < 300); need(first >= 0, 'effects ' + blows.map(b => b[0])); blows.splice(0, first); blows.length = 2; const who = Buffer.from(blows[0][2]);
    blows.forEach(([from, to], i) => put(from, to, B([0x60], own.SusanooStrike, who, [0x46], own[i ? 'hitA' : 'hitC'], [1])));
    // the third blow: Math.round(defender.maxHP * 0.05) becomes SusanooStrike.bite(this.attacker, this.defender), and the chance after it SusanooStrike.luck
    let bite = -1; for (let k = blows[1][1]; k < blows[1][1] + 400; k++) if (rest[k] === 0x60 && rest[k + 3] === 0xd0 && rest[k + 4] === 0x66 && rest[k + 7] === 0x66 && rest[k + 10] === 0x2f && rest[k + 12] === 0xa2 && rest[k + 13] === 0x46 && rest[k + 16] === 1 && rest[k + 17] === 0x61) { bite = k; break; }
    need(bite > 0 && rest[bite + 20] === 0x60 && rest[bite + 23] === 0x46 && rest[bite + 26] === 0, 'bite');
    put(bite, bite + 17, B([0x60], own.SusanooStrike, who, Buffer.from(rest.subarray(bite + 3, bite + 7)), [0x46], own.bite, [2]));
    put(bite + 20, bite + 27, B([0x60], own.SusanooStrike, [0x66], own.luck));
    const word = s => B(num(s.length), Buffer.from(s)), abc = B(a.subarray(0, s0), num(strings + 1 + OWN.length), a.subarray(s1, n0), word('offline'), ...OWN.map(word),
      num(spaces + 2), a.subarray(n1, n2), [0x16], num(strings), [0x16], num(emptyText(a, s1, strings)), a.subarray(n2, m0),
      num(names + OWN.length), a.subarray(m1, m2), ...OWN.map((_, i) => B([7], num(i ? spaces + 1 : spaces), num(strings + 1 + i))), rest);
    out = Buffer.concat([swf.subarray(0, tagAt), writer.tag(82, Buffer.concat([swf.subarray(start, q), abc])), swf.subarray(start + len)]); out.writeUInt32LE(out.length, 4); return true;
  });
  if (!out) throw new Error('the Susanoo blow was not found'); return out;
}
// the number of the empty text in the list of texts
function emptyText(a, p, count) {
  for (let k = 1; k < count; k++) { let L = 0, s = 0, c; do { c = a[p++]; L |= (c & 127) << s; s += 7; } while (c & 128); if (!L) return k; p += L; }
  throw new Error('no empty text');
}
module.exports = { file, table, icons, strike, FILES, ROWS };
