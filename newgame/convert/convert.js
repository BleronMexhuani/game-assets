'use strict';
// Turns the Flash files of the game into files that need no Flash: one packed JSON file per picture or animation.
//   node convert.js                 everything (skips what is up to date)
//   node convert.js skills          one folder;   node convert.js skills 0 4   one quarter of it (to run four at a time)
//   node convert.js data            the tables: jutsu, enemies, weapons, clothes, ...
// What is in a file:
//   { fps, symbols: { name: id }, chars: { id: char } }
//   shape   { d: [[style, 'M0 0l10 5q1 2 3 4z'], ...], b: [left, right, top, bottom] }      SVG paths, 20 units are one pixel
//   style   '#rrggbb' or '#rrggbbaa' | { g: 'l' or 'r', m: matrix, s: [[offset, colour], ...], f: focus } | { i: imageId, m, r: repeat } | { w: width, c: colour, k: cap, j: join }
//   morph   { from: shape, to: shape }    sprite { f: [[op, ...], ...], l: { label: frame }, a: [[frame, mp3 as base64], ...], s: { frame: [[what, on, ...values], ...] } }    image { src: data address, mask: data address }
//           s are the little scripts of the frames (see scripts.js): stop, gotoAndPlay, playFlyingObject, playSpecialEffect ...
//   text    { text, size, c: colour, al: 1 right 2 middle, b: [left, right, top, bottom], bold, font }                  a field whose words can change
//   op      [depth, id, { m: matrix, c: colour change, n: name, k: covers up to depth, r: morph position, b: blend, x: filters, h: hidden }] | [depth] removes | [0, soundId] plays
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const { parse, morphAt } = require('../../studio/web/swf.js'), { unpack } = require('../../studio/mods.js'), readTable = require('../../studio/table.js');
const FROM = path.join(__dirname, '../../KodaAsset/web/cdn/swf/latest/swf'), TO = path.join(__dirname, '..', 'assets'), VERSION = 2;
const scripts = require('./scripts.js'), texts = require('./text.js');
const FOLDERS = ['scenes', 'actions', 'skills', 'enemies', 'pets', 'items', 'npc', 'maps', 'icons', 'mission'];

const r = (v, n) => +v.toFixed(n), mat = m => [r(m[0], 4), r(m[1], 4), r(m[2], 4), r(m[3], 4), r(m[4], 2), r(m[5], 2)], hex = c => '#' + [c[0], c[1], c[2]].concat(c[3] < 1 ? [c[3] * 255] : []).map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const fine = m => m.map(v => +v.toPrecision(6));
function pathText(p) {
  let s = '';
  for (const q of p.subs) {
    let x = Math.round(q[0][0] * 20), y = Math.round(q[0][1] * 20); s += 'M' + x + ' ' + y;
    for (const e of q.slice(1)) { const t = e.map(v => Math.round(v * 20)), o = []; for (let i = 0; i < t.length; i += 2) o.push(t[i] - x, t[i + 1] - y); s += (e.length === 2 ? 'l' : 'q') + o.join(' ').replace(/ -/g, '-'); x = t[t.length - 2]; y = t[t.length - 1]; }
    if (p.fill) s += 'z';
  }
  return s;
}
const style = p => { if (p.line) { const l = p.line, o = { w: r(l.w, 2), c: hex(l.c) }; if (l.cap !== 'round') o.k = l.cap; if (l.join !== 'round') o.j = l.join; return o; } const f = p.fill; if (f.t === 'solid') return hex(f.c);
  if (f.stops) { const o = { g: f.t[0], m: fine(f.m), s: f.stops.map(([a, c]) => [r(a, 3), hex(c)]) }; if (f.focal) o.f = r(f.focal, 3); return o; } return { i: f.id, m: fine(f.m), r: f.repeat ? 1 : 0 }; };
const shape = (paths, b) => ({ d: paths.filter(p => p.subs.some(s => s.length > 1)).map(p => [style(p), pathText(p)]), b: b.map(v => r(v, 1)) });

// pictures become PNG, or stay JPG with their transparency as a PNG next to them
const crcs = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
const crc = b => { let c = 0xffffffff; for (const v of b) c = crcs[(c ^ v) & 255] ^ c >>> 8; return (c ^ 0xffffffff) >>> 0; };
function png(w, h, px, n) { const row = Buffer.alloc((w * n + 1) * h); for (let y = 0; y < h; y++) px.copy(row, y * (w * n + 1) + 1, y * w * n, (y + 1) * w * n); const part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(b)); return Buffer.concat([l, b, c]); }, head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = n === 4 ? 6 : 0;
  return 'data:image/png;base64,' + Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', zlib.deflateSync(row, { level: 9 })), part('IEND', Buffer.alloc(0))]).toString('base64'); }
function jpgSize(b) { let i = 2; while (i < b.length) { if (b[i] !== 255) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; if (m === 0xd8 || m === 0xd9 || m === 255) { i += m === 255 ? 1 : 2; continue; } i += 2 + b.readUInt16BE(i + 2); } return [1, 1]; }
function image(c) {
  if (c.kind === 'raw') {
    const d = zlib.inflateSync(c.data), n = c.w * c.h, o = Buffer.alloc(n * 4), un = (v, a) => a ? Math.min(255, Math.round(v * 255 / a)) : 0;
    if (c.format === 5) for (let i = 0; i < n; i++) { const a = c.alphaOn ? d[i * 4] : 255; for (let k = 0; k < 3; k++) o[i * 4 + k] = un(d[i * 4 + 1 + k], a); o[i * 4 + 3] = a; }
    else if (c.format === 3) { const e = c.alphaOn ? 4 : 3, row = c.w + 3 & ~3, base = c.colors * e; for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) { const p = d[base + y * row + x] * e, i = (y * c.w + x) * 4, a = c.alphaOn ? d[p + 3] : 255; for (let k = 0; k < 3; k++) o[i + k] = un(d[p + k], a); o[i + 3] = a; } }
    return { src: png(c.w, c.h, o, 4) };
  }
  let j = Buffer.from(c.data); if (j[0] === 0x89) return { src: 'data:image/png;base64,' + j.toString('base64') }; if (j[0] === 255 && j[1] === 0xd9) j = j.subarray(4); if (c.tables && c.tables.length > 4) j = Buffer.concat([c.tables.subarray(0, c.tables.length - 2), j.subarray(2)]);
  const o = { src: 'data:image/jpeg;base64,' + j.toString('base64') }; if (c.alpha && c.alpha.length) { const a = zlib.inflateSync(c.alpha), [w, h] = jpgSize(j); if (a.length >= w * h) { const px = Buffer.alloc(w * h * 4, 255); for (let i = 0; i < w * h; i++) px[i * 4 + 3] = a[i]; o.mask = png(w, h, px, 4); } } return o;
}
const colour = c => c.slice(0, 4).map(v => r(v, 3)).concat(c.slice(4)), filter = f => f.t === 'matrix' ? null : { t: f.t[0], c: f.c && hex(f.c), x: r(f.x, 1), y: r(f.y, 1), dx: f.dx ? r(f.dx, 1) : undefined, dy: f.dy ? r(f.dy, 1) : undefined, s: f.s, inner: f.inner ? 1 : undefined };
const DROP = new Set(['onAttackHit', 'onActionFinish', 'if']);   // the rules on the server take care of these
function sprite(c, chars, todo) {
  const have = new Map(), o = { f: c.frames.map(f => f.map(p => {
    if (p.op === 'sound') return p.stop ? null : [0, p.id]; if (p.op === 'remove') return [p.depth]; const e = {};
    if (p.m) e.m = mat(p.m); if (p.cx) e.c = colour(p.cx); if (p.name) e.n = p.name; if (p.clip) e.k = p.clip; if (p.ratio !== undefined && p.id && chars[p.id] && chars[p.id].t === 'morph') e.r = r(p.ratio, 3); else if (p.ratio && !p.id) e.r = r(p.ratio, 3); if (p.blend > 1) e.b = p.blend; else if (p.blend !== undefined && have.get(p.depth) > 1) e.b = 0; if (p.blend !== undefined) have.set(p.depth, p.blend); if (p.filters) e.x = p.filters.map(filter).filter(Boolean); if (p.visible === false) e.h = 1; else if (p.visible) e.h = 0;
    return [p.depth, p.op === 'move' ? 0 : p.id || 0, e].concat(p.op === 'replace' ? [1] : []); }).filter(Boolean)) };
  if (Object.keys(c.labels).length) o.l = c.labels; if (c.tune) o.a = c.tune.map(t => [t.at, Buffer.concat(t.parts).toString('base64')]); if (todo) { const s = {}; for (const n in todo) { const l = todo[n].filter(q => !DROP.has(q[0])); if (l.length) s[n - 1] = l; } if (Object.keys(s).length) o.s = s; } return o;
}
function convert(swf, only, whole) {
  const m = parse(swf), words = texts(swf), acts = scripts(swf), todo = {}; for (const id in words) m.chars[id] = { t: 'text', out: words[id] };
  for (const k in m.symbols) { const a = acts[k.split(/[.:]/).pop()]; if (a) todo[m.symbols[k]] = a; }
  if (only) for (const k in m.symbols) if (!only.includes(k)) delete m.symbols[k];
  const chars = {}, start = new Set(Object.values(m.symbols).filter(id => id && m.chars[id])), seen = new Set();
  const add = id => { if (seen.has(id) || !m.chars[id]) return; seen.add(id); const c = m.chars[id];
    if (c.t === 'text') chars[id] = c.out; else if (c.t === 'shape') { chars[id] = shape(c.paths, c.bounds); for (const p of c.paths) if (p.fill && p.fill.t === 'bitmap') add(p.fill.id); } else if (c.t === 'morph') { const p = [0, 1].map(t => morphAt(c, t)); chars[id] = p[0].length === p[1].length ? { from: shape(p[0], c.bounds), to: shape(p[1], c.end) } : shape(p[0], c.bounds); }
    else if (c.t === 'image') { try { chars[id] = image(c); } catch (e) { chars[id] = { src: '' }; } } else if (c.t === 'sound') { if (c.mp3) chars[id] = { mp3: Buffer.from(c.data).toString('base64') }; } else { for (const f of c.frames) for (const p of f) if (p.id) add(p.id); chars[id] = sprite(c, m.chars, todo[id]); } };
  start.forEach(add); m.chars[0] = m.main; const symbols = { ...m.symbols }; for (const k in symbols) if (!chars[symbols[k]]) delete symbols[k];
  if (!Object.keys(symbols).length || whole) { m.main.frames.flat().forEach(p => p.id && add(p.id)); chars[0] = sprite(m.main, m.chars, todo[0]); symbols.main = 0; }
  return { v: VERSION, fps: r(m.fps, 2), symbols, chars };
}
// the battle places and the music are taken out of the big library, one file each
const SCENES = { arena: 'arena_bg', battle: 'BattleBG', clan: 'MC_Clan_Battle_BG', practice: 'practice_bg', engage: 'engage_bg' }, MUSIC = { village: 'MainMusic', battle: 'BattleBGM' };
function scenes() {
  { const main = unpack(fs.readFileSync(path.join(FROM, '..', 'koda.swf'))), out = path.join(TO, 'scenes'), L = 'ninjasaga.linkage.'; fs.mkdirSync(out, { recursive: true }); // the battle screen itself: buttons, bars, numbers, the talking box
    for (const [n, list] of Object.entries({ screen: [L + 'BattleDoc'], talk: [L + 'DialogueDoc'] })) fs.writeFileSync(path.join(out, n + '.json.gz'), zlib.gzipSync(JSON.stringify(convert(main, list)), { level: 9 })); }
  fs.writeFileSync(path.join(TO, 'scenes', 'run.json.gz'), zlib.gzipSync(JSON.stringify(convert(unpack(fs.readFileSync(path.join(FROM, 'library', 'engage.swf'))), undefined, true)), { level: 9 })); // the way through the forest
  const swf = unpack(fs.readFileSync(path.join(FROM, 'library', 'library.swf'))), out = path.join(TO, 'scenes'); fs.mkdirSync(out, { recursive: true });
  for (const [n, s] of Object.entries(SCENES)) fs.writeFileSync(path.join(out, n + '.json.gz'), zlib.gzipSync(JSON.stringify(convert(swf, [s])), { level: 9 }));
  const m = parse(swf); for (const [n, s] of Object.entries(MUSIC)) { const c = m.chars[m.symbols[s]]; if (c && c.mp3) fs.writeFileSync(path.join(out, n + '.mp3'), c.data); else console.log('no music', n); }
  itemIcons(); console.log('scenes and music done'); return 0;
}
// the pictures of the items lie in a few collections: one file each here
function itemIcons() {
  const dir = path.join(FROM, 'library/item_icons'), out = path.join(TO, 'items'); fs.mkdirSync(out, { recursive: true }); let n = 0;
  for (const f of fs.readdirSync(dir).filter(x => x.endsWith('.swf')).map(x => path.join(dir, x)).concat(path.join(FROM, 'library/library.swf'))) {
    const swf = unpack(fs.readFileSync(f)), names = Object.keys(parse(swf).symbols).filter(k => /^(item_\d+|SmokeBomb|\w+Scroll|\w+(Percent|Pill)Lv\d)$/.test(k)); if (!names.length) continue; const all = convert(swf, names);
    for (const k of names) { const to = path.join(out, k + '.json.gz'), chars = {}, add = id => { const c = all.chars[id]; if (!c || chars[id]) return; chars[id] = c; for (const p of [...(c.d || []), ...((c.from || {}).d || [])]) if (p[0] && p[0].i !== undefined) add(p[0].i); for (const fr of c.f || []) for (const p of fr) if (p[1]) add(p[1]); }; add(all.symbols[k]); if (!all.chars[all.symbols[k]] || (f.endsWith('library.swf') && fs.existsSync(to))) continue; fs.writeFileSync(to, zlib.gzipSync(JSON.stringify({ v: VERSION, fps: all.fps, symbols: { icon: all.symbols[k] }, chars }), { level: 9 })); n++; } }
  console.log(n + ' item pictures');
}
function folder(name, part = 0, parts = 1) {
  if (name === 'scenes') return scenes();
  const list = fs.readdirSync(path.join(FROM, name)).filter(f => f.endsWith('.swf')).filter((_, i) => i % parts === part), out = path.join(TO, name); fs.mkdirSync(out, { recursive: true }); let done = 0, same = 0, size = 0; const bad = [];
  for (const f of list) { const a = path.join(FROM, name, f), b = path.join(out, f.replace(/\.swf$/, '.json.gz')); if (!process.env.FORCE && fs.existsSync(b) && fs.statSync(b).mtimeMs > fs.statSync(a).mtimeMs) { same++; continue; }
    try { const z = zlib.gzipSync(JSON.stringify(convert(unpack(fs.readFileSync(a)), undefined, name === 'maps')), { level: 9 }); fs.writeFileSync(b, z); size += z.length; done++; } catch (e) { bad.push(f + ': ' + e.message); } }
  console.log(name, 'part', part + 1, 'of', parts + ':', done, 'converted,', same, 'up to date,', (size / 1e6).toFixed(1), 'MB', bad.length ? 'FAILED ' + bad.length + ' ' + bad.slice(0, 5).join('; ') : ''); return bad.length;
}
// one file, as the game server asks for it:  node convert.js one skills/skill_813
function one(name) { const b = path.join(TO, name + '.json.gz'); fs.mkdirSync(path.dirname(b), { recursive: true }); fs.writeFileSync(b + '.' + process.pid, zlib.gzipSync(JSON.stringify(convert(unpack(fs.readFileSync(path.join(FROM, name + '.swf'))), undefined, name.startsWith('maps/'))), { level: 9 })); fs.renameSync(b + '.' + process.pid, b); return 0; }
module.exports = { convert, FROM, TO };
if (require.main === module) { const [name, a, b] = process.argv.slice(2); let bad = 0; if (name === 'data') require('./data.js'); else if (name === 'one') { if (!/^[a-z]+\/[\w\-]+$/.test(a)) process.exit(2); one(a); } else if (name) bad = folder(name, +a || 0, +b || 1); else { require('./data.js'); for (const f of FOLDERS) if (fs.existsSync(path.join(FROM, f))) bad += folder(f); } process.exit(bad ? 1 : 0); }
