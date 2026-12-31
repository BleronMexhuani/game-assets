'use strict';
const $ = i => document.getElementById(i), view = $('view'), ctx = view.getContext('2d'), hairForm = $('hair'), jutsuForm = $('jutsu'), { mul, ID, parse } = SWF;
let tab = 'hair', lists = {}, now = null, token = 0;            // now = what is open: { kind, file, movie, clip, ... }
const say = (t, how = '') => { $('say').textContent = t; $('say').className = how; };
const get = async u => { const a = await fetch(u); if (!a.ok) throw new Error('The studio could not read this file.'); return a; };
const post = async (u, d) => { const a = await fetch(u, { method: 'POST', headers: { 'x-game': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(d) }).catch(() => { throw new Error('The game window is closed. Start the game again.'); }), r = await a.json(); if (!a.ok) throw new Error(r.error); return r; };
const load = async name => Player.images(parse(new Uint8Array(await (await get('/studio/swf/' + name + '.swf')).arrayBuffer())));
const inverse = m => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const on = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const rgbOf = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

// --- the list on the left ---
async function refresh() { lists[tab] = await (await get('/studio/api/' + tab)).json(); showList(); }
function showList() {
  const d = lists[tab]; if (!d) return; const q = $('find').value.trim().toLowerCase(), box = $('list'); box.replaceChildren();
  const part = (title, rows, add) => { rows = rows.filter(r => !q || (r.name + ' ' + (r.file || '') + ' ' + r.id + ' ' + (r.type || '')).toLowerCase().includes(q)); if (!rows.length) return; const h = document.createElement('h3'); h.textContent = title; box.append(h);
    for (const r of rows) { const b = document.createElement('button'), s = document.createElement('small'); b.append(add(r) + ' ', s); s.textContent = r.type || ''; b.title = b.textContent; b.dataset.key = r.file || 'skill_' + r.id; b.setAttribute('aria-current', !!now && now.key === b.dataset.key); b.onclick = () => open(r); box.append(b); } };
  if (tab === 'hair') { const t = r => r.file.replace(/_(\d)$/, (m, g) => g === '0' ? ' boy' : ' girl') + (r.name && !/^\d+$/.test(r.name) ? ', ' + r.name : ''); part('Made by you', d.mine, r => r.name); part('In the game', d.game, t); }
  else { part('Made by you', d.mine, r => r.name); part('In the game', d.game, r => r.name); }
}
async function open(r) {
  const mine = ++token; say('Opening…');
  try { const next = tab === 'hair' ? await openHair(r) : await openJutsu(r); if (mine !== token) return; now = next; say(''); fit(); draw(); setForm(r); showList(); } catch (e) { if (mine === token) say(e.message, 'bad'); }
}

// --- hairstyles: in most files the icon shows the hair on a head, so that is the picture to work on.
// In the others the icon is a drawing of its own; there the parts of the hair are laid on top of each other ---
function hairView(movie) {
  const parts = [movie.symbols.back_hair, movie.symbols.hair].filter(Boolean), icon = movie.chars[movie.symbols.icon], inside = (c, id) => !!c && !!c.frames && c.frames.some(f => f.some(o => o.id === id || (o.id && inside(movie.chars[o.id], id))));
  if (icon && parts.every(id => inside(icon, id))) return { char: icon, alone: false };
  const main = movie.main.frames.flat(); return { alone: true, char: { t: 'sprite', labels: {}, frames: [parts.map((id, i) => ({ op: 'place', depth: i + 1, id, m: (main.find(o => o.id === id && o.m) || {}).m || ID }))] } };
}
async function openHair(r) {
  const movie = await load('items/hair_' + r.file), { char, alone } = hairView(movie), clip = new Player.Clip(movie, char), hair = new Set([movie.symbols.hair, movie.symbols.back_hair]), spots = [], seen = new Set();
  const walk = (c, m, inside, name) => { for (const [, o] of [...c.list.entries()].sort((a, b) => a[0] - b[0])) { const q = mul(m, o.m), mineToo = inside || hair.has(o.id), n = o.name || name; if (o.clip2) walk(o.clip2, q, mineToo, n); else if (mineToo && o.char && o.char.t === 'shape' && !seen.has(o.id)) { seen.add(o.id); spots.push({ id: o.id, m: q, back: inverse(q), char: o.char, name: n }); } } };
  walk(clip, ID, false, ''); if (!spots.length) throw new Error('This file holds no hair that can be changed.');
  return { kind: 'hair', alone, key: r.file, own: r.base ? r : null, base: r.base || r.file, movie, clip, spots, first: spots.map(s => structuredClone(clean(s.char.paths))), changed: new Set(r.base ? spots.map(s => s.id) : []), undo: [], box: Player.boundsOf(movie, char) };
}
const clean = paths => paths.map(({ fill, line, subs }) => fill ? { fill, subs } : { line, subs });
const keep = () => { now.undo.push({ paths: now.spots.map(s => structuredClone(clean(s.char.paths))), changed: new Set(now.changed) }); if (now.undo.length > 40) now.undo.shift(); };
const put = list => now.spots.forEach((s, i) => { s.char.paths = structuredClone(list[i]); });
// moves every point of the hair: how(x, y) => [x, y], in the space of the picture
function bend(how) {
  for (const s of now.spots) { let hit = false; for (const p of s.char.paths) { let moved = false; for (const q of p.subs) for (const e of q) for (let i = 0; i < e.length; i += 2) { const [x, y] = on(s.m, e[i], e[i + 1]), z = how(x, y); if (z) { const b = on(s.back, z[0], z[1]); e[i] = b[0]; e[i + 1] = b[1]; moved = true; } } if (moved) { p.path = null; hit = true; } } if (hit) now.changed.add(s.id); }
}
const middle = () => { const r = [1e9, 1e9, -1e9, -1e9]; for (const s of now.spots) for (const p of s.char.paths) for (const q of p.subs) for (const e of q) { const [x, y] = on(s.m, e[e.length - 2], e[e.length - 1]); r[0] = Math.min(r[0], x); r[1] = Math.min(r[1], y); r[2] = Math.max(r[2], x); r[3] = Math.max(r[3], y); } return [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2]; };
const whole = f => { if (!now || now.kind !== 'hair') return; keep(); f(middle()); draw(); };
$('flip').onclick = () => whole(([x]) => bend((a, b) => [2 * x - a, b])); $('grow').onclick = () => whole(([x, y]) => bend((a, b) => [x + (a - x) * 1.05, y + (b - y) * 1.05])); $('shrink').onclick = () => whole(([x, y]) => bend((a, b) => [x + (a - x) / 1.05, y + (b - y) / 1.05]));
$('undo').onclick = () => { const u = now && now.undo && now.undo.pop(); if (u) { put(u.paths); now.changed = u.changed; draw(); } };
$('reset').onclick = () => { if (now && now.kind === 'hair') { keep(); put(now.first); now.changed = new Set(now.own ? now.spots.map(s => s.id) : []); draw(); } };
addEventListener('keydown', e => { if (e.ctrlKey && e.key === 'z' && tab === 'hair' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); $('undo').click(); } });

// --- jutsu ---
async function openJutsu(r) {
  const base = r.from ? lists.jutsu.game.find(g => g.id === r.from) : r, movie = await load('skills/' + base.file), id = Object.entries(movie.symbols).find(([n]) => n.toLowerCase() === base.file.toLowerCase()), char = id ? movie.chars[id[1]] : movie.main;
  if (!char || !char.frames.length) throw new Error('This jutsu has no pictures of its own.');
  return { kind: 'jutsu', key: r.file || 'skill_' + r.id, own: r.from ? r : null, base, movie, clip: new Player.Clip(movie, char), char, icon: movie.symbols.icon && movie.chars[movie.symbols.icon], box: Player.boundsOf(movie, char, 90), play: true };
}
const look = () => { const f = jutsuForm.elements; return f.mode.value ? { mode: f.mode.value, hue: +f.hue.value, sat: +f.sat.value, light: +f.light.value } : null; };
const tinted = l => { const p = Paint.paint(l), known = new Map(); return (n, c) => { let v = known.get(c); if (!v) known.set(c, v = [...p(c[0], c[1], c[2]), c[3]]); return v; }; };
let tint = tinted(null);
function iconPixels() { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); if (now.icon) { const b = Player.boundsOf(now.movie, now.icon), k = 64 / Math.max(b[2] - b[0], b[3] - b[1]); x.setTransform(k, 0, 0, k, -b[0] * k, -b[1] * k); Player.drawClip(x, new Player.Clip(now.movie, now.icon), Player.NOCX, { tint }); } let s = ''; for (const v of x.getImageData(0, 0, 64, 64).data) s += String.fromCharCode(v); return btoa(s); }

function setForm(r) {
  if (now.kind === 'hair') { hairForm.elements.name.value = now.own ? now.own.name : ''; $('hairTitle').textContent = now.own ? 'Change ' + now.own.name : 'New hairstyle from ' + now.base.replace('_', '-'); $('hairAway').hidden = !now.own; $('hint').textContent = 'Drag on the hair to pull it into a new shape.' + (now.alone ? ' The small picture in the shop stays the old one for this hairstyle.' : ''); return; }
  const f = jutsuForm.elements, b = now.base, o = now.own || b; f.name.value = now.own ? o.name : 'New ' + b.name; for (const k of ['description', 'damage', 'cp', 'cooldown', 'crystal']) f[k].value = o[k];
  $('effect').hidden = !b.effect; if (b.effect) { $('effectName').textContent = b.effect.type.replace(/_/g, ' ') + '. The kind of effect comes from the jutsu you started from.'; f.amount.value = (o.effect || b.effect).amount; f.duration.value = (o.effect || b.effect).duration; }
  const l = now.own && now.own.look; f.mode.value = l ? l.mode : ''; f.hue.value = l ? l.hue : 150; f.sat.value = l ? l.sat : 1; f.light.value = l ? l.light : 1; tint = tinted(l);
  $('jutsuTitle').textContent = now.own ? 'Change ' + o.name : 'New jutsu from ' + b.name; $('jutsuAway').hidden = !now.own; $('time').max = now.char.frames.length - 1; $('time').value = 0; $('play').textContent = 'Pause';
}

// --- the picture in the middle ---
let sight = ID;                                                  // from the space of the picture to the screen
function fit() { const d = devicePixelRatio || 1; view.width = Math.max(1, view.clientWidth * d); view.height = Math.max(1, view.clientHeight * d); if (!now) return; const b = now.box, k = Math.min(view.width / (b[2] - b[0]), view.height / (b[3] - b[1])) * .86; sight = [k, 0, 0, k, view.width / 2 - k * (b[0] + b[2]) / 2, view.height / 2 - k * (b[1] + b[3]) / 2]; }
const hairColour = n => /hair_color_[13]/.test(n) ? hairForm.elements.c1.value : /hair_color_[24]/.test(n) ? hairForm.elements.c2.value : null;
function draw() { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, view.width, view.height); if (!now) return; ctx.setTransform(...sight); Player.drawClip(ctx, now.clip, Player.NOCX, now.kind === 'hair' ? { whole: true, tint: (n, c) => { const h = hairColour(n || ''); return h ? [...rgbOf(h), c[3]] : c; } } : { tint }); }
let last = 0; requestAnimationFrame(function tick(t) { requestAnimationFrame(tick); if (now && now.kind === 'jutsu' && now.play && t - last >= 1000 / now.movie.fps - 4) { last = t; now.clip.step(); $('time').value = now.clip.frame; draw(); } });
$('play').onclick = () => { if (!now) return; now.play = !now.play; $('play').textContent = now.play ? 'Pause' : 'Play'; $('play').setAttribute('aria-pressed', now.play); };
$('time').oninput = () => { if (!now) return; if (now.play) $('play').click(); const to = +$('time').value; if (to < now.clip.frame) now.clip.reset(); while (now.clip.frame < to) now.clip.step(); draw(); };
new ResizeObserver(() => { fit(); draw(); }).observe(view);

let grab = null; const place = e => { const r = view.getBoundingClientRect(), d = devicePixelRatio || 1; return on(inverse(sight), (e.clientX - r.left) * d, (e.clientY - r.top) * d); };
const ring = e => { const r = view.getBoundingClientRect(), show = tab === 'hair' && now && e; $('ring').hidden = !show; if (show) { const s = 2 * hairForm.elements.size.value * sight[0] / (devicePixelRatio || 1); Object.assign($('ring').style, { left: e.clientX - r.left + 'px', top: e.clientY - r.top + 'px', width: s + 'px', height: s + 'px' }); } };
view.onpointerdown = e => { if (!now || now.kind !== 'hair') return; const at = place(e);
  if (e.shiftKey) { const x = new OffscreenCanvas(1, 1).getContext('2d'); for (const s of [...now.spots].reverse()) { if (/hair_color/.test(s.name)) continue; const q = on(s.back, ...at), p = [...s.char.paths].reverse().find(p => p.fill && x.isPointInPath(Player.toPath(p.subs, true), q[0], q[1], 'evenodd')); if (p) { keep(); p.fill = { t: 'solid', c: [...rgbOf(hairForm.elements.paint.value), 1] }; now.changed.add(s.id); draw(); return; } } return say('There is no fixed part here. The hair itself gets its colour in the game.'); }
  keep(); grab = at; view.setPointerCapture(e.pointerId); };
view.onpointermove = e => { ring(e); if (!grab) return; const to = place(e), dx = to[0] - grab[0], dy = to[1] - grab[1], [gx, gy] = grab, r = +hairForm.elements.size.value; if (!dx && !dy) return; bend((x, y) => { const d = ((x - gx) ** 2 + (y - gy) ** 2) / (r * r); if (d >= 1) return null; const w = (1 - d) ** 2; return [x + dx * w, y + dy * w]; }); grab = to; draw(); };
view.onpointerup = view.onpointercancel = () => { grab = null; }; view.onpointerleave = () => ring(null);

// --- SVG: every drawing is a group with its number, so it can be put back in the right place ---
const hex = c => '#' + c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join(''), num = v => +v.toFixed(3);
const flat = p => p.fill ? p.fill.c || (p.fill.stops ? p.fill.stops[p.fill.stops.length >> 1][1] : [128, 128, 128, 1]) : p.line.c;   // a gradient is shown as one colour in the SVG
const pathText = (p, m) => p.subs.map(s => s.map((e, i) => { const o = []; for (let k = 0; k < e.length; k += 2) o.push(...on(m, e[k], e[k + 1]).map(num)); return (i ? e.length === 2 ? 'L' : 'Q' : 'M') + o.join(' '); }).join('') + (p.fill ? 'Z' : '')).join('');
function toSvg() {
  const b = now.box, w = b[2] - b[0], h = b[3] - b[1], pad = 20;
  const names = n => hairColour(n) ? 'colour of the hair ' + n.slice(-1) : 'fixed parts';
  return '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="' + num(w + 2 * pad) + '" height="' + num(h + 2 * pad) + '" viewBox="' + [b[0] - pad, b[1] - pad, w + 2 * pad, h + 2 * pad].map(num).join(' ') + '">\n' +
    now.spots.map(s => '<g id="part-' + s.id + '" inkscape:groupmode="layer" inkscape:label="' + s.id + ' ' + names(s.name) + '">\n' + s.char.paths.map((p, i) => { const c = flat(p), k = Math.sqrt(Math.abs(s.m[0] * s.m[3] - s.m[1] * s.m[2])); return '<path data-n="' + i + '" d="' + pathText(p, s.m) + '" ' + (p.fill ? 'fill="' + hex(c) + '" fill-rule="evenodd" fill-opacity="' + num(c[3]) + '"' : 'fill="none" stroke="' + hex(c) + '" stroke-opacity="' + num(c[3]) + '" stroke-width="' + num(p.line.w * k) + '" stroke-linecap="round" stroke-linejoin="round"') + '/>'; }).join('\n') + '\n</g>').join('\n') + '\n</svg>\n';
}
$('svgOut').onclick = () => { if (!now || now.kind !== 'hair') return say('Choose a hairstyle first.', 'bad'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toSvg()], { type: 'image/svg+xml' })); a.download = 'hair_' + now.key + '.svg'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); say('Saved. Keep the layers: each one is a part of the hair.', 'good'); };
$('svgIn').onclick = () => now && now.kind === 'hair' ? $('svgFile').click() : say('Choose a hairstyle to start from first.', 'bad');
$('svgFile').onchange = async () => { const f = $('svgFile').files[0]; $('svgFile').value = ''; if (f) try { fromSvg(await f.text()); say('The drawing is in. Check it, then add it to the game.', 'good'); } catch (e) { say(e.message, 'bad'); } };

// a path text as lines and curves with one control point: cubic curves are cut in pieces, arcs are turned into curves
function readPath(d) {
  const t = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [], subs = []; let i = 0, c = '', x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, cur = null, was = '';
  const n = () => { const v = parseFloat(t[i++]); if (Number.isNaN(v)) throw new Error('A path in the SVG cannot be read.'); return v; }, begin = () => { if (!cur) subs.push(cur = [[x, y]]); }, line = (a, b) => { begin(); cur.push([a, b]); x = a; y = b; };
  const cubic = (a, b, e, f, g, h) => { begin(); const N = 4, X = x, Y = y, at = (p0, p1, p2, p3, u) => (1 - u) ** 3 * p0 + 3 * (1 - u) ** 2 * u * p1 + 3 * (1 - u) * u * u * p2 + u ** 3 * p3, sl = (p0, p1, p2, p3, u) => 3 * ((1 - u) ** 2 * (p1 - p0) + 2 * (1 - u) * u * (p2 - p1) + u * u * (p3 - p2));
    for (let k = 0; k < N; k++) { const u = k / N, v = (k + 1) / N, ax = at(X, a, e, g, u), ay = at(Y, b, f, h, u), bx = at(X, a, e, g, v), by = at(Y, b, f, h, v), s = 1 / N / 4; cur.push([(ax + bx) / 2 + (sl(X, a, e, g, u) - sl(X, a, e, g, v)) * s, (ay + by) / 2 + (sl(Y, b, f, h, u) - sl(Y, b, f, h, v)) * s, bx, by]); } x = g; y = h; };
  const arc = (rx, ry, rot, big, way, X, Y) => { if (!rx || !ry) return line(X, Y); rx = Math.abs(rx); ry = Math.abs(ry); const f = rot * Math.PI / 180, co = Math.cos(f), si = Math.sin(f), dx = (x - X) / 2, dy = (y - Y) / 2, a = co * dx + si * dy, b = co * dy - si * dx, l = a * a / rx / rx + b * b / ry / ry; if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
    const q = Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * b * b - ry * ry * a * a) / (rx * rx * b * b + ry * ry * a * a || 1))) * (big === way ? -1 : 1), cx1 = q * rx * b / ry, cy1 = -q * ry * a / rx, cx = co * cx1 - si * cy1 + (x + X) / 2, cy = si * cx1 + co * cy1 + (y + Y) / 2, t0 = Math.atan2((b - cy1) / ry, (a - cx1) / rx); let dt = Math.atan2((-b - cy1) / ry, (-a - cx1) / rx) - t0; if (way && dt < 0) dt += 2 * Math.PI; if (!way && dt > 0) dt -= 2 * Math.PI;
    begin(); const N = Math.max(2, Math.ceil(Math.abs(dt) / (Math.PI / 8))), P = (u, r = 1) => [cx + r * (rx * Math.cos(u) * co - ry * Math.sin(u) * si), cy + r * (rx * Math.cos(u) * si + ry * Math.sin(u) * co)], st = dt / N; for (let k = 0; k < N; k++) cur.push([...P(t0 + st * (k + .5), 1 / Math.cos(st / 2)), ...P(t0 + st * (k + 1))]); x = X; y = Y; };
  while (i < t.length) {
    if (/[a-zA-Z]/.test(t[i])) c = t[i++]; else if (c === 'M') c = 'L'; else if (c === 'm') c = 'l'; const r = c === c.toLowerCase(), C = c.toUpperCase(), ox = r ? x : 0, oy = r ? y : 0;
    if (C === 'Z') { cur = null; x = sx; y = sy; was = C; if (i < t.length && !/[a-zA-Z]/.test(t[i])) throw new Error('A path in the SVG cannot be read.'); continue; }
    if (C === 'M') { x = ox + n(); y = oy + n(); sx = x; sy = y; cur = null; } else if (C === 'L') line(ox + n(), oy + n()); else if (C === 'H') line(ox + n(), y); else if (C === 'V') line(x, oy + n());
    else if (C === 'C' || C === 'S') { let a, b; if (C === 'C') { a = ox + n(); b = oy + n(); } else { a = /[CS]/.test(was) ? 2 * x - px : x; b = /[CS]/.test(was) ? 2 * y - py : y; } const e = ox + n(), f = oy + n(), g = ox + n(), h = oy + n(); cubic(a, b, e, f, g, h); px = e; py = f; }
    else if (C === 'Q' || C === 'T') { let a, b; if (C === 'Q') { a = ox + n(); b = oy + n(); } else { a = /[QT]/.test(was) ? 2 * x - px : x; b = /[QT]/.test(was) ? 2 * y - py : y; } const g = ox + n(), h = oy + n(); begin(); cur.push([a, b, g, h]); x = g; y = h; px = a; py = b; }
    else if (C === 'A') { const rx = n(), ry = n(), rot = n(); let f1 = t[i++], f2; if (f1.length > 1) { f2 = f1[1]; const rest = f1.slice(2); f1 = f1[0]; if (rest) t.splice(i, 0, rest); } else { f2 = t[i++]; if (f2.length > 1) { t.splice(i, 0, f2.slice(1)); f2 = f2[0]; } } arc(rx, ry, rot, f1 === '1', f2 === '1', ox + n(), oy + n()); } else throw new Error('A path in the SVG cannot be read.');
    was = C;
  }
  return subs.filter(s => s.length > 1);
}
const formText = el => { const v = k => el[k].baseVal.value, t = el.tagName.toLowerCase(); if (t === 'path') return el.getAttribute('d') || ''; if (t === 'rect') return 'M' + v('x') + ' ' + v('y') + 'h' + v('width') + 'v' + v('height') + 'h' + -v('width') + 'z';
  if (t === 'circle' || t === 'ellipse') { const rx = v(t === 'circle' ? 'r' : 'rx'), ry = v(t === 'circle' ? 'r' : 'ry'); return 'M' + (v('cx') - rx) + ' ' + v('cy') + 'a' + rx + ' ' + ry + ' 0 1 0 ' + 2 * rx + ' 0a' + rx + ' ' + ry + ' 0 1 0 ' + -2 * rx + ' 0z'; } if (t === 'line') return 'M' + v('x1') + ' ' + v('y1') + 'L' + v('x2') + ' ' + v('y2'); return 'M' + el.getAttribute('points') + (t === 'polygon' ? 'z' : ''); };
function fromSvg(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), svg = doc.documentElement; if (svg.tagName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) throw new Error('This is not an SVG file.');
  svg.querySelectorAll('script,foreignObject,image,use,style[src]').forEach(e => e.remove()); for (const e of [svg, ...svg.querySelectorAll('*')]) for (const a of [...e.attributes]) if (/^on|href$/i.test(a.name)) e.removeAttribute(a.name);
  const box = document.createElement('div'); box.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden'; box.append(document.importNode(svg, true)); document.body.append(box);
  try {
    const root = box.firstChild, start = root.getCTM(), base = start ? inverse([start.a, start.b, start.c, start.d, start.e, start.f]) : ID, found = new Map(), extra = now.spots[now.spots.length - 1];
    for (const el of root.querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line')) {
      if (el.closest('defs,clipPath,mask,pattern,symbol')) continue; const g = el.closest('[id^="part-"]'), spot = g && now.spots.find(s => 'part-' + s.id === g.id) || extra, q = el.getCTM(), m = mul(spot.back, mul(base, [q.a, q.b, q.c, q.d, q.e, q.f])), st = getComputedStyle(el), k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
      const colour = (v, o) => { const c = v.match(/rgba?\(([^)]+)\)/); if (!c) return null; const z = c[1].split(/[\s,/]+/).map(Number); return [z[0], z[1], z[2], (z[3] ?? 1) * o * st.opacity]; }, fill = colour(st.fill, st.fillOpacity) || (/url/.test(st.fill) ? [128, 128, 128, 1] : null), line = colour(st.stroke, st.strokeOpacity);
      const subs = readPath(formText(el)).map(s => s.map(e => { const o = []; for (let i = 0; i < e.length; i += 2) o.push(...on(m, e[i], e[i + 1])); return o; })); if (!subs.length) continue; const list = found.get(spot) || found.set(spot, []).get(spot);
      const was = spot.char.paths[el.dataset.n], keepIt = fill && was && was.fill && was.fill.t !== 'solid' && hex(flat(was)) === hex(fill);   // its colour was not changed: it gets its gradient back
      if (fill) list.push({ fill: keepIt ? was.fill : { t: 'solid', c: fill }, subs }); if (line && parseFloat(st.strokeWidth)) { const closed = /z\s*$/i.test(formText(el)); list.push({ line: { w: parseFloat(st.strokeWidth) * k, c: line, cap: 'round', join: 'round' }, subs: closed ? subs.map(s => [...s, s[0]]) : subs }); }
    }
    if (!found.size) throw new Error('There are no shapes in this SVG file.'); keep(); for (const s of now.spots) { s.char.paths = found.get(s) || []; now.changed.add(s.id); } draw();
  } finally { box.remove(); }
}

// --- saving ---
hairForm.oninput = e => { if (/^c[12]$/.test(e.target.name)) draw(); }; jutsuForm.oninput = e => { if (/mode|hue|sat|light/.test(e.target.name)) { tint = tinted(look()); draw(); } };
const saving = async (form, f) => { const b = form.querySelector('.main'); b.disabled = true; try { await f(); } catch (e) { say(e.message, 'bad'); } b.disabled = false; };
const small = v => typeof v === 'number' ? +v.toFixed(4) : Array.isArray(v) ? v.map(small) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'm' ? x : small(x)])) : v;
hairForm.onsubmit = e => { e.preventDefault(); if (!now || now.kind !== 'hair') return say('Choose a hairstyle first.', 'bad'); saving(hairForm, async () => {
  const shapes = {}; for (const s of now.spots) if (now.changed.has(s.id)) shapes[s.id] = small(clean(s.char.paths)); const r = await post('/studio/api/hair', { id: now.own && now.own.id, name: hairForm.elements.name.value, base: now.base, shapes }); await refresh(); await open(lists.hair.mine.find(h => h.id === r.id)); say('Added. Reload the game page, then look on the first pages of the Style Shop.', 'good'); }); };
jutsuForm.onsubmit = e => { e.preventDefault(); if (!now || now.kind !== 'jutsu') return say('Choose a jutsu first.', 'bad'); if (now.base.id < 100 || now.base.id > 999) return say('Start from a jutsu with a number from 100 to 999.', 'bad'); saving(jutsuForm, async () => {
  const f = jutsuForm.elements, d = { id: now.own && now.own.id, from: now.base.id, look: look(), icon: iconPixels() }; for (const k of ['name', 'description', 'damage', 'cp', 'cooldown', 'crystal', 'amount', 'duration']) d[k] = f[k].value; const r = await post('/studio/api/jutsu', d); await refresh(); await open(lists.jutsu.mine.find(j => j.id === r.id)); say('Added. Reload the game page, then buy it in the Academy under ' + r.type[0].toUpperCase() + r.type.slice(1) + '.', 'good'); }); };
const away = kind => async () => { if (!now || !now.own || !confirm('Remove “' + now.own.name + '” from the game? If your character uses it, change that in the game first.')) return; try { await post('/studio/api/remove', { kind, id: now.own.id }); now = null; draw(); await refresh(); say('Removed. The file is kept in mods/removed.', 'good'); } catch (e) { say(e.message, 'bad'); } };
$('hairAway').onclick = away('hair'); $('jutsuAway').onclick = away('jutsu');

document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = async () => { tab = b.dataset.tab; token++; now = null; draw(); document.querySelectorAll('[data-tab]').forEach(x => x.setAttribute('aria-pressed', x === b)); hairForm.hidden = tab !== 'hair'; jutsuForm.hidden = tab !== 'jutsu'; $('hint').textContent = tab === 'hair' ? 'Drag on the hair to pull it into a new shape.' : ''; $('ring').hidden = true; say('Loading the list…'); try { await refresh(); say(''); } catch (e) { say(e.message, 'bad'); } }; });
$('find').oninput = showList; document.querySelector('[data-tab=hair]').click();
