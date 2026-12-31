// The missions on the screen. The server plays each one with its original code and says what comes next: somebody talks, a map to walk on,
// the way through the forest, a film, a little game or a fight. This file shows it and tells the server how it ended.
import * as E from './engine.js';
import { $, el, nice, state, get, post, setPlayer, toast, ask, attempt, open, close, icon, getScale, giftName, RANKS, main } from './core.js';
import { battle } from './battle.js';
import { games } from './games.js';
const S = .5, L = 'ninjasaga.linkage.', TICK = 1000 / 24, wait = ms => new Promise(r => setTimeout(r, ms));

// a picture that moves 24 times a second for as long as it is on the page. tick() goes one frame on, draw(x) paints it.
function film(canvas, tick, draw) {
  const fit = () => { const k = Math.min(2, getScale() * devicePixelRatio); canvas.width = Math.round(960 * k); canvas.height = Math.round(550 * k); canvas.k = k; }; fit(); let last = performance.now(), rest = 0, bad = false;
  const loop = t => { if (!canvas.isConnected || bad) return; requestAnimationFrame(loop); rest += Math.min(250, t - last); last = t; let n = 0; while (rest >= TICK && n++ < 6) { rest -= TICK; tick(); } if (n) try { const x = canvas.getContext('2d'); x.setTransform(canvas.k, 0, 0, canvas.k, 0, 0); x.clearRect(0, 0, 960, 550); draw(x); } catch (e) { console.error(e); bad = true; toast('This cannot be drawn: ' + e.message, true); } };
  requestAnimationFrame(loop); return fit;
}
// what the mission did to the parts of a picture: hidden, emptied, other words, another frame
function change(clip, parts) {
  for (const [n, p] of Object.entries(parts || {})) {
    if (p.hidden || p.empty) { (clip.hidden = clip.hidden || new Set()).add(n); continue; } if (p.text !== undefined) (clip.words = clip.words || {})[n] = p.text;
    const o = clip.find(n); if (!o || !o.clip) continue; if (p.frame) p.still ? o.clip.stop(p.frame) : o.clip.play(p.frame); if (p.parts) change(o.clip, p.parts);
  }
}
const boxOf = (o, m = [1, 0, 0, 1, 0, 0]) => E.bounds({ list: new Map([[1, { ...o, n: '', m: E.mul(m, o.m) }]]) });
const giveUp = go => el('button.leave', { onclick: async () => { if (await ask('Give up this mission?', 'Give up', 'Stay')) go(); } }, 'Give up');

export async function mission(id, { show, setScene }) {
  const row = state.content.missions[id], ninja = await E.ninja(state.player, state.content), action = await E.load('actions/action_base'); let file = null, ran = 0, gone = false; const none = () => {};
  const go = (action, more = {}) => post('go', { action, ...more }), me = label => { const c = new E.Clip(action, E.symbol(action, 'ActionBase')); c.quiet = true; c.play(label); return c; }, body = (x, c, X, Y, flip, k = S) => { x.save(); x.translate(X, Y); x.scale(flip ? -k : k, k); E.draw(x, c, { slot: ninja.slot, colours: ninja.colours }); x.restore(); };
  const quit = async () => { gone = true; await post('leave').catch(none); };

  // --- somebody talks ---
  async function talk(stage, over = null) {
    if (!stage.lines.length) return; const f = await E.load('scenes/talk'), doc = new E.Clip(f, E.symbol(f, L + 'DialogueDoc')), c = el('canvas.back'), page = el('div.talk', { role: 'dialog' }, c); doc.hidden = new Set(['BtnContinue', 'clickableMask']); doc.play('show');
    if (over) over.append(page); else show(page); const who = {}; for (const { npc } of stage.lines) if (!(npc in who)) { const s = E.symbol(file, npc) ?? E.symbol(file, 'closeup'); who[npc] = s === undefined ? null : new E.Clip(file, s); if (who[npc]) who[npc].quiet = true; }
    let n = 0; setScene(film(c, () => { doc.step(); if (doc.frame >= 17) doc.playing = false; for (const k in who) if (who[k]) who[k].step(); }, x => { const h = doc.find('npcHolderMc'), t = who[stage.lines[n].npc]; if (h && h.clip) h.clip.inside = t ? q => E.draw(q, t) : null; doc.words = { dialogueTxt: stage.lines[n].text }; E.draw(x, doc); }));
    const said = el('p.said', { 'aria-live': 'polite' }, stage.lines[0].text); page.append(said);
    await new Promise(done => { const next = () => { if (doc.frame < 17) { doc.stop(18); return; } if (++n < stage.lines.length) said.textContent = stage.lines[n].text; else { n = stage.lines.length - 1; removeEventListener('keydown', key); done(); } }, key = e => { if (!page.isConnected) removeEventListener('keydown', key); else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); next(); } }; page.onclick = next; addEventListener('keydown', key); if (stage.lines.length > 2) page.append(el('button.skip-talk', { onclick: e => { e.stopPropagation(); n = stage.lines.length; doc.stop(18); next(); } }, 'Skip')); });
    if (over) page.remove();
  }

  // --- a map to walk on ---
  async function map(s) {
    const many = !!s.parts, clip = new E.Clip(file, E.symbol(file, s.scene) ?? main(file)), c = el('canvas.back'), over = el('div.map-signs'), page = el('div.map', {}, c, over); change(clip, s.parts); clip.hidden = clip.hidden || new Set();
    const loose = n => { const i = E.symbol(file, n); return i === undefined ? null : { m: [1, 0, 0, 1, 0, 0], clip: new E.Clip(file, i), char: file.chars[i] }; }, walkOn = many ? clip.find('walkAreaMc') : loose(s.walk), out = many ? clip.find('exitMc') : loose(s.exit), inner = n => { const o = many && !clip.hidden.has(n) && clip.find(n); return o && o.clip ? [...o.clip.list.values()].filter(q => q.n && !(o.clip.hidden && o.clip.hidden.has(q.n)) && !q.h).map(q => ({ name: q.n, box: boxOf(q, o.m) })) : []; };
    const doors = inner('linkAreaMc').filter(d => (s.links || []).includes(d.name)), people = inner('npcMc'); for (const n of ['walkAreaMc', 'blockAreaMc', 'linkAreaMc', 'exitMc']) clip.hidden.add(n);
    const area = walkOn ? E.outline({ list: new Map([[1, walkOn]]) }, [1, 0, 0, 1, 0, 0], new Path2D()) : null, probe = document.createElement('canvas').getContext('2d'), may = (X, Y) => X > 4 && X < 956 && Y > 60 && Y < 546 && (!area || probe.isPointInPath(area, X, Y));
    const foes = await Promise.all((s.enemies || []).map(async e => { const f = await E.load('enemies/' + e.file), k = new E.Clip(f, E.symbol(f, e.class) ?? main(f)); k.quiet = true; k.play('standby'); const h = k.find('hitAreaMc'), b = h ? boxOf(h) : E.bounds(k); return { ...e, clip: k, w: Math.min(260, b[2] - b[0]) * s.scale, h: Math.min(420, b[3] - b[1]) * s.scale }; }));
    if (gone) return null; let x = Math.max(20, Math.min(940, s.x)), y = Math.max(80, Math.min(540, s.y)), flip = s.dir < 0, way = null, aim = null, body_ = me('standby'), end; const heard = {}, done = new Promise(r => { end = r; });
    const inside = (b, X, Y, r = 0) => X > b[0] - r && X < b[2] + r && Y > b[1] - r && Y < b[3] + r, still = () => { way = null; body_ = me('standby'); }; for (const d of [...doors, ...people]) heard[d.name] = inside(d.box, x, y, 12); let nearExit = !!out && inside(boxOf(out), x, y);
    const send = (what, more) => { if (!end) return; const f = end; end = null; f(go(what, { x: Math.round(x), y: Math.round(y), ...more })); };
    // the nearest place on the way to (X, Y) where one can stand
    const reach = (X, Y) => { let best = null; for (let i = 0; i <= 40; i++) { const u = x + (X - x) * i / 40, v = y + (Y - y) * i / 40; if (may(u, v)) best = [u, v]; } return best; };
    const walk = (X, Y, then = null) => { if (!end) return; aim = then; const t = reach(X, Y) || (then ? [X, Y] : null); if (!t) return; if (!way) body_ = me('run'); way = t; if (Math.abs(t[0] - x) > 2) flip = t[0] > x; };
    function step() {
      clip.step(); ninja.step(); body_.step(); for (const f of foes) f.clip.step(); if (!way || !end) return; const dx = way[0] - x, dy = way[1] - y, d = Math.hypot(dx, dy), v = Math.min(d, 8), was = [x, y]; if (d > .5) { x += dx / d * v; y += dy / d * v; }
      for (const f of foes) { const near = Math.abs(f.x - x) < f.w / 2 + 14 && Math.abs(f.y - y) < 30; if (near && (aim === f || Math.hypot(f.x - x, f.y - y) < Math.hypot(f.x - was[0], f.y - was[1]))) { still(); send('meet', { target: f.n }); return; } }
      for (const p of doors) { const at = inside(p.box, x, y, 4); if (at && !heard[p.name] || at && aim === p) { still(); send('link', { id: p.name }); return; } if (!at) heard[p.name] = false; }
      for (const p of people) { const at = inside(p.box, x, y, 14); if (at && !heard[p.name] || at && aim === p) { heard[p.name] = true; still(); send('object', { id: p.name }); return; } if (!at) heard[p.name] = false; }
      if (d <= 8.5) { const t = aim; still(); aim = null; if (t && t.box) send(doors.includes(t) ? 'link' : 'object', { id: t.name }); else if (t && t.clip) send('meet', { target: t.n }); }
      if (out && !nearExit && inside(boxOf(out), x, y)) { nearExit = true; still(); leave(); } else if (out && !inside(boxOf(out), x, y)) nearExit = false;
    }
    const leave = async () => { if (await ask('Leave this place? The mission will fail.', 'Leave', 'Stay')) send('exit'); };
    const draw = q => { E.draw(q, clip); const all = [...foes.map(f => ({ y: f.y, f })), { y, f: null }].sort((a, b) => a.y - b.y); for (const { f } of all) { q.fillStyle = '#0004'; q.beginPath(); q.ellipse(f ? f.x : x, f ? f.y : y, f ? Math.max(18, f.w / 2) : 20, 6, 0, 0, 7); q.fill(); if (!f) { body(q, body_, x, y, flip, s.scale); continue; } q.save(); q.translate(f.x, f.y); q.scale(s.scale, s.scale); E.draw(q, f.clip); q.restore(); } };
    page.onclick = e => { if (e.target !== c && e.target !== over) return; const r = page.getBoundingClientRect(), k = 960 / r.width; walk((e.clientX - r.left) * k, (e.clientY - r.top) * k); };
    const mid = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    for (const f of foes) over.append(el('button.foe', { title: 'Attack', 'aria-label': 'Attack', onclick: () => walk(f.x + (x < f.x ? -1 : 1) * (f.w / 2 + 8), f.y, f), style: { left: f.x - f.w / 2 - 8 + 'px', top: f.y - f.h - 6 + 'px', width: f.w + 16 + 'px', height: f.h + 12 + 'px' } }, f.count > 1 ? el('span', {}, '× ' + f.count) : ''));
    for (const p of people) { const b = p.box; over.append(el('button.somebody', { title: 'Go there', 'aria-label': 'Go to somebody', onclick: () => { heard[p.name] = false; walk(...mid([b[0], b[3] - 24, b[2], b[3]]), p); }, style: { left: b[0] + 'px', top: b[1] + 'px', width: Math.max(30, b[2] - b[0]) + 'px', height: Math.max(40, b[3] - b[1]) + 'px' } }, el('span', {}, '!'))); }
    for (const p of doors) { const [X, Y] = mid(p.box), left = X < 480; over.append(el('button.door' + (left ? '.left' : ''), { title: 'Go on', 'aria-label': left ? 'Go left' : 'Go right', onclick: () => { heard[p.name] = false; walk(clamp(X, 12, 948), clamp(Y, 120, 530), p); }, style: { left: clamp(X, 34, 926) + 'px', top: clamp(Y, 130, 500) + 'px' } }, left ? '◀' : '▶')); }
    page.append(giveUp(() => send('exit')), el('p.hint-line', {}, foes.length ? 'Click an enemy to attack, or click the ground to walk.' : people.length ? 'Click the ground to walk. Look for the “!”.' : 'Click the ground to walk, or an arrow to go on.')); show(page); setScene(film(c, step, draw)); return done;
  }

  // --- the way through the forest: now and then somebody jumps out ---
  async function run(s) {
    const f = await E.load('scenes/run'), doc = new E.Clip(f, 0), c = el('canvas.back'); doc.stop('run'); const r = me('run'), head = new E.Clip(action, E.symbol(action, 'StaticFullBody')), bar = doc.find('runBar'), hold = doc.find('charMc'), hit = doc.find('ambushMc'), line = E.bounds(bar.clip); if (!s.met) ran = 0; const long = line[2] - line[0];
    // where the next one waits: somewhere in the next part of the way
    const to = s.goal ? 1 : Math.max(ran + .06, (s.met + .25 + Math.random() * .7) / (s.of + .6)), back = doc.find('bg'); if (hit) hit.clip.stop('idle'); hold.clip.inside = x => { x.save(); x.scale(-.7, .7); E.draw(x, r, { slot: ninja.slot, colours: ninja.colours }); x.restore(); }; bar.clip.inside = x => { x.save(); x.translate(line[0] + long * ran, line[1] + 6); x.scale(-.2, .2); E.draw(x, head, { slot: ninja.slot, colours: ninja.colours }); x.restore(); };
    let end, hush = 0; const done = new Promise(q => { end = q; }), page = el('div.map', {}, c, giveUp(async () => { await quit(); end({ end: 'failed', why: 'You have given up.' }); })); show(page);
    setScene(film(c, () => { doc.step(); if (hush) { if (++hush === 26) end(go('go')); return; } r.step(); ninja.step(); ran = Math.min(to, ran + .0042); if (ran >= to) { hush = s.goal ? 25 : 1; if (back && back.clip) back.clip.playing = false; if (!s.goal && hit) hit.clip.play('play'); } }, x => { x.fillStyle = '#0b1510'; x.fillRect(0, 0, 960, 550); E.draw(x, doc); })); return done;
  }

  // --- a film of the old game ---
  async function movie(s) {
    const i = E.symbol(file, s.name); if (i === undefined) return; const clip = new E.Clip(file, i), c = el('canvas.back'), p = state.player, words = { nameTxt: p.name, rankTxt: RANKS[row.exam === 0 ? 2 : row.exam === 1 ? 4 : p.rank], lbl_name: 'Name', lbl_rank: 'Rank', lbl_jounin_exam: 'Jounin Exam' }; let end, idle = 0; const done = new Promise(r => { end = r; }), skip = el('button.leave', { onclick: () => end() }, 'Skip'); show(el('div.map.dark', { onclick: e => { if (e.target === c && idle > 12) end(); } }, c, skip));
    const h = clip.find('headHolder'); let head = null; if (h || /Certificate/.test(s.name)) { head = me('stand'); }
    setScene(film(c, () => { const at = clip.frame, last = clip.frames.length - 1; if (at < last && clip.playing) clip.step(); else { idle++; for (const o of clip.list.values()) if (o.clip) o.clip.step(); if (idle === 1) skip.textContent = 'Continue'; if (idle > 24 * 6) end(); } }, x => { x.fillStyle = '#000'; x.fillRect(0, 0, 960, 550); clip.words = words; const q = clip.find('headHolder'); if (q && q.clip && head) q.clip.inside = y => { y.save(); const b = E.bounds(head), k = .62; y.scale(-k, k); y.beginPath(); y.rect(-90, b[1] - 10, 180, 150); y.clip(); E.draw(y, head, { slot: ninja.slot, colours: ninja.colours }); y.restore(); }; E.draw(x, clip); })); await done;
  }

  // --- one after the other, until the mission has ended ---
  show(el('div.map.dark', {}, el('p.loading', {}, row.name))); let a = await post('mission', { id });
  try {
    file = await E.load('mission/' + a.file);
    while (!a.end) {
      if (gone) return null; for (const t of a.info || []) toast(t); const s = a.stage;
      if (a.fight && !(a.over && s)) {
        E.music('battle'); $('#tools').replaceChildren(); const r = await battle({ ...a.fight, stage: s, over: a.over, reward: a.reward, player: a.player }, { show, setScene, place: { file, name: a.fight.scene }, speak: async (st, page) => { await talk(st, page); return go('talked'); } }); E.music('village');
        if (!r) { await quit(); return null; } a = r.next || await go('fought'); continue;
      }
      if (a.fight) { a = await go('fought'); continue; }
      if (s.kind === 'talk') { await talk(s); a = await go('talked'); }
      else if (s.kind === 'map') a = await map(s);
      else if (s.kind === 'run') a = await run(s);
      else if (s.kind === 'film') { await movie(s); a = await go('filmed'); }
      else if (s.kind === 'game') { const page = el('div.map.game'); show(page); setScene(null); const won = await games[s.game](page, { ...s, title: row.name }); a = await go(won ? 'won' : 'lost'); }
      else throw new Error('Something unknown comes next.');
    }
  } catch (e) { await quit(); throw e; }
  return result(a);

  async function result(a) {
    const won = a.end === 'done', w = a.reward || {}; if (a.player) setPlayer(a.player); let end; const done = new Promise(r => { end = r; }), ok = el('button.gold', { onclick: () => end() }, 'Continue'), lines = [['XP', w.xp], ['Gold', w.gold], ['Tokens', w.token]].filter(v => v[1]), gifts = {}; for (const g of w.gifts || []) gifts[g] = (gifts[g] || 0) + 1;
    show(el('div.map.dark', {}, el('div.result', {}, el('h2', {}, won ? 'Mission complete!' : 'Mission failed'), el('p', {}, row.name), !won && a.why ? el('p', {}, a.why) : '', lines.map(([n, v]) => el('p', {}, n + ' ', el('b', {}, '+' + nice(v)))), Object.keys(gifts).length ? el('p', {}, 'You get: ' + Object.entries(gifts).map(([g, n]) => giftName(g) + (n > 1 ? ' × ' + n : '')).join(', ')) : '', w.levels ? el('p.up', {}, `Level up! You are level ${a.player.level} now.`) : '', w.rank ? el('p.up', {}, `You are ${w.rank} now!`) : '', ok))); ok.focus(); await done; return won;
  }
}

// --- the Mission Room ---
const GROUPS = { missions: 'Missions', special: 'Special', daily: 'Daily', exams: 'Exams', sage: 'Sage', festival: 'Festivals', practice: 'Practice' };
export const closed = m => { // why a mission cannot be done now
  const p = state.player, c = state.content; if (c.settings.everythingFree) return ''; if (p.level < m.level) return `You need level ${m.level}.`; if (m.group === 'exams' && p.rank < m.rank) return `You must be ${RANKS[m.rank]} first.`;
  const n = (m.needs || []).find(id => c.missions[id] && !p.missions[id]); if (n) return 'First finish: ' + c.missions[n].name; const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(v => String(v).padStart(2, '0')).join('-'); return m.daily && (p.days || {})[m.id] === day ? 'Done for today. Come back tomorrow.' : ''; };
let last = null, picked = {};
export function room(start, practice, at = null) {
  const p = state.player, all = Object.values(state.content.missions); at = at || last || 'missions'; last = at; const tabs = el('nav.tabs', {}, Object.entries(GROUPS).map(([k, n]) => el('button' + (k === at ? '.on' : ''), { onclick: () => room(start, practice, k) }, n))); if (at === 'practice') { open('Mission Room', [tabs, practice()], { wide: true }); return; }
  const rows = all.filter(m => m.group === at).sort((a, b) => at === 'exams' ? a.exam - b.exam || a.n - b.n : a.level - b.level || a.n - b.n), info = el('div.info'), list = el('div.mission-list', {}); const s = state.content.settings;
  const pick = m => { picked[at] = m.id; for (const b of list.querySelectorAll('button')) b.classList.toggle('on', b.dataset.id === m.id); const why = closed(m), n = p.missions[m.id] || 0, xp = Math.floor(m.xp * s.xpRate / 100), gold = Math.floor(m.gold * s.goldRate / 100), full = p.level < 100 && m.xp && p.level >= (s.levelCaps ? [20, 20, 40, 40, 60, 60, 80, 80, 100, 100][p.rank] : s.maxLevel);
    info.replaceChildren(el('h3', {}, m.name), el('p.facts', {}, [m.examName, 'Level ' + m.level, m.grade && 'Grade ' + m.grade, m.daily && 'once a day', n && `done ${n} ${n === 1 ? 'time' : 'times'}`].filter(Boolean).join(' · ')), el('p', {}, m.description), el('p', {}, xp || gold ? ['Reward: ', xp ? el('b', {}, nice(xp) + ' XP ') : '', gold ? el('b.coin', {}, nice(gold) + ' gold') : ''] : at === 'exams' ? 'The last part of an exam gives you your new rank.' : ''), full ? el('p.why', {}, 'You get no XP at this level until you pass the next exam.') : '', why ? el('p.why', {}, why) : '', el('button.gold', { disabled: !!why, onclick: () => start(m.id) }, 'Start')); };
  let group = ''; for (const m of rows) { if (m.examName && m.examName !== group) list.append(el('h4', {}, group = m.examName)); const shut = closed(m); list.append(el('button' + (shut ? '.shut' : ''), { 'data-id': m.id, onclick: () => pick(m) }, el('span.lv', {}, m.level), el('b', {}, m.name), el('small', {}, p.missions[m.id] ? '✓ done' : shut ? 'closed' : 'open'))); }
  open('Mission Room', [tabs, el('div.missions', {}, list, el('div.side', {}, info))], { wide: true }); const now = rows.find(m => m.id === picked[at]) || rows.filter(m => !closed(m)).pop() || rows[0]; if (now) { pick(now); const b = list.querySelector('button.on'); if (b) b.scrollIntoView({ block: 'center' }); }
}
