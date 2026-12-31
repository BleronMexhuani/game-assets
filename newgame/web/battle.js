// The fight on the screen. The server plays it with the original rules and sends a list of steps, each with its moment (24 a second);
// this file shows them on the original battle screen: who stands where, which move is played, when the numbers fly.
import * as E from './engine.js';
import { $, el, nice, state, post, setPlayer, toast, ask, tell, icon, lookOf, main, giftName, markName } from './core.js';
const PLACES = { arena: 'arena_bg', battle: 'BattleBG', practice: 'practice_bg', engage: 'engage_bg', clan: 'MC_Clan_Battle_BG' };
const SIZE = .5, FAR = 600, LAST = 352.6, L = 'ninjasaga.linkage.'; // the sizes of the old game: fighters at half size, a stage of 960 x 550
const HOLD = { me: ['playerMc_1'], pet: ['playerPetMc'], friend: ['partyMc_1', 'partyMc_2'], enemy: ['enemyMc_1', 'enemyMc_2', 'enemyMc_3'] };
const ORDER = ['bgHolder', 'partyPetMc1', 'partyMc_1', 'playerPetMc', 'playerMc_1', 'partyPetMc2', 'partyMc_2', 'enemyPetMc_2', 'enemyMc_2', 'enemyPetMc_1', 'enemyMc_1', 'enemyPetMc_3', 'enemyMc_3'];
let speed = 1; try { speed = +localStorage.ninjaSpeed || 1; } catch {}

// b: what the server said about the new fight. With `only` a jutsu is shown on its own.
// place: { file, name } a background out of a mission. speak(stage, page): somebody talks in the middle of the fight.
export async function battle(b, { show, setScene, only = null, look = null, place = null, speak = null }) {
  const c = el('canvas.back'), hud = el('div.hud'), info = el('div.info-line'), page = el('div.fight', {}, c, hud, info), p = state.player; show(page);
  const own = place && place.name ? E.symbol(place.file, place.name) : undefined, scene = b && (place ? { '/engage_bg': 'engage', '/practice_bg': 'practice' }[place.name] || 'battle' : PLACES[b.scene] ? b.scene : '') || 'practice';
  const [screen, bg, base] = await Promise.all([E.load('scenes/screen'), own !== undefined ? place.file : E.load('scenes/' + scene), E.load('actions/action_base')]);
  const doc = new E.Clip(screen, E.symbol(screen, L + 'BattleDoc')); doc.stop('battle'); const back = new E.Clip(bg, own ?? Object.values(bg.symbols)[0]); if (own !== undefined) back.hidden = new Set(['walkAreaMc', 'blockAreaMc', 'linkAreaMc', 'exitMc', 'npcMc', 'goMc', 'goMc1', 'goMc2', 'toothMc', 'scrollTxt']);
  const ninja = await E.ninja(p, state.content);
  let who = b ? b.who : [{ id: 1, kind: 'me', name: p.name, level: p.level, hp: 1, maxHp: 1 }, { id: 100, kind: 'enemy', file: 'ene_01', class: 'Ene_01', name: 'Target', level: 1, hp: 1, maxHp: 1 }];
  let actors = [], alive = true, over = null, target = 0, now = 0, queue = [], turn = false, numbers = [], close = null, bars = [], wake = null, busy = false; const jutsu = {};

  // --- the fighters ---
  const part = n => doc.find(n), inner = (n, k) => part(n).clip.find(k);
  for (const n of ['autoBattleBtn', 'chatDisplayMc', 'timerTxt', 'petStatus', 'effectHolder', 'scrollDisplayMc_1', 'scrollDisplayMc_2', 'scrollDisplayMc_3', 'detail_box_1', 'detail_box_2', 'detail_box_3']) { doc.hidden = doc.hidden || new Set(); doc.hidden.add(n); }
  const count = {}; async function enter(f) {
    const n = (count[f.kind] = (count[f.kind] || 0) + 1) - 1, hold = HOLD[f.kind][n], box = part(hold).clip, spot = box.find('charMc'), a = { ...f, hold, box, spot, home: [spot.m[4], spot.m[5]], x: spot.m[4], y: spot.m[5], flip: f.kind !== 'enemy', atb: 0 };
    if (f.kind === 'me') { a.file = base; a.base = new E.Clip(base, E.symbol(base, 'ActionBase')); a.dress = { slot: ninja.slot, colours: ninja.colours }; a.body = new E.Clip(base, E.symbol(base, 'StaticFullBody')); }
    else { const file = await E.load((f.kind === 'pet' ? 'pets/' : f.kind === 'friend' ? 'npc/' : 'enemies/') + f.file); a.file = file; a.base = new E.Clip(file, E.symbol(file, f.class) ?? main(file)); const row = state.content.enemies[f.row] || {}; a.dress = { colours: { look: lookOf(row) } }; const s = E.symbol(file, 'StaticFullBody'); a.body = new E.Clip(file, s ?? a.base.id); }
    a.now = a.base; a.base.play('standby'); hook(a, a.base); spot.free = true; spot.clip.inside = x => paint(x, a); const life = box.find('hpBar'); life.full = life.m; life.free = true; box.styles = { nameTxt: { c: '#ffffff', edge: 3 } }; box.hidden = new Set(['rankIcon', 'skill_2003_storage', 'disconnect_holder']); a.life = life; label(a); actors.push(a); return a;
  }
  const label = a => { a.box.words = { nameTxt: `Lv.${a.level} ${a.name}` }; a.life.m = [Math.max(0, Math.min(1, a.hp / a.maxHp)) * a.life.full[0] || 1e-4, ...a.life.full.slice(1)]; };
  const paint = (x, a) => { x.save(); x.scale(a.flip ? -SIZE : SIZE, SIZE); E.draw(x, a.now, a.now === a.base ? a.dress : a.cast); x.restore(); };
  const of = id => actors.find(a => a.id === id) || actors[0], area = a => { const h = a.base.find('hitAreaMc'); if (!h) { const b = a.box_ = a.box_ || E.bounds(a.base); return [b[2] - b[0], b[3] - b[1]]; } const q = E.bounds({ list: new Map([[1, { ...h, n: '' }]]) }); return [q[2] - q[0], q[3] - q[1]]; };
  // where an attack happens: the distances of the old game
  function goal(a, d, pos) {
    const [w, h] = area(d).map(v => v * SIZE), mine = area(a)[0] * SIZE, left = a.home[0] < d.home[0], s = left ? -1 : 1, x = d.home[0], y = d.home[1], right = x > 480;
    return { melee1: [x + s * (w + mine), y], melee2: [x + s * (w + mine), y], melee3: [x + s * (w + mine + 300), y], melee4: [480 + (right ? -1 : 1) * FAR * SIZE * 2 / 3, LAST], range1: [x, y - h / 2], range2: [left ? x - FAR * SIZE : x + w * 3, y], range3: [x + (right ? -1 : 1) * w / 2, y] }[pos] || null;
  }
  // thrown things fly to the enemy, and strong jutsu begin with a close-up of the face
  function hook(a, clip) {
    clip.fly = (at, name) => { const o = at.find(name) || clip.find(name); if (!o || !o.clip) return; const m = clip.whole(at), k = a.flip ? -SIZE : SIZE, local = ([X, Y]) => { const u = (X - a.x) / k - m[4], v = (Y - a.y) / SIZE - m[5], z = m[0] * m[3] - m[1] * m[2] || 1; return [(u * m[3] - v * m[2]) / z, (v * m[0] - u * m[1]) / z]; }, q = a.pos && goal(a, of(a.to), a.pos); o.free = true;
      if (q && (a.pos === 'range2' || a.pos === 'range3')) { const [X, Y] = local(q); o.m = [o.m[0], o.m[1], o.m[2], o.m[3], X, Y]; } o.clip.play(2);
      if (q && a.pos === 'range1') { const n = o.clip.frames.length, [x1, y1] = local(q), x0 = o.m[4], y0 = o.m[5]; o.way = Array.from({ length: n }, (_, i) => { const t = (i + 1) / n, e = t * (2 - t); return [x0 + (x1 - x0) * e, y0 + (y1 - y0) * e]; }); } };
    clip.closeUp = () => { const id = E.symbol(clip.file, 'specialEffect'); if (id === undefined) return; const fx = new E.Clip(clip.file, id), t = fx.find('tweenMc'), h = t && t.clip && t.clip.find('holder'); fx.play(2); if (h && h.clip) { const b = E.bounds(a.body), w = (b[2] - b[0]) * 5; const again = () => { const t = fx.find('tweenMc'), h = t && t.clip && t.clip.find('holder'); if (h && h.clip) h.clip.inside = x => { x.save(); x.translate(w, 0); x.scale(-5, 5); E.draw(x, a.body, a.dress); x.restore(); }; }; fx.again = again; again(); } close = fx; };
  }
  function cast(a, file, name, row) { const id = E.symbol(file, name) ?? main(file), look = lookOf(row), clip = new E.Clip(file, id); a.now = clip; a.cast = { slot: ninja.slot, colours: look ? { ...ninja.colours, look } : ninja.colours, gear: ninja.colours }; hook(a, clip); clip.play(2); return clip; }
  for (const f of who) await enter(f);
  for (const n of ORDER.slice(1)) if (!actors.some(a => a.hold === n)) doc.hidden.add(n);
  const depth = {}; for (const [d, o] of doc.list) if (o.n) depth[o.n] = d; let front = null;
  const arrange = () => { const l = ORDER.map(n => depth[n]).filter(d => d !== undefined), rest = [...doc.list.keys()].filter(d => !l.includes(d)).sort((x, y) => x - y); if (front && l.includes(depth[front])) { l.splice(l.indexOf(depth[front]), 1); l.push(depth[front]); } doc.sorted = l.concat(rest); };
  part('bgHolder').clip.inside = x => E.draw(x, back);

  // --- the bar with the turns, and the buttons ---
  const atb = part('atbBar').clip; atb.find('holder').clip.inside = x => { for (const a of [...actors].reverse()) if (!a.dead) { const b = a.small = a.small || E.bounds(a.body); x.save(); x.translate(a.atb, -(b[3] - b[1]) * .2); x.scale(-.2, .2); E.draw(x, a.body, a.dress); x.restore(); } };
  const bar = part('actionBar').clip, NO = /^(bl_|se_|pass_|btnClass|bloodline|starMC|boardMC|eyeAni|fullMask|reverseBtn|atk_turn|consumableTxt)/; bar.stop('idle');
  const list = b ? p.equip.jutsu.slice(0, 8) : [];
  const grey = 'grayscale(1) brightness(.62)';
  function buttons(on) {
    hud.replaceChildren(); bar.stop(on ? 'show' : 'idle'); if (!on) return; bar.hidden = new Set([...bar.list.values()].map(o => o.n).filter(n => NO.test(n || ''))); const me = actors[0], state_ = who.find(w => w.id === 1) || {};
    const press = (name, title, off, f) => { const o = bar.find(name); if (!o) return; let mask = null, m = null; const look = (clip, q) => { for (const k of clip.list.values()) { const z = E.mul(q, k.m); if (k.n === 'clickMask') { mask = k; m = z; (clip.hidden = clip.hidden || new Set()).add('clickMask'); return true; } if (k.clip && !k.h && look(k.clip, z)) return true; } return false; }; const top = E.mul(doc.find('actionBar').m, o.m); if (!look(o.clip, top)) return; const z = E.bounds({ list: new Map([[1, { ...mask, m }]]) }); o.filter = off ? grey : ''; hud.append(el('button.press', { title, 'aria-label': title.split('\n')[0], disabled: !!off, onclick: f, onmouseenter: () => { if (!off) o.filter = 'brightness(1.25)'; }, onmouseleave: () => { if (!off) o.filter = ''; }, style: { left: z[0] + 'px', top: z[1] + 'px', width: z[2] - z[0] + 'px', height: z[3] - z[1] + 'px' } })); };
    press('btnAttack', 'Attack with your weapon', false, () => act('attack')); press('btnCharge', 'Charge: get chakra back', false, () => act('charge')); press('btnDodge', 'Dodge', false, () => act('dodge')); press('btnRun', 'Run away', false, async () => { if (await ask('Are you sure you want to run from battle?', 'Run', 'Stay')) act('run'); });
    for (let i = 0; i < 8; i++) { const o = bar.find('skill_' + i), id = list[i], j = state.content.jutsu[id]; if (!o) continue; o.clip.stop('enable'); o.clip.hidden = new Set(['redcross', 'clickMask']); if (!j) { o.filter = grey; continue; } const wait = (state_.cooldown || {})[id] || 0, off = wait > 0 || me.cp < cost(j); o.clip.words = { cdTxt: wait || '' }; o.clip.styles = { cdTxt: { c: '#ffffff', edge: 3 } }; const h = o.clip.find('holder'); if (h && h.clip && jutsu[id]) h.clip.inside = x => jutsu[id].icon && E.draw(x, jutsu[id].icon, { colours: { look: lookOf(j) } }); press('skill_' + i, `${j.name}\n${nice(j.damage)} damage, ${nice(j.cp)} chakra\n${j.description}` + (wait ? `\nReady in ${wait} turns` : ''), off, () => act('jutsu', id)); }
    const bag = Object.entries(p.items || {}).filter(([k, n]) => n - (used[k] || 0) > 0 && state.content.items[k]); if (bag.length) hud.append(el('button.bag', { onclick: () => items(bag) }, 'Items')); hud.append(el('button.bag.skip', { onclick: () => act('pass'), title: 'Do nothing this turn' }, 'Pass')); tell('battle-buttons', hud);
  }
  const cost = j => j.cp * 0; // the rules on the server decide about chakra: many things change what a jutsu costs
  let used = {};
  function items(bag) { const box = el('div.items', {}, el('b', {}, 'Items'), bag.map(([k, n]) => el('button', { title: state.content.items[k].description, onclick: () => { box.remove(); act('item', k); } }, icon('items', state.content.items[k]), el('span', {}, state.content.items[k].name + ' × ' + (n - (used[k] || 0)))))); const old = $('.items', hud); if (old) old.remove(); else hud.append(box); }
  const aims = () => { for (const o of page.querySelectorAll('.aim')) o.remove(); if (!turn) return; for (const a of actors) if (a.kind === 'enemy' && !a.dead) { const [w, h] = area(a).map(v => v * SIZE); page.append(el('button.aim' + (a.id === target ? '.on' : ''), { title: 'Aim at ' + a.name, onclick: () => { target = a.id; point(); aims(); }, style: { left: a.x - w + 'px', top: a.y - h + 'px', width: w + 'px', height: h + 'px' } })); } };
  const point = () => { const l = actors.filter(a => a.kind === 'enemy' && !a.dead); if (!l.some(a => a.id === target)) target = l.length ? l[0].id : 0; for (const a of actors) { const t = a.box.find('targetArrow'); if (!t) continue; if (turn && a.id === target && l.length > 1) { const [w, h] = area(a); t.free = true; t.m = [1, 0, 0, 1, a.x - w * SIZE / 2, a.y - h * SIZE]; if (t.clip.frame === 0) t.clip.play('show'); } else t.clip.stop('idle'); } };
  const marks = el('div.marks'); page.append(marks);
  function signs() { marks.replaceChildren(...actors.filter(a => !a.dead && (a.marks || []).length).map(a => el('div' + (a.kind === 'enemy' ? '.right' : ''), {}, ...a.marks.slice(0, 7).map(m => el('span' + (m.bad ? '.bad' : ''), {}, markName(m.type) + (m.turns > 0 && m.turns < 90 ? ' ' + m.turns : '')))))); }

  // --- numbers above the heads: one after the other, as before ---
  const WORD = { normal: 'damageMc', critical: 'criticalMc', word: 'wordMc', heal: 'healMc' }, model = inner('playerMc_1', 'ohNumber').clip;
  function number(a, kind, text) { const o = model.find(WORD[kind] || 'wordMc'), clip = new E.Clip(screen, o.id); clip.play('show'); const t = clip.find('textMc'); clip.say = () => { const t = clip.find('textMc'); if (t && t.clip) { t.clip.words = { txt: text, lbl_criticalstrike_title: 'Critical Strike!', lbl_heal_title: 'HEAL' }; t.clip.styles = { txt: { edge: 5 }, lbl_heal_title: { c: '#ffffff', edge: 4, size: 16 }, lbl_criticalstrike_title: { c: '#ffffff', edge: 3 } }; } }; clip.say(); const same = numbers.filter(n => n.a === a), after = same.length ? Math.max(...same.map(n => n.at)) + 14 : now; numbers.push({ a, clip, at: Math.max(now, after) }); }

  // --- one frame: everything moves on by a 24th of a second ---
  function tick() {
    now++; doc.step(); back.step(); ninja.step(); for (const a of actors) { a.now.step(); if (a.now !== a.base) { a.base.step(); if (a.now.frame === 0 || !a.now.playing) a.now = a.base; } a.atb += a.slide && a.slide.length ? a.slide.shift() - a.atb : 0; }
    if (close) { close.step(); if (close.again) close.again(); if (!close.playing || close.frame === 0) close = null; }
    for (const n of numbers) if (n.at <= now) { n.clip.step(); n.clip.say(); if (n.clip.frame === 0) n.done = true; } numbers = numbers.filter(n => !n.done);
    while (queue.length && queue[0].at + zero <= now) happen(queue.shift()); if (!queue.length && wake) { const f = wake; wake = null; f(); }
  }
  let zero = 0; const play = steps => new Promise(r => { zero = now; queue = steps.slice(); wake = r; if (!queue.length) { wake = null; r(); } });
  function happen(s) {
    const a = of(s.who);
    if (s.what === 'life') { a.hp = s.hp; a.maxHp = s.maxHp || a.maxHp; a.cp = s.cp; a.maxCp = s.maxCp; label(a); meters(); }
    else if (s.what === 'bars') { for (const a of actors) a.now = a.base; const n = Math.max(1, Math.round((s.amount || 0) * 24)); for (const { who, to } of s.bars || []) { const x = of(who); if (x.atb >= 600 && to < 600) x.atb = 0; const from = x.atb; x.slide = Array.from({ length: n }, (_, i) => from + (to - from) * (i + 1) / n); } }
    else if (s.what === 'play') { a.pos = s.pos || a.pos; if (a.now === a.base) a.to = s.to; if (s.kind.startsWith('attack')) { front = a.hold; arrange(); } a.base.play(s.kind); if (s.kind === 'dead') { a.dead = true; a.now = a.base; point(); } if (s.kind !== 'standby') a.slide = null; }
    else if (s.what === 'jutsu') { a.pos = s.pos; a.to = s.to; front = a.hold; arrange(); const j = Object.values(jutsu).find(x => x.asset === s.file && x.row.id === mine) || Object.values(jutsu).find(x => x.asset === s.file); if (j) cast(a, j.file, s.file, j.row); }
    else if (s.what === 'move') { if (s.kind === 'home') { a.now = a.base; [a.x, a.y] = a.home; } else { const q = goal(a, of(s.to), s.pos); if (q) [a.x, a.y] = q; } a.spot.m = [1, 0, 0, 1, a.x, a.y]; }
    else if (s.what === 'word') number(a, s.kind, s.text); else if (s.what === 'info') say(s.text); else if (s.what === 'place') back.play(s.kind); else if (s.what === 'won') { const m = actors[0]; if (!m.dead) { m.now = m.base; m.base.play('win'); } }
  }
  const say = t => { info.textContent = t; info.classList.add('on'); clearTimeout(say.t); say.t = setTimeout(() => info.classList.remove('on'), 2600); };
  const meter = el('div.meters'); page.append(meter); const meters = () => { const m = actors[0], row = (k, v, x) => el('div.' + k, {}, el('i', { style: { width: Math.max(0, Math.min(100, 100 * v / (x || 1))) + '%' } }), el('span', {}, `${k.toUpperCase()} ${nice(v)} / ${nice(x)}`)); meter.replaceChildren(row('hp', m.hp, m.maxHp), row('cp', m.cp || 0, m.maxCp || 0)); };

  // --- drawing ---
  let k = 1; const fit = () => { const w = page.clientWidth || 960; k = Math.min(2, (page.getBoundingClientRect().width / 960 || 1) * devicePixelRatio); c.width = Math.round(960 * k); c.height = Math.round(550 * k); }; setScene(fit); fit(); const x = c.getContext('2d', { alpha: false });
  function draw() {
    x.setTransform(k, 0, 0, k, 0, 0); if (!doc.sorted || doc.sorted.length !== doc.list.size) arrange(); E.draw(x, doc);
    for (const n of numbers) if (n.at <= now) { const [w, h] = area(n.a); x.save(); x.translate(n.a.x + (n.a.flip ? 1 : -1) * w * SIZE / 2, n.a.y - h * SIZE); E.draw(x, n.clip); x.restore(); }
    if (close) E.draw(x, close);
  }
  let last = performance.now(), rest = 0; const loop = t => { if (!alive || !page.isConnected) { alive = false; return; } requestAnimationFrame(loop); rest += Math.min(250, t - last) * speed; last = t; let n = 0; while (rest >= 1000 / 24 && n < 6) { try { tick(); } catch (e) { console.error(e); } rest -= 1000 / 24; n++; } if (n >= 6) rest = 0; if (n) try { draw(); } catch (e) { console.error(e); alive = false; toast('The fight cannot be drawn: ' + e.message, true); } };
  Game_.fight = { actors, get now() { return now; }, doc, tick, draw, get turn() { return turn; }, get numbers() { return numbers; } };

  // --- a jutsu on its own ---
  if (only) {
    const f = await E.load('skills/' + only.asset); if (!f.chars[main(f)].f) throw new Error('This jutsu has no pictures: it is an empty file in the old game too.'); part('atbBar').h = 1; meter.remove(); const a = actors[0], pos = only.move, close_ = el('button.leave', { onclick: () => { alive = false; end(); } }, 'Back'); let end; const done = new Promise(r => { end = r; }); hud.append(close_, el('button.again', { onclick: () => run() }, 'Again'));
    const run = () => { [a.x, a.y] = a.home; a.pos = pos; a.to = 100; if (/^melee/.test(pos)) { const q = goal(a, actors[1], pos); if (q) [a.x, a.y] = q; } a.spot.m = [1, 0, 0, 1, a.x, a.y]; front = a.hold; arrange(); const clip = cast(a, f, only.asset, only), old = clip.step; clip.step = function () { old.call(this); if (this.frame === 0 || !this.playing) { a.now = a.base; a.base.play('standby'); [a.x, a.y] = a.home; a.spot.m = [1, 0, 0, 1, a.x, a.y]; } }; };
    run(); requestAnimationFrame(loop); await done; return null;
  }

  // --- the fight ---
  await Promise.all(list.map(async id => { const row = state.content.jutsu[id]; if (!row) return; try { const file = await E.load('skills/' + row.asset), i = E.symbol(file, 'icon'); jutsu[id] = { file, row, asset: row.asset, icon: i === undefined ? null : new E.Clip(file, i) }; } catch (e) { console.warn(e.message); } }));
  let mine = ''; hud.append(); page.append(el('button.speed', { title: 'Faster or slower', onclick: e => { speed = speed === 1 ? 2 : speed === 2 ? 3 : 1; localStorage.ninjaSpeed = speed; e.target.textContent = speed + '×'; } }, speed + '×')); meters(); requestAnimationFrame(loop); let finish; const end = new Promise(r => { finish = r; });
  function ready(l) { who = l; for (const f of l) { const a = of(f.id); Object.assign(a, { hp: f.hp, maxHp: f.maxHp, cp: f.cp, maxCp: f.maxCp, dead: f.dead, marks: f.marks || [], level: f.level }); label(a); } meters(); signs(); }
  async function act(action, id = '') {
    if (busy || !turn) return; busy = true; turn = false; mine = id; buttons(false); aims(); point(); let r;
    try { r = await post('act', { action, id, target }); } catch (e) { toast(e.message, true); busy = false; if (/cannot go on|no fight/.test(e.message)) { alive = false; finish(null); return; } turn = true; buttons(true); aims(); point(); return; }
    await follow(r);
  }
  // shows what the server said, until it is the player's turn or the fight is over
  async function follow(r) {
    busy = true; used = r.used || {}; await play(r.steps || []); ready(r.who); busy = false; tell('battle', r);
    if (r.stage && !r.over && speak) { let n; try { n = await speak(r.stage, page); } catch (e) { toast(e.message, true); alive = false; finish(null); return; } if (!n.fight) { alive = false; finish({ next: n }); return; } return follow({ ...n.fight, stage: n.stage, over: n.over, reward: n.reward, player: n.player }); }
    if (r.over) { over = r; await new Promise(f => setTimeout(f, r.over === 'fled' ? 300 : 1500 / speed)); result(r); return; } begin(l_(r.steps));
  }
  const l_ = s => (s || []).some(x => x.what === 'turn'); function begin() { turn = true; point(); buttons(true); aims(); }
  function result(r) {
    const w = r.reward || {}, won = r.over === 'won', lines = won ? [['XP', w.xp], ['Gold', w.gold], ['Tokens', w.token]].filter(v => v[1]) : []; if (r.player) setPlayer(r.player); hud.replaceChildren(); marks.replaceChildren();
    const ok = el('button.gold', { onclick: () => { alive = false; finish(r); } }, 'Continue'); page.append(el('div.result', {}, el('h2', {}, won ? 'Victory!' : r.over === 'fled' ? 'You ran away' : 'Defeat'), el('p', {}, won ? '' : r.over === 'fled' ? 'You run away successfully!' : 'You are dead......'), lines.map(([n, v]) => el('p', {}, n + ' ', el('b', {}, '+' + nice(v)))), w.levels ? el('p.up', {}, `Level up! You are level ${r.player.level} now.`) : '', (w.gifts || []).length ? el('p', {}, 'You get: ' + w.gifts.map(giftName).join(', ')) : '', w.eventDone ? el('p.up', {}, 'You have finished the event.') : '', ok)); ok.focus();
  }
  tell('battle-start', b); if (place) follow(b); else { await play(b.steps || []); ready(b.who); begin(); } return end;
}
export const Game_ = {}; window.Fight = Game_;
