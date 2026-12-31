// The drawing engine: loads the converted pictures and animations (see convert/convert.js for the format) and draws them.
// Every drawing is kept as a bitmap at the size it is shown, so a frame is mostly copying pictures: this is what makes it quick.
import { paint } from './paint.js';
const UNIT = 1 / 20, ID = [1, 0, 0, 1, 0, 0], BLEND = { 3: 'multiply', 4: 'screen', 5: 'lighten', 6: 'darken', 7: 'difference', 8: 'lighter', 13: 'overlay', 14: 'hard-light' };
export const mul = (a, b) => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
export const options = { sound: true, music: true, volume: .5, glow: true };

// --- files ---
const files = new Map();
export function load(name) { if (!files.has(name)) { const p = read(name); files.set(name, p); p.catch(() => files.delete(name)); if (files.size > 90) files.delete(files.keys().next().value); } return files.get(name); }
async function read(name) {
  const a = await fetch('/assets/' + name + '.json'); if (!a.ok) throw new Error('The picture ' + name + ' is missing.');
  const f = await a.json(); f.name = name; f.key = name;
  await Promise.all(Object.values(f.chars).map(async c => { if (c.src) c.bitmap = await picture(c).catch(() => null); })); return f;
}
async function picture(c) { const get = async u => createImageBitmap(await (await fetch(u)).blob()), im = await get(c.src); if (!c.mask) return im; const o = new OffscreenCanvas(im.width, im.height), x = o.getContext('2d'); x.drawImage(im, 0, 0); x.globalCompositeOperation = 'destination-in'; x.drawImage(await get(c.mask), 0, 0); return o; }
export const symbol = (file, name) => { if (file.symbols[name] !== undefined) return file.symbols[name]; const low = name.toLowerCase(), k = Object.keys(file.symbols).find(n => n.toLowerCase() === low); return k === undefined ? undefined : file.symbols[k]; };

// --- sound ---
const running = new Set(); let tune = null;
export function sound(b64) { if (!options.sound || !b64) return; const a = new Audio('data:audio/mpeg;base64,' + b64); a.volume = options.volume; running.add(a); a.onended = () => running.delete(a); a.play().catch(() => running.delete(a)); }
export function music(name) { if (tune && tune.name === name && options.music) return; if (tune) tune.pause(); tune = null; if (!name || !options.music) return; tune = new Audio('/assets/scenes/' + name + '.mp3'); tune.name = name; tune.loop = true; tune.volume = options.volume * .5; tune.play().catch(() => {}); }
export const hush = () => { for (const a of running) a.pause(); running.clear(); };

// --- one running animation: what lies on which depth, and which frame it is on ---
export class Clip {
  constructor(file, id) { this.file = file; this.id = id; this.char = file.chars[id]; this.frames = this.char.f || [[[1, id, {}]]]; this.quiet = false; this.whole(); this.go(0); }
  whole() { this.from = 0; this.to = this.frames.length; this.loop = true; this.done = false; }
  // plays from a label up to the next one; with `ends` only labels of that form count as the next one
  play(label, loop = true, ends = null) { const l = this.char.l || {}, at = l[label]; if (at === undefined) return false; this.from = at; this.to = Math.min(this.frames.length, ...Object.keys(l).filter(k => l[k] > at && (!ends || ends.test(k))).map(k => l[k])); this.loop = loop; this.done = false; this.go(at); return true; }
  get length() { return this.to - this.from; }
  go(n) { this.frame = -1; this.list = new Map(); const q = this.quiet; this.quiet = true; while (this.frame < n) this.next(); this.quiet = q; }
  next() { this.frame++; for (const p of this.frames[this.frame] || []) this.put(p); }
  step() {
    for (const o of this.list.values()) if (o.clip) { o.clip.quiet = this.quiet; o.clip.step(); } for (const g of this.gear || []) g.step();
    if (this.frames.length < 2 || this.done) return;
    if (this.frame + 1 >= this.to) { if (!this.loop) { this.done = true; return; } if (this.from === 0) { const old = this.list; this.list = new Map(); this.frame = -1; this.old = old; this.next(); this.old = null; } else this.go(this.from); return; }
    this.next(); if (!this.quiet) for (const [at, mp3] of this.char.a || []) if (at === this.frame) sound(mp3);
  }
  put([depth, id, e, swap]) {
    if (depth === 0) { if (!this.quiet && this.file.chars[id]) sound(this.file.chars[id].mp3); return; }
    if (e === undefined) { this.list.delete(depth); return; } let o = this.list.get(depth);
    if (!id) { if (!o) return; } else { const before = this.old && this.old.get(depth); o = { m: ID, ...(swap && o ? o : {}), clip: null, id, char: this.file.chars[id] }; if (!o.char) return; if (o.char.f) o.clip = before && before.id === id && before.clip ? before.clip : new Clip(this.file, id); this.list.set(depth, o); this.sorted = null; }
    if (e.m) o.m = e.m; if (e.c) o.c = e.c; if (e.n) o.n = e.n; if (e.k) o.k = e.k; if (e.r !== undefined) o.r = e.r; if (e.b !== undefined) o.b = e.b; if (e.x) o.x = e.x; if (e.h !== undefined) o.h = e.h;
  }
}

// --- colours ---
const rgba = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length > 7 ? parseInt(h.slice(7, 9), 16) / 255 : 1);
const plain = c => !c || (c[0] === 1 && c[1] === 1 && c[2] === 1 && !c[4] && !c[5] && !c[6]);
const cxMul = (o, i) => !o ? i : !i ? o : [0, 1, 2, 3].map(k => o[k] * i[k]).concat([0, 1, 2, 3].map(k => o[k] * i[k + 4] + o[k + 4]));
const mix = (h, c) => { const v = rgba(h), q = k => Math.max(0, Math.min(255, Math.round(v[k] * c[k] + c[k + 4]))); return `rgba(${q(0)},${q(1)},${q(2)},${v[3]})`; };
export const looks = look => { if (!look || !look.mode) return null; const p = paint(look), seen = new Map(); return { key: JSON.stringify(look), f: h => { let v = seen.get(h); if (!v) { const c = rgba(h), n = p(c[0], c[1], c[2]); seen.set(h, v = '#' + n.map(x => x.toString(16).padStart(2, '0')).join('') + (h.length > 7 ? h.slice(7) : '')); } return v; } }; };
export const flat = hex => hex ? { key: hex, f: h => hex + (h.length > 7 ? h.slice(7) : '') } : null;

// --- drawings ---
const lines = new WeakMap(), pathOf = p => { let v = lines.get(p); if (!v) lines.set(p, v = new Path2D(p[1])); return v; };
function vector(x, file, char, colour, cx) {
  x.scale(UNIT, UNIT); const c = h => { const v = colour ? colour.f(h) : h; return cx ? mix(v, cx) : v; };
  for (const p of char.d) { const s = p[0], path = pathOf(p);
    if (typeof s === 'string') { x.fillStyle = c(s); x.fill(path, 'evenodd'); }
    else if (s.w !== undefined) { const t = x.getTransform(), k = Math.sqrt(Math.abs(t.a * t.d - t.b * t.c)) || 1; x.strokeStyle = c(s.c); x.lineWidth = Math.max(s.w * 20, 1 / k); x.lineCap = s.k || 'round'; x.lineJoin = s.j || 'round'; x.stroke(path); }
    else { x.save(); x.clip(path, 'evenodd'); x.scale(20, 20); const m = s.m; if (Math.abs(m[0] * m[3] - m[1] * m[2]) > 1e-12) { x.transform(...m);
      if (s.g) { const g = s.g === 'l' ? x.createLinearGradient(-16384, 0, 16384, 0) : x.createRadialGradient((s.f || 0) * 16384, 0, 0, 0, 0, 16384); for (const [o, h] of s.s) g.addColorStop(Math.min(1, o), c(h)); x.fillStyle = g; x.fillRect(-1e6, -1e6, 2e6, 2e6); }
      else { const im = file.chars[s.i] && file.chars[s.i].bitmap; if (im) { if (s.r) { x.fillStyle = x.createPattern(im, 'repeat'); x.fillRect(-1e5, -1e5, 2e5, 2e5); } else x.drawImage(im, 0, 0); } } } x.restore(); } }
}
const numbers = /-?\d+/g;
function between(char, r) { const at = Math.round(r * 48); char.steps = char.steps || {}; if (char.steps[at]) return char.steps[at]; const t = at / 48, a = char.from, z = char.to, n = (p, q) => p + (q - p) * t, num = (s, e) => { const v = e.match(numbers) || []; let i = 0, last = ''; return s.replace(/([a-zA-Z ]?)(-?\d+)/g, (m, c, d) => c + (c || last === '' ? '' : ' ') + (last = Math.round(n(+d, +(v[i++] ?? d))))); };
  const hx = (s, e) => { const p = rgba(s), q = rgba(e); return '#' + p.map((v, i) => Math.round(n(v, q[i]) * (i === 3 ? 255 : 1)).toString(16).padStart(2, '0')).join(''); };
  const st = (s, e) => typeof s === 'string' ? typeof e === 'string' ? hx(s, e) : s : s.w !== undefined ? { ...s, w: n(s.w, e.w ?? s.w), c: hx(s.c, e.c || s.c) } : { ...s, m: s.m.map((v, i) => n(v, (e.m || s.m)[i])), s: s.s && s.s.map(([o, c], i) => [n(o, e.s?.[i]?.[0] ?? o), hx(c, e.s?.[i]?.[1] ?? c)]) };
  return char.steps[at] = { d: a.d.map((p, i) => z.d[i] ? [st(p[0], z.d[i][0]), num(p[1], z.d[i][1])] : p), b: a.b.map((v, i) => n(v, z.b[i])) }; }

const shots = new Map(); let pixels = 0; const ROOM = 48e6;
function shape(x, file, char, tag, colour, cx, alpha) {
  const t = x.getTransform(), k = Math.max(Math.hypot(t.a, t.b), Math.hypot(t.c, t.d)); if (!k || !char.d.length) return; x.globalAlpha = alpha; const [l, r, u, d] = char.b, size = 2 ** (Math.ceil(Math.log2(k) * 2) / 2), w = Math.ceil((r - l) * size) + 4, h = Math.ceil((d - u) * size) + 4;
  if (cx || w > 1500 || h > 1500 || w < 1 || h < 1) { x.save(); vector(x, file, char, colour, cx); x.restore(); return; }
  const key = tag + '|' + size + (colour ? '|' + colour.key : ''); let s = shots.get(key);
  if (!s) { s = new OffscreenCanvas(w, h); const c = s.getContext('2d'); c.setTransform(size, 0, 0, size, 2 - l * size, 2 - u * size); vector(c, file, char, colour); shots.set(key, s); pixels += w * h; while (pixels > ROOM) { const [o, v] = shots.entries().next().value; shots.delete(o); pixels -= v.width * v.height; } } else if (pixels > ROOM * .7) { shots.delete(key); shots.set(key, s); }
  x.drawImage(s, l - 2 / size, u - 2 / size, w / size, h / size);
}

const outline = (clip, m, into) => { for (const o of clip.list.values()) { const q = mul(m, o.m); if (o.clip) outline(o.clip, q, into); else { const c = o.char.from ? between(o.char, o.r || 0) : o.char; if (c.d) for (const p of c.d) if (p[0].w === undefined) into.addPath(pathOf(p), new DOMMatrix(mul(q, [UNIT, 0, 0, UNIT, 0, 0]))); } } return into; };
const spare = []; const layer = c => { const o = spare.pop() || new OffscreenCanvas(1, 1), x = o.getContext('2d', { willReadFrequently: false }); if (o.width !== c.width || o.height !== c.height) { o.width = c.width; o.height = c.height; } else { x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.clearRect(0, 0, o.width, o.height); } return x; };

// dress: { slot(name) => undefined (not a place for gear) or { clip, colours } or null (leave empty), colours: { skin_color: ..., look } }
export function draw(x, clip, dress = {}, cx = null, alpha = 1, name = '') {
  const all = clip.sorted && clip.sorted.length === clip.list.size ? clip.sorted : (clip.sorted = [...clip.list.keys()].sort((a, b) => a - b)); let until = 0, open = false;
  for (const depth of all) {
    const o = clip.list.get(depth); if (!o) { clip.sorted = null; continue; } if (open && depth > until) { x.restore(); open = false; }
    if (o.k) { if (open) x.restore(); x.save(); x.clip(outline({ list: new Map([[1, o]]) }, ID, new Path2D())); until = o.k; open = true; continue; }
    if (o.h || o.n === 'hitAreaMc') continue; let c = cxMul(cx, o.c), a = alpha; if (o.c) { const f = c ? Math.max(0, Math.min(1, c[3] + c[7] / 255)) : 1; if (plain(c)) { a = f; c = null; } else a = f; if (a <= .004) continue; }
    const nm = o.n || name, fx = options.glow && o.x && o.x.length ? o.x.filter(f => !f.inner && f.t !== 'm') : null, mode = BLEND[o.b]; let to = x; if ((fx && fx.length) || mode) { to = layer(x.canvas); to.setTransform(x.getTransform()); }
    to.save(); to.transform(...o.m); const slot = o.n && dress.slot ? dress.slot(o.n, o) : undefined;
    if (slot === undefined) { if (o.clip) draw(to, o.clip, dress, c, a, nm); else drawChar(to, clip.file, o, dress, c, a, nm); } else if (slot) for (const g of [].concat(slot)) { if (g.inside) { draw(to, o.clip, { ...dress, bare: true }, c, a, nm); continue; } const h = o.clip && [...o.clip.list.values()].find(v => v.n === 'holderMc'); to.save(); if (h) to.transform(...h.m); draw(to, g.clip, { colours: dress.gear || dress.colours }, c, a, ''); to.restore(); }
    to.restore();
    if (to !== x) { const t = x.getTransform(), k = Math.hypot(t.a, t.b); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; if (mode) x.globalCompositeOperation = mode; if (fx && fx.length) x.filter = fx.slice(0, 2).map(f => f.t === 'b' ? `blur(${(f.x * k / 3).toFixed(1)}px)` : `drop-shadow(${((f.dx || 0) * k).toFixed(1)}px ${((f.dy || 0) * k).toFixed(1)}px ${(f.x * k / 3).toFixed(1)}px ${f.c})`).join(' '); x.drawImage(to.canvas, 0, 0); x.restore(); spare.push(to.canvas); }
  }
  if (open) x.restore();
}
function drawChar(x, file, o, dress, cx, alpha, name) { if (dress.bare && !o.n) return; const c = o.char.from ? between(o.char, o.r || 0) : o.char; if (!c.d) return; const colours = dress.colours || {}, colour = colours[name] || colours.look || null; shape(x, file, c, file.key + '#' + o.id + (o.char.from ? '@' + Math.round((o.r || 0) * 48) : ''), colour, cx, alpha); }

// the space an animation needs, looking at its first frame
export function bounds(clip) { const r = [1e9, 1e9, -1e9, -1e9], look = (c, m) => { for (const o of c.list.values()) { if (o.n === 'hitAreaMc') continue; const q = mul(m, o.m); if (o.clip) look(o.clip, q); else { const b = (o.char.from || o.char).b; if (b) for (const [x, y] of [[b[0], b[2]], [b[1], b[2]], [b[0], b[3]], [b[1], b[3]]]) { const u = q[0] * x + q[2] * y + q[4], v = q[1] * x + q[3] * y + q[5]; r[0] = Math.min(r[0], u); r[1] = Math.min(r[1], v); r[2] = Math.max(r[2], u); r[3] = Math.max(r[3], v); } } } }; look(clip, ID); return r[0] > r[2] ? [0, 0, 1, 1] : r; }

// --- a ninja: the body moves of the game, dressed with clothes, weapon, hair and face ---
const BODY = ['right_upper_arm', 'right_lower_arm', 'right_hand', 'right_shoe', 'right_upper_leg', 'right_lower_leg', 'left_upper_leg', 'left_shoe', 'left_lower_leg', 'lower_body', 'skirt', 'upper_body', 'left_upper_arm', 'left_lower_arm', 'left_hand'];
export const setFile = (row, gender) => /_[01]$/.test(row.asset) ? row.asset : row.asset + '_' + (row.gender === 2 ? gender || 0 : row.gender);
export async function ninja(p, content) {
  const row = (k, id) => id && content[k] && content[k][id], g = {}, take = async (file, pairs) => { try { const f = await load(file); for (const [slot, sym] of pairs) { const id = symbol(f, sym); if (id !== undefined) g[slot] = { clip: new Clip(f, id) }; } return f; } catch (e) { console.warn(e.message); } };
  const clothes = row('clothes', p.equip.clothes) || Object.values(content.clothes).find(c => c.gender === 2 || c.gender === p.gender), weapon = row('weapons', p.equip.weapon), back = row('backs', p.equip.back), hair = await hairFile(p.hair, content);
  await Promise.all([clothes && take('items/' + setFile(clothes, p.gender), BODY.map(b => [b, b])), weapon && take('items/' + weapon.asset, [['weapon', 'weapon']]), back && take('items/' + back.asset, [['back', 'back_item'], ['back', 'back']]), take('items/face_' + (p.gender ? '01_1' : '01_0'), [['face', 'face']])]);
  if (hair) for (const s of ['hair', 'back_hair']) { const id = symbol(hair, s); if (id !== undefined) g[s] = { clip: new Clip(hair, id) }; }
  const h1 = flat(p.hairColor || '#2a2626'), h2 = flat(p.hairColor2 || '#4a4340'), colours = { skin_color: flat(p.skin || '#ffd0a6'), hair_color_1: h1, hair_color_2: h2, hair_color_3: h1, hair_color_4: h2 };
  const slot = n => n === 'head' ? { inside: true } : n === 'handweapon' ? null : BODY.includes(n) || ['weapon', 'back', 'hair', 'back_hair', 'face'].includes(n) ? g[n] || null : undefined;
  return { slot, colours, step() { for (const k in g) g[k].clip.step(); } };
}
export async function hairFile(name, content) {
  const own = content.ownHair && content.ownHair[name]; if (!own) return load('items/hair_' + name).catch(() => null);
  const f = await load('items/hair_' + own.base); if (own.file) return own.file; const chars = { ...f.chars }, hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('') + (c[3] < 1 ? Math.round(c[3] * 255).toString(16).padStart(2, '0') : '');
  for (const [id, paths] of Object.entries(own.shapes)) { const b = [1e9, -1e9, 1e9, -1e9]; chars[id] = { b, d: paths.map(p => { let s = ''; for (const q of p.subs) q.forEach((e, i) => { const t = e.map(v => Math.round(v * 20)); for (let k = 0; k < e.length; k += 2) { b[0] = Math.min(b[0], e[k] - 1); b[1] = Math.max(b[1], e[k] + 1); b[2] = Math.min(b[2], e[k + 1] - 1); b[3] = Math.max(b[3], e[k + 1] + 1); } s += (i ? e.length === 2 ? 'L' : 'Q' : 'M') + t.join(' '); }); const l = p.line, q = p.fill; return [l ? { w: l.w, c: hex(l.c), k: l.cap, j: l.join } : q.t === 'solid' ? hex(q.c) : q.stops ? { g: q.t[0], m: q.m, s: q.stops.map(([o, c]) => [o, hex(c)]), f: q.focal } : { i: q.id, m: q.m, r: q.repeat ? 1 : 0 }, s + (l ? '' : 'z')]; }) }; }
  return own.file = { ...f, chars, key: 'own/' + name };
}
