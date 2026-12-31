// What all pages of the game share: the content, the player, talking to the server, windows, pictures, and the door for your own additions.
import * as E from './engine.js';
export const $ = (s, at = document) => at.querySelector(s);
// el('button.gold', { onclick }, 'text', child, ...): makes an element. Text is always put in as text, never as HTML.
export function el(what, props = {}, ...kids) {
  const [tag, ...cls] = what.split('.'), e = document.createElement(tag || 'div'); if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) if (k === 'style') Object.assign(e.style, v); else if (k.startsWith('data-') || k.startsWith('aria-') || k === 'list') e.setAttribute(k, v); else e[k] = v;
  e.append(...kids.flat(9).filter(k => k !== null && k !== undefined && k !== false).map(k => k instanceof Node ? k : String(k))); return e;
}
export const nice = n => Math.round(n).toLocaleString('en');
export const state = { content: null, player: null, players: {} };

// --- server ---
export async function get(what) { const a = await fetch('/api/' + what); if (!a.ok) throw new Error('The game server does not answer.'); return a.json(); }
export async function post(what, body = {}) {
  let a; try { a = await fetch('/api/' + what, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Game': '1' }, body: JSON.stringify({ player: state.player ? state.player.id : '', ...body }) }); } catch { throw new Error('The game server is not running. Start the game again.'); }
  const d = await a.json().catch(() => ({ error: 'The game server gave a strange answer.' })); if (!a.ok) throw new Error(d.error || 'That did not work.'); return d;
}
export async function reload() { const [content, ownHair] = await Promise.all([get('content'), get('hair')]); content.ownHair = ownHair; state.content = content; document.title = content.settings.gameName; tell('content'); }
export function setPlayer(p) { state.player = p; state.players[p.id] = p; tell('player'); }

// --- your own additions (web/mods) listen here ---
const ears = {}; export const on = (what, f) => { (ears[what] = ears[what] || []).push(f); };
export const tell = (what, ...data) => { for (const f of ears[what] || []) try { f(...data); } catch (e) { console.error(e); toast('An addition has a mistake: ' + e.message, true); } };

// --- messages and windows ---
export function toast(text, bad = false) { const t = el('div.toast' + (bad ? '.bad' : ''), { role: 'status' }, text); $('#toasts').append(t); setTimeout(() => t.remove(), bad ? 5200 : 3000); }
export const attempt = async f => { try { return await f(); } catch (e) { toast(e.message, true); return undefined; } };
let shut = null;
export function close() { const w = $('.window'); if (w) { w.remove(); $('#shade').hidden = true; const f = shut; shut = null; if (f) f(); } }
export function open(title, body, { wide = false, closed = null, tools = [] } = {}) {
  close(); shut = closed; const w = el('section.window' + (wide ? '.wide' : ''), { role: 'dialog', 'aria-label': title }, el('header', {}, el('h2', {}, title), ...tools, el('button.x', { onclick: close, 'aria-label': 'Close' }, '✕')), el('div.body', {}, body));
  $('#shade').hidden = false; $('#stage').append(w); return w;
}
export function ask(text, yes = 'Yes', no = 'Cancel') { return new Promise(r => { const d = el('div.ask', {}, el('div', {}, el('p', {}, text), el('button.gold', { onclick: () => { d.remove(); r(true); } }, yes), el('button', { onclick: () => { d.remove(); r(false); } }, no))); $('#stage').append(d); $('button', d).focus(); }); }

// --- small pictures ---
let scale = 1; export const setScale = k => { scale = k; }; export const getScale = () => scale;
export const lookOf = j => j && j.look ? E.looks(j.look) : null;
export const main = f => { const n = f.name.split('/').pop(), id = E.symbol(f, n) ?? E.symbol(f, n.replace(/_0+/, '_')); return id !== undefined ? id : Object.values(f.symbols).sort((a, b) => ((f.chars[b] || {}).f || []).length - ((f.chars[a] || {}).f || []).length)[0]; };
// draws a clip into the middle of a canvas
export function fit(c, clip, dress = {}, room = 4) { const k = Math.min(2, scale * devicePixelRatio), w = c.clientWidth || +c.dataset.w || 48, h = c.clientHeight || +c.dataset.h || 48; c.width = w * k; c.height = h * k; const b = E.bounds(clip), z = Math.min((w - room) / (b[2] - b[0]), (h - room) / (b[3] - b[1])), x = c.getContext('2d'); x.setTransform(k * z, 0, 0, k * z, k * (w / 2 - z * (b[0] + b[2]) / 2), k * (h / 2 - z * (b[1] + b[3]) / 2)); E.draw(x, clip, dress); }
const waiting = [], seen = new IntersectionObserver(l => { for (const e of l) if (e.isIntersecting) { seen.unobserve(e.target); waiting.push(e.target); work(); } }, { rootMargin: '80px' }); let busy = 0;
async function work() { while (busy < 4 && waiting.length) { const c = waiting.shift(); busy++; c.job(c).catch(() => c.classList.add('none')).finally(() => { busy--; work(); }); } }
const picture = (job, cls = 'icon') => { const c = el('canvas.' + cls); c.job = job; seen.observe(c); return c; };
export function icon(kind, row) {
  return picture(async c => {
    if (kind === 'hair') { const f = await E.hairFile(row.id, state.content); if (!f) throw 0; const id = E.symbol(f, 'icon') ?? E.symbol(f, 'hair'); return fit(c, new E.Clip(f, id), { colours: hairColours(state.player || {}) }); }
    if (kind === 'enemies') { const f = await E.load('enemies/' + row.asset), id = E.symbol(f, 'StaticFullBody') ?? E.symbol(f, row.clip); return fit(c, new E.Clip(f, id)); }
    const f = await E.load((kind === 'jutsu' ? 'skills/' : 'items/') + (kind === 'clothes' ? E.setFile(row, (state.player || {}).gender) : row.asset)), id = E.symbol(f, 'icon'); if (id === undefined) throw 0; fit(c, new E.Clip(f, id), { colours: { look: lookOf(row) } }, 0);
  });
}
export const hairColours = p => { const a = E.flat(p.hairColor || '#2a2626'), b = E.flat(p.hairColor2 || '#4a4340'); return { skin_color: E.flat(p.skin || '#ffd0a6'), hair_color_1: a, hair_color_2: b, hair_color_3: a, hair_color_4: b }; };
// a standing ninja; try on something with `wear`
export async function doll(canvas, p, wear = {}) {
  const turn = canvas.turn = (canvas.turn || 0) + 1, q = { ...p, ...wear.look, equip: { ...p.equip, ...wear.equip } }, [n, f] = await Promise.all([E.ninja(q, state.content), E.load('actions/action_base')]); if (canvas.turn !== turn) return;
  const clip = new E.Clip(f, E.symbol(f, 'ActionBase')); clip.quiet = true; clip.play('standby'); const w = canvas.clientWidth || 220, h = canvas.clientHeight || 300, k = Math.min(2, scale * devicePixelRatio); canvas.width = w * k; canvas.height = h * k; const x = canvas.getContext('2d'); let last = 0;
  const paint = t => { if (canvas.turn !== turn || !canvas.isConnected) return; requestAnimationFrame(paint); if (t - last < 40) return; last = t; clip.step(); n.step(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, canvas.width, canvas.height); const z = k * h / 250; x.setTransform(z, 0, 0, z, canvas.width / 2 + 6 * z, canvas.height - 18 * z); E.draw(x, clip, { slot: n.slot, colours: n.colours }); }; requestAnimationFrame(paint);
}

// --- what an effect says to the player ---
export const DEEDS = { stun: ['Stunned', 'cannot move'], sleep: ['Asleep', 'cannot move'], chaos: ['Chaos', 'may hit itself'], seal: ['Sealed', 'no jutsu'], bleed: ['Bleeding', 'takes more damage'], burn: ['Burning', 'loses HP every turn'], poison: ['Poisoned', 'loses HP every turn'], noheal: ['Internal injury', 'cannot be healed'], weaken: ['Weakened', 'does less damage'], blind: ['Blinded', 'misses more often'], open: ['Slowed', 'dodges less'], regen: ['Regeneration', 'gets HP every turn'], power: ['Power', 'more damage'], guard: ['Guard', 'less damage taken'], dodge: ['Dodge', 'dodges more often'], crit: ['Critical', 'more critical hits'], aim: ['Accuracy', 'hits more often'], reflect: ['Reflect', 'throws damage back'], maxhp: ['More HP', 'higher HP'], steal: ['Drain HP', 'takes HP for itself'], heal: ['Heal', 'gets HP back'], cp: ['Chakra', 'gets chakra back'], burncp: ['Burn chakra', 'loses chakra'], dispel: ['Dispel', 'loses its good effects'], purify: ['Purify', 'loses its bad effects'], hurt: ['Extra damage', 'loses HP'], quick: ['Quicker', 'jutsu are ready sooner'], slow: ['Slower', 'jutsu are ready later'] };
export const effectText = list => (list || []).flatMap(e => ((state.content.effects[e.type] || {}).do || []).map(([d, who]) => (DEEDS[d] || [d])[0] + (who === 'self' ? ' (you)' : '') + (e.amount && !['stun', 'sleep', 'seal', 'dispel', 'purify'].includes(d) ? ' ' + e.amount : '') + (e.turns ? ', ' + e.turns + (e.turns === 1 ? ' turn' : ' turns') : '')));

// everything an addition may use
export const Game = window.Game = { state, on, get, post, reload, toast, ask, open, close, el, engine: E, setPlayer, buttons: [], addButton(name, click) { this.buttons.push({ name, click }); tell('buttons'); }, addAction(name, f) { on('battle-buttons', bar => bar.append(el('button', { onclick: f }, name))); } };
