// The fight on the screen. The server decides what happens and sends a list; this file shows it.
import * as E from './engine.js';
import { $, el, nice, state, post, setPlayer, toast, tell, icon, lookOf, main, getScale, DEEDS, giftName, effectText } from './core.js';
const MOVES = /^(stand|standby|run|hit|dead|dodge|block|win|charge|item|smoke|skip|attack_\w{2})$/, SCENES = { arena: 'arena_bg', battle: 'BattleBG', practice: 'practice_bg', engage: 'engage_bg', clan: 'MC_Clan_Battle_BG' };
const HOME = [250, 430], PLACES = { 1: [[700, 430]], 2: [[640, 395], [800, 455]], 3: [[600, 385], [730, 425], [850, 470]] }, wait = ms => new Promise(r => setTimeout(r, ms));
let fast = false;

// where the ninja stands in a jutsu animation: at the start, and how far forward it gets
function steps(file, id) {
  if (file.steps) return file.steps; const c = new E.Clip(file, id), xs = [], look = (clip, m, deep) => { for (const o of clip.list.values()) { const q = E.mul(m, o.m); if (o.n === 'upper_body') return q[4]; if (o.clip && deep < 4) { const v = look(o.clip, q, deep + 1); if (v !== null) return v; } } return null; };
  c.quiet = true; for (let i = 0; i < c.frames.length; i++) { const v = look(c, [1, 0, 0, 1, 0, 0], 0); if (v !== null) xs.push(v); c.step(); } return file.steps = { start: xs.length ? xs[0] : -60, far: xs.length ? Math.min(...xs) : -60 };
}

export async function battle(b, { show, setScene, only = null }) {
  const p = state.player, canvas = el('canvas.back.fight'), x = canvas.getContext('2d'), hud = el('div.hud'), floats = el('div.floats'), says = el('div.says'), bar = el('div.actions');
  if (only) b = { scene: 'practice', round: 1, over: false, fighters: [{ name: p.name, level: p.level, hp: 1, maxHp: 1, cp: 1, maxCp: 1, buffs: [], cooldown: {} }, { name: 'Training Dummy', enemy: 'enemy1', level: 1, hp: 1, maxHp: 1, cp: 1, maxCp: 1, buffs: [], cooldown: {} }] };
  show(canvas, hud, floats, says, bar, el('div.loading', {}, 'Loading…'));
  const [ninja, body, back] = await Promise.all([E.ninja(p, state.content), E.load('actions/action_base'), E.load('scenes/' + (SCENES[b.scene] ? b.scene : 'arena'))]);
  const actors = [{ x: HOME[0], y: HOME[1], home: HOME, dir: -1, dress: { slot: ninja.slot, colours: ninja.colours }, clip: new E.Clip(body, E.symbol(body, 'ActionBase')) }], places = PLACES[b.fighters.length - 1];
  await Promise.all(b.fighters.slice(1).map(async (f, i) => { const e = state.content.enemies[f.enemy], file = await E.load('enemies/' + e.asset), at = places[i]; actors[i + 1] = { x: at[0], y: at[1], home: at, dir: 1, dress: { colours: { look: lookOf(e) } }, clip: new E.Clip(file, E.symbol(file, e.clip) ?? main(file)) }; }));
  const pose = (a, label, loop = true) => a.clip.play(label, loop, MOVES) || (label !== 'standby' && a.clip.play('standby', true, MOVES)), rest = a => { if (!a.fallen) pose(a, 'standby'); }; actors.forEach(rest);

  // --- drawing: 24 pictures a second, as the animations were made ---
  let alive = true, K = 1, picture = null, cast = null, target = 1, now = b.fighters.map(f => ({ ...f, buffs: f.buffs || [] })), last = 0, due = 0;
  const paintBack = () => { const k = Math.min(2, getScale() * devicePixelRatio); canvas.width = Math.round(960 * k); canvas.height = Math.round(550 * k); K = k; picture = new OffscreenCanvas(canvas.width, canvas.height); const q = picture.getContext('2d'); q.setTransform(k, 0, 0, k, 0, 0); const clip = new E.Clip(back, E.symbol(back, SCENES[b.scene] || SCENES.arena) ?? main(back)); E.draw(q, clip); }; paintBack(); setScene(paintBack);
  const drawAll = () => {
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.drawImage(picture, 0, 0);
    const order = actors.map((a, i) => i).sort((i, j) => actors[i].y - actors[j].y);
    if (!cast && !only && !b.over && now[target] && now[target].hp > 0 && now.length > 2) { const a = actors[target]; x.setTransform(K, 0, 0, K, 0, 0); x.strokeStyle = '#ffd34d'; x.lineWidth = 3; x.beginPath(); x.ellipse(a.x, a.y + 2, 74, 15, 0, 0, 7); x.stroke(); }
    for (const i of order) { const a = actors[i]; if (a.gone || (cast && cast.who === i)) continue; x.setTransform(K * a.dir, 0, 0, K, K * a.x, K * a.y); E.draw(x, a.clip, a.dress); }
    if (cast) { x.setTransform(-K, 0, 0, K, K * cast.x, K * cast.y); E.draw(x, cast.clip, cast.dress); }
  };
  const step = () => { ninja.step(); for (const a of actors) { a.clip.step(); if (a.slide) { const s = a.slide; s.at++; const t = s.at / s.n; a.x = s.x + (s.to - s.x) * t; if (s.at >= s.n) { a.slide = null; s.end(); } } } if (cast) { cast.clip.step(); if (cast.clip.done) { const c = cast; cast = null; c.end(); } } for (const w of waits.splice(0)) if (--w.n > 0) waits.push(w); else w.end(); };
  const waits = [], frames = n => new Promise(end => waits.push({ n, end })), slide = (a, to, n) => new Promise(end => { a.slide = { x: a.x, to, n, at: 0, end }; });
  const loop = t => { if (!alive) return; if (!canvas.isConnected) { alive = false; return; } requestAnimationFrame(loop); const gap = 1000 / 24 / (fast ? 2 : 1); due += Math.min(120, t - last); last = t; if (due < gap) return; due = Math.min(due - gap, gap); step(); drawAll(); };
  last = performance.now(); requestAnimationFrame(loop); $('.loading').remove();

  // --- bars, effects and numbers ---
  const box = i => { const f = now[i]; return el('button.fighter' + (i ? '.foe' : '') + (i === target && now.length > 2 ? '.on' : '') + (f.hp <= 0 ? '.out' : ''), { disabled: !i, onclick: () => { if (now[i].hp > 0) { target = i; bars(); } } }, el('b', {}, f.name), el('span', {}, 'Lv ' + f.level), el('div.hp', {}, el('i', { style: { width: 100 * f.hp / f.maxHp + '%' } }), el('em', {}, `${nice(f.hp)} / ${nice(f.maxHp)}`)), i ? '' : el('div.cp', {}, el('i', { style: { width: 100 * f.cp / f.maxCp + '%' } }), el('em', {}, `${nice(f.cp)} / ${nice(f.maxCp)}`)), el('div.buffs', {}, f.buffs.filter(q => !q.always && DEEDS[q.kind]).map(q => el('span', { title: DEEDS[q.kind][1] }, DEEDS[q.kind][0] + ' ' + q.turns)))); };
  const bars = () => { if (!only) hud.replaceChildren(box(0), el('div.foes', {}, now.slice(1).map((f, i) => box(i + 1)))); };
  const float = (i, text, cls) => { const a = actors[i], f = el('span.' + cls, { style: { left: a.x + (Math.random() * 40 - 20) + 'px', top: a.y - 170 + 'px' } }, text); floats.append(f); setTimeout(() => f.remove(), 1300); };
  const say = text => { says.textContent = text; };

  // --- one thing after the other ---
  const once = (a, label) => { pose(a, label, false); const n = a.clip.length; return frames(n).then(() => rest(a)); };
  const front = i => i ? HOME[0] + 170 : actors[target].home[0] - 170;
  async function jutsu(j, whom) {   // resolves when it hits; .end when the animation is over
    const file = await E.load('skills/' + j.asset).catch(() => null), id = file && main(file); if (!file || !file.chars[id].f || file.chars[id].f.length < 5) return blow(0, 'attack_01', 'melee1', whom);
    const s = steps(file, id), clip = new E.Clip(file, id), goal = actors[whom || 1].home; clip.loop = false; const look = lookOf(j);
    const at = s.start > 150 ? goal[0] - 130 : /^melee/.test(j.move) && s.far < s.start - 40 ? Math.max(HOME[0] - 60, goal[0] - 130 + s.far) : HOME[0] + s.start;
    let over; const end = new Promise(r => { over = r; }); cast = { who: 0, clip, x: at, y: HOME[1], dress: { slot: ninja.slot, colours: look ? { ...ninja.colours, look } : ninja.colours, gear: ninja.colours }, end: over }; await frames(Math.max(4, Math.round(clip.length * .6))); return { end };
  }
  async function blow(i, anim, move, whom) {   // a hit with the weapon, or the move of an enemy
    const a = actors[i], near = /^melee/.test(move || ''), foe = actors[whom ?? (i ? 0 : target)]; if (near && foe !== a) { pose(a, 'run'); await slide(a, i ? foe.home[0] + 170 : foe.home[0] - 130, 7); }
    pose(a, anim, false); const n = a.clip.length; await frames(Math.max(3, Math.round(n * .55))); return { end: frames(Math.max(1, n - Math.round(n * .55))).then(async () => { if (a.fallen) return; if (near && foe !== a) { pose(a, i ? 'standby' : 'run'); await slide(a, a.home[0], 6); } rest(a); }) };
  }
  async function tellAll(list) {
    let act = null; const done = async () => { if (act) { await act.end; act = null; } };
    for (let k = 0; k < list.length; k++) {
      const h = list[k], f = now[h.to]; if (!alive) return;
      if (h.what === 'act') {
        await done(); say(`${now[h.who].name}: ${h.name}`); const next = list.slice(k + 1).find(q => ['hit', 'miss', 'act'].includes(q.what)), whom = next && next.what !== 'act' ? next.to : undefined;
        f.cp = h.cp; bars(); if (h.kind === 'jutsu') act = await jutsu(state.content.jutsu[h.jutsu], whom || target); else if (h.kind === 'attack' || h.kind === 'enemy') act = await blow(h.who, h.anim, h.move, whom); else if (h.kind === 'charge') { pose(actors[0], 'charge', false); act = { end: frames(actors[0].clip.length).then(() => rest(actors[0])) }; await frames(12); } else if (h.kind === 'run') { pose(actors[0], 'run'); await slide(actors[0], -120, 14); } continue;
      }
      if (h.what === 'end') { await done(); break; }
      if (h.what === 'skip') { await done(); say(`${now[h.who].name} cannot move.`); await frames(12); continue; }
      f.hp = h.hp; f.cp = h.cp; const a = actors[h.to];
      if (h.what === 'hit') { float(h.to, nice(h.amount) + (h.crit ? '!' : ''), h.crit ? 'crit' : 'hurt'); if (h.hp > 0 && !(cast && cast.who === h.to)) once(a, 'hit'); await frames(5); }
      else if (h.what === 'miss') { float(h.to, 'Miss', 'note'); if (!(cast && cast.who === h.to)) once(a, 'dodge'); await frames(6); }
      else if (h.what === 'tick') { if (!act) await frames(4); float(h.to, nice(h.amount), h.kind === 'poison' ? 'poison' : 'hurt'); await frames(6); }
      else if (h.what === 'heal') { float(h.to, '+' + nice(h.amount), 'heal'); await frames(4); }
      else if (h.what === 'cp') { float(h.to, (h.amount > 0 ? '+' : '') + nice(h.amount) + ' CP', 'chakra'); await frames(4); }
      else if (h.what === 'buff') { f.buffs = f.buffs.filter(q => q.always || q.kind !== h.kind).concat({ kind: h.kind, amount: h.amount, turns: h.turns }); float(h.to, (DEEDS[h.kind] || [h.kind])[0], 'note'); await frames(5); }
      else if (h.what === 'off') f.buffs = f.buffs.filter(q => q.always || q.kind !== h.kind);
      else if (h.what === 'dead') { if (cast && cast.who === h.to) await done(); a.fallen = true; pose(a, 'dead', false); const n = a.clip.length; frames(n + 6).then(() => { if (h.to) a.gone = true; }); await frames(Math.min(20, n)); }
      bars();
    }
    await done();
  }

  // --- what the player can do ---
  let busy = false, leave; const left = new Promise(r => { leave = r; });
  const act = async (action, id = '') => {
    if (busy || b.over) return; busy = true; buttons();
    try { const d = await post('act', { action, id, target }); await tellAll(d.log); b = d.battle; now = b.fighters.map(f => ({ ...f, buffs: f.buffs || [] })); if (now[target].hp <= 0) target = Math.max(1, now.findIndex((f, i) => i && f.hp > 0)); bars(); if (d.player) setPlayer(d.player); if (b.over) { tell('battle-end', b, d.reward); return finish(d.reward); } } catch (e) { toast(e.message, true); if (!alive) return; }
    busy = false; buttons();
  };
  const pay = j => Math.min(j.cp, now[0].maxCp * .6);
  function buttons() {
    const me = now[0], stuck = me.buffs.some(q => q.kind === 'stun' || q.kind === 'sleep'), sealed = me.buffs.some(q => q.kind === 'seal');
    if (stuck && !b.over) { bar.replaceChildren(el('button.gold', { disabled: busy, onclick: () => act('wait') }, 'Stunned: go on')); return; }
    bar.replaceChildren(...[['Attack', 'attack', '1'], ['Charge', 'charge', '2'], ['Dodge', 'dodge', '3']].map(([t, a, k]) => el('button', { disabled: busy, title: t + ' (' + k + ')', onclick: () => act(a) }, t)), el('div.jutsu', {}, p.equip.jutsu.map(id => state.content.jutsu[id]).filter(Boolean).map((j, i) => { const cd = me.cooldown[j.id] || 0, poor = me.cp < pay(j); return el('button.skill' + (cd ? '.cooling' : poor || sealed ? '.poor' : ''), { disabled: busy || cd > 0 || poor || sealed, title: [j.name, nice(j.damage) + ' damage, ' + nice(pay(j)) + ' chakra', ...effectText(j.effects), cd ? 'Ready in ' + cd : poor ? 'Not enough chakra' : ''].filter(Boolean).join('\n'), onclick: () => act('jutsu', j.id) }, pics[j.id] || (pics[j.id] = icon('jutsu', j)), cd ? el('i', {}, cd) : ''); })), el('button', { onclick: e => { fast = !fast; e.currentTarget.classList.toggle('on', fast); }, title: 'Twice as fast', className: fast ? 'on' : '' }, '2×'), el('button', { disabled: busy, onclick: () => act('run') }, 'Run')); tell('battle-buttons', bar, act);
  } const pics = {};
  const keys = e => { if (!alive) return removeEventListener('keydown', keys); if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const q = { 1: 'attack', 2: 'charge', 3: 'dodge' }[e.key]; if (q) act(q); }; if (!only) addEventListener('keydown', keys);
  const stop = () => { alive = false; removeEventListener('keydown', keys); E.hush(); leave(); };
  function finish(r) {
    if (b.win) pose(actors[0], 'win', false); const gifts = r.gifts || [];
    $('#page').append(el('div.result', {}, el('div', {}, el('h2', {}, b.win ? 'Victory' : b.fled ? 'You ran away' : 'Defeat'), b.win ? el('p', {}, `+${nice(r.xp)} XP, +${nice(r.gold)} gold` + (r.token ? `, +${nice(r.token)} tokens` : '')) : b.fled ? '' : el('p', {}, 'Learn stronger jutsu in the Academy or fight weaker enemies first.'), r.levels ? el('p.up', {}, `Level up! You are level ${state.player.level} now.`) : '', gifts.length ? el('p', {}, 'New: ' + gifts.map(giftName).join(', ')) : '', el('button.gold', { onclick: stop }, 'Back to the village')))); $('.result button').focus();
  }
  if (only) { const again = async () => { if (busy) return; busy = true; const h = await jutsu(only, 1); once(actors[1], 'hit'); await h.end; busy = false; }; bar.append(el('button.gold', { onclick: again }, 'Again'), el('button', { onclick: stop }, 'Back')); say(only.name); again().catch(e => toast(e.message, true)); return left; }
  bars(); buttons(); tell('battle-start', b);

  // While the player thinks, the drawings of the jutsu are made ready, so that the first use does not stutter.
  (async () => { const c = new OffscreenCanvas(canvas.width, canvas.height), q = c.getContext('2d'); for (const id of p.equip.jutsu) { const j = state.content.jutsu[id]; if (!j) continue; const f = await E.load('skills/' + j.asset).catch(() => null), n = f && main(f); if (!n || !f.chars[n].f) continue; steps(f, n); const clip = new E.Clip(f, n), look = lookOf(j); clip.quiet = true; for (let i = 0; i < clip.frames.length && alive; i++) { while (busy && alive) await wait(120); q.setTransform(-K, 0, 0, K, K * 480, K * HOME[1]); E.draw(q, clip, { slot: ninja.slot, colours: look ? { ...ninja.colours, look } : ninja.colours, gear: ninja.colours }); clip.step(); if (i % 2) await wait(12); } if (!alive) return; } })();
  return left;
}
