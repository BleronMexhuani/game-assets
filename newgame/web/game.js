// The village and its houses.
import * as E from './engine.js';
import { $, el, nice, state, get, post, reload, setPlayer, on, tell, toast, attempt, close, open, ask, setScale, getScale, icon, doll, effectText, Game } from './core.js';
import { battle } from './battle.js';
import { admin } from './admin.js';

const stage = $('#stage'); let scene = null;
function size() { const k = Math.min(innerWidth / 960, innerHeight / 550); setScale(k); stage.style.transform = `translate(${(innerWidth - 960 * k) / 2}px, ${(innerHeight - 550 * k) / 2}px) scale(${k})`; clearTimeout(size.t); size.t = setTimeout(() => scene && scene(), 150); } addEventListener('resize', size); size();
export const canvasFor = c => { const k = Math.min(2, getScale() * devicePixelRatio); c.width = Math.round(960 * k); c.height = Math.round(550 * k); return k; };
const show = (...kids) => { close(); E.hush(); $('#page').replaceChildren(...kids); };
try { Object.assign(E.options, JSON.parse(localStorage.ninjaOptions || '{}')); } catch {}

// --- choose a character ---
async function start() {
  scene = null; state.players = await get('players'); state.player = null; const list = Object.values(state.players), grid = el('div.heroes');
  for (const p of list) { const c = el('canvas'); grid.append(el('button.hero', { onclick: () => { setPlayer(p); village(); } }, c, el('b', {}, p.name), el('span', {}, 'Level ' + p.level))); requestAnimationFrame(() => doll(c, p).catch(console.warn)); }
  grid.append(el('button.hero.new', { onclick: create }, el('i', {}, '+'), el('b', {}, 'New ninja')));
  show(el('div.start', {}, el('h1', {}, state.content.settings.gameName), grid)); tools(false);
}
function create() {
  let gender = 0, hair = '01_0'; const c = el('canvas.big'), name = el('input', { maxLength: 20, placeholder: 'Name', 'aria-label': 'Name' }), hairs = el('div.hairs');
  const look = () => doll(c, { gender, hair, equip: { weapon: 'wpn1', clothes: first(), back: '' } }).catch(e => toast(e.message, true)), first = () => (Object.values(state.content.clothes).filter(x => x.gender === 2 || x.gender === gender).sort((a, b) => a.level - b.level || num(a.id) - num(b.id))[0] || {}).id;
  const fill = () => { hairs.replaceChildren(...Object.values(state.content.hair).filter(h => h.gender === gender).slice(0, 24).map((h, i) => { if (!i) hair = h.id; const b = el('button' + (i ? '' : '.on'), { title: h.name, onclick: () => { hair = h.id; for (const o of hairs.children) o.classList.toggle('on', o === b); look(); } }, icon('hair', h)); return b; })); look(); };
  const sex = [['Boy', 0], ['Girl', 1]].map(([t, g]) => el('button' + (g ? '' : '.on'), { onclick: e => { gender = g; for (const s of sex) s.classList.toggle('on', s === e.currentTarget); fill(); } }, t));
  open('New ninja', el('div.create', {}, c, el('div', {}, name, el('div.row', {}, sex), hairs, el('button.gold', { onclick: () => attempt(async () => { setPlayer(await post('create', { name: name.value, gender, hair })); village(); }) }, 'Begin')))); fill(); name.focus();
}
const num = id => +String(id).replace(/^\D+/, '') || 0;

// --- the village ---
const HIDE = /^(woodMC|lockMc|newMc|saleMc|ComingMc|seasonMC|txt|doubleXP.*|HuntingPassportMc|highlightMc|missionBtn2|clickMask|.*Menu)$/i;
const HOUSES = [['Mission Room', 40, 214, 175, 170, () => fights(false)], ['Hunting House', 235, 330, 160, 90, () => fights(true)], ['My Ninja', 235, 95, 110, 170, () => bag()], ['Academy', 345, 135, 145, 125, () => shop('jutsu')], ['Shop', 492, 150, 115, 110, () => shop('weapons')], ['Style Shop', 632, 170, 125, 130, () => shop('hair')], ['Arena', 420, 270, 230, 130, () => arena()], ['Events', 615, 45, 110, 115, () => events()]];
function village() {
  const c = el('canvas.back'), sign = HOUSES.map(([n, x, y, w, h, go]) => el('button.house', { onclick: go, style: { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' } }, el('span', {}, n)));
  show(c, ...sign, bar()); tools(true); E.music('village');
  scene = () => attempt(async () => { const f = await E.load('maps/map_1'), k = canvasFor(c), x = c.getContext('2d'), clip = new E.Clip(f, f.symbols.main); x.setTransform(k, 0, 0, k, 0, 0); E.draw(x, clip, { slot: n => HIDE.test(n) ? null : undefined }); c.classList.add('ready'); }); scene(); tell('village');
}
export { village };
function bar() {
  const p = state.player, need = need_(p.level); return el('div.bar', {}, el('b', {}, p.name), el('span', {}, 'Level ' + p.level), el('div.xp', { title: nice(p.xp) + ' of ' + nice(need) + ' XP' }, el('i', { style: { width: Math.min(100, 100 * p.xp / need) + '%' } })), el('span.coin', {}, nice(p.gold) + ' gold'), el('span.gem', {}, nice(p.token) + ' tokens'));
}
const need_ = l => { const s = state.content.settings; return Math.round(s.xpBase * l ** s.xpPower); };
on('player', () => { const b = $('.bar'); if (b) b.replaceWith(bar()); });
function tools(inside) {
  $('#tools').replaceChildren(...(inside ? Game.buttons.map(b => el('button', { onclick: () => b.click() }, b.name)) : []), inside ? el('button', { onclick: start }, 'Characters') : '', el('button', { onclick: options }, 'Options'), el('button.gold', { onclick: () => admin(), title: 'F2' }, 'Admin'));
}
on('buttons', () => { if (state.player && $('.house')) tools(true); });
addEventListener('keydown', e => { if (e.key === 'Escape') close(); if (e.key === 'F2') { e.preventDefault(); if ($('.fight')) toast('Finish the fight first.', true); else admin(); } });
function options() {
  const keep = () => { localStorage.ninjaOptions = JSON.stringify(E.options); }, box = (k, t, f) => el('label.check', {}, el('input', { type: 'checkbox', checked: E.options[k], onchange: e => { E.options[k] = e.target.checked; keep(); if (f) f(); } }), t);
  open('Options', el('div.form', {}, box('sound', 'Sounds'), box('music', 'Music', () => E.options.music ? E.music(state.player ? 'village' : null) : E.music(null)), el('label', {}, 'Volume', el('input', { type: 'range', min: 0, max: 1, step: .05, value: E.options.volume, oninput: e => { E.options.volume = +e.target.value; keep(); } })), box('glow', 'Shadows and glow (off is faster)', () => scene && scene())));
}

// --- lists with search and pages ---
export function pages(rows, card, { per = 12, find = r => r.name + ' ' + r.id, extra = [], cls = 'cards', empty = 'Nothing here.' } = {}) {
  let n = 0, words = ''; const q = el('input', { type: 'search', placeholder: 'Search', 'aria-label': 'Search', oninput: () => { words = q.value.toLowerCase(); n = 0; draw(); } }), grid = el('div.' + cls), foot = el('div.pages');
  const draw = () => { const all = (typeof rows === 'function' ? rows() : rows).filter(r => !words || find(r).toLowerCase().includes(words)), last = Math.max(0, Math.ceil(all.length / per) - 1); n = Math.min(n, last); grid.replaceChildren(...(all.length ? all.slice(n * per, n * per + per).map(card) : [el('p.empty', {}, empty)])); foot.replaceChildren(el('button', { disabled: !n, onclick: () => { n--; draw(); } }, 'Back'), el('span', {}, `${n + 1} of ${last + 1}`), el('button', { disabled: n >= last, onclick: () => { n++; draw(); } }, 'Next')); };
  const box = el('div.list', {}, el('div.row', {}, q, ...extra), grid, foot); box.draw = draw; draw(); return box;
}
const KINDS = { jutsu: 'Jutsu', weapons: 'Weapons', clothes: 'Clothes', backs: 'Back items', hair: 'Hair' };
const fits = (kind, r) => !['clothes', 'hair'].includes(kind) || r.gender === 2 || r.gender === state.player.gender;
const has = (kind, id) => (state.player.owned[kind] || []).includes(id);
const wearing = (kind, id) => { const p = state.player; return kind === 'hair' ? p.hair === id : kind === 'jutsu' ? p.equip.jutsu.includes(id) : p.equip[{ weapons: 'weapon', clothes: 'clothes', backs: 'back' }[kind]] === id; };
const facts = (kind, r) => [kind !== 'hair' && 'Level ' + r.level, r.damage ? nice(r.damage) + ' damage' : '', r.cp ? nice(r.cp) + ' chakra' : '', kind === 'jutsu' && 'ready again after ' + r.cooldown + (r.cooldown === 1 ? ' turn' : ' turns')].filter(Boolean).join(' · ');
const price = r => r.gold || r.token ? [r.gold ? el('span.coin', {}, nice(r.gold) + ' gold') : '', r.token ? el('span.gem', {}, nice(r.token) + ' tokens') : ''] : [el('span', {}, 'Free')];

function shelf(kind, mine) {   // the shop (mine = false) or what you own
  let picked = null, type = ''; const c = el('canvas.big'), info = el('div.info'), free = state.content.settings.everythingFree;
  const rows = () => Object.values(state.content[kind]).filter(r => fits(kind, r) && (!type || r.type === type) && (mine ? has(kind, r.id) : (r.shop || free))).sort((a, b) => (mine ? wearing(kind, b.id) - wearing(kind, a.id) : 0) || (a.level || 0) - (b.level || 0) || (a.gold || 0) - (b.gold || 0) || num(a.id) - num(b.id));
  const card = r => el('button.card' + (picked && picked.id === r.id ? '.on' : '') + (wearing(kind, r.id) ? '.worn' : ''), { title: r.name, onclick: () => { picked = r; pick(); list.draw(); } }, icon(kind, r), el('b', {}, r.name), el('span', {}, wearing(kind, r.id) ? 'In use' : has(kind, r.id) ? 'Yours' : kind === 'hair' ? 'Free' : 'Level ' + r.level));
  const type_ = kind === 'jutsu' ? [el('select', { 'aria-label': 'Kind', onchange: e => { type = e.target.value; list.draw(); } }, el('option', { value: '' }, 'All kinds'), ...[...new Set(Object.values(state.content.jutsu).map(j => j.type))].sort().map(t => el('option', { value: t }, t[0].toUpperCase() + t.slice(1))))] : [];
  const list = pages(rows, card, { extra: type_, empty: mine ? 'You have none yet.' : 'Nothing for sale.' });
  const act = (what, id = picked.id) => attempt(async () => { setPlayer(await post(what, { kind, id })); pick(); list.draw(); if (what === 'buy') toast(picked.name + ' is yours.'); });
  const pick = () => {
    const p = state.player, r = picked, wear = !r ? {} : kind === 'hair' ? { look: { hair: r.id } } : kind === 'jutsu' ? {} : { equip: { [{ weapons: 'weapon', clothes: 'clothes', backs: 'back' }[kind]]: r.id } }; doll(c, p, wear).catch(e => toast(e.message, true));
    if (!r) { info.replaceChildren(el('p.empty', {}, 'Choose something to see it.')); return; } const own = has(kind, r.id), worn = wearing(kind, r.id), buttons = [];
    if (own) buttons.push(kind === 'jutsu' ? el('button.gold', { onclick: () => act('wear') }, worn ? 'Take off' : 'Use in fights') : !worn ? el('button.gold', { onclick: () => act('wear') }, 'Wear') : kind === 'backs' ? el('button', { onclick: () => act('wear', '') }, 'Take off') : el('span.tag', {}, 'You wear this')); else buttons.push(el('button.gold', { onclick: () => act('buy') }, 'Buy'), el('span.price', {}, free ? 'Free' : price(r)));
    if (kind === 'jutsu') buttons.push(el('button', { onclick: () => watch(r) }, 'Watch'));
    const fx = effectText(r.effects); info.replaceChildren(el('h3', {}, r.name), el('p.facts', {}, facts(kind, r)), r.description ? el('p', {}, r.description) : '', fx.length ? el('ul', {}, fx.map(t => el('li', {}, t))) : '', el('div.row', {}, buttons));
  };
  const box = el('div.shelf', {}, list, el('div.side', {}, c, info)); requestAnimationFrame(pick); return box;
}
const tabs = (kinds, kind, go) => el('nav.tabs', {}, kinds.map(k => el('button' + (k === kind ? '.on' : ''), { onclick: () => go(k) }, KINDS[k])));
const shops = { jutsu: ['Academy', ['jutsu']], weapons: ['Shop', ['weapons', 'clothes', 'backs']], hair: ['Style Shop', ['hair']] }; shops.clothes = shops.backs = shops.weapons;
function shop(kind) { const [title, kinds] = shops[kind]; open(title, [kinds.length > 1 ? tabs(kinds, kind, shop) : kind === 'hair' ? colours() : '', shelf(kind, false)], { wide: true }); }
function bag(kind = 'jutsu') { open('My Ninja', [tabs(Object.keys(KINDS), kind, bag), kind === 'jutsu' ? ready() : '', shelf(kind, true)], { wide: true }); }
function ready() { const box = el('div.ready'), draw = () => { const p = state.player, n = state.content.settings.jutsuSlots; box.replaceChildren(el('span', {}, `Ready for fights: ${p.equip.jutsu.length} of ${n}`), ...p.equip.jutsu.map(id => state.content.jutsu[id]).filter(Boolean).map(j => el('button', { title: 'Take off ' + j.name, onclick: () => attempt(async () => { setPlayer(await post('wear', { kind: 'jutsu', id: j.id })); bag('jutsu'); }) }, icon('jutsu', j)))); }; draw(); on('player', () => box.isConnected && draw()); return box; }
function colours() {
  const p = state.player, v = [p.hairColor, p.hairColor2, p.skin], names = ['Hair', 'Hair shade', 'Skin']; const save = () => attempt(async () => { setPlayer(await post('colours', { colours: v })); const c = $('.side canvas'); if (c) doll(c, state.player); });
  return el('div.row.colours', {}, names.map((n, i) => el('label', {}, n, el('input', { type: 'color', value: v[i], onchange: e => { v[i] = e.target.value; save(); } }))));
}

// --- fights ---
const SCENES = { arena: 'Arena', battle: 'Dark forest', practice: 'Practice ground', engage: 'Old gate', clan: 'Clan field' };
async function fight(body) { await attempt(async () => { const b = await post('fight', body); close(); scene = null; $('#tools').replaceChildren(); E.music('battle'); await battle(b, { show, setScene: f => { scene = f; } }); if (body.event) { village(); events(); } else village(); }); }
const enemyCard = (e, go, extra = '') => el('button.card.enemy', { title: e.name, onclick: () => go(e) }, icon('enemies', e), el('b', {}, e.name), el('span', {}, 'Level ' + e.level + (extra ? ' · ' + extra : '')));
function fights(boss) {
  const all = Object.values(state.content.enemies).filter(e => !!e.boss === boss).sort((a, b) => a.level - b.level || num(a.id) - num(b.id)), p = state.player, near = all.filter(e => Math.abs(e.level - p.level) <= 5); let only = near.length > 0;
  const list = pages(() => only ? near : all, e => enemyCard(e, x => meet(x, boss ? 'battle' : 'practice'), p.wins[e.id] ? 'won ' + p.wins[e.id] + ' times' : ''), { per: 10, extra: [el('label.check', {}, el('input', { type: 'checkbox', checked: only, onchange: e => { only = e.target.checked; list.draw(); } }), 'Only near my level')], cls: 'cards.five' });
  open(boss ? 'Hunting House' : 'Mission Room', list, { wide: true });
}
const meet = async (e, scene) => { const s = state.content.settings; if (await ask(`${e.name}, level ${e.level}, ${nice(e.hp * s.enemyHp / 100)} HP. Winning brings ${nice(e.xp * s.xpRate / 100)} XP and ${nice(e.gold * s.goldRate / 100)} gold.`, 'Fight')) fight({ enemies: [e.id], scene }); };
function arena() {
  const team = [], row = el('div.team'), all = Object.values(state.content.enemies).sort((a, b) => a.level - b.level || num(a.id) - num(b.id)), place = el('select', { 'aria-label': 'Place' }, Object.entries(SCENES).map(([k, n]) => el('option', { value: k }, n)));
  const draw = () => row.replaceChildren(el('span', {}, team.length ? '' : 'Choose one to three enemies.'), ...team.map((e, i) => el('button', { title: 'Remove ' + e.name, onclick: () => { team.splice(i, 1); draw(); } }, e.name + ' ✕')), place, el('button.gold', { disabled: !team.length, onclick: () => fight({ enemies: team.map(e => e.id), scene: place.value }) }, 'Fight')); draw();
  open('Arena', [row, pages(all, e => enemyCard(e, x => { if (team.length < 3) { team.push(x); draw(); } else toast('Three enemies at most.', true); }), { per: 10, cls: 'cards.five' })], { wide: true });
}
export const openNow = e => { const d = new Date(), day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(v => String(v).padStart(2, '0')).join('-'); return e.on && (!e.from || day >= e.from) && (!e.until || day <= e.until); };
function events() {
  const p = state.player, list = Object.values(state.content.events).filter(openNow);
  open('Events', el('div.events', {}, list.length ? list.map(e => { const n = p.events[e.id] || 0, done = n >= e.fights.length, next = state.content.enemies[e.fights[n]]; return el('article', {}, el('h3', {}, e.name), el('p', {}, e.text || ''), el('p.facts', {}, `${Math.min(n, e.fights.length)} of ${e.fights.length} fights won` + (done ? '' : next ? `. Next: ${next.name}, level ${next.level}` : '')), el('p.facts', {}, 'Reward: ' + [e.xp && nice(e.xp) + ' XP', e.gold && nice(e.gold) + ' gold', e.token && nice(e.token) + ' tokens', ...(e.gifts || []).map(giftName)].filter(Boolean).join(', ')), done ? el('span.tag', {}, 'Finished') : el('button.gold', { onclick: () => fight({ event: e.id }) }, 'Fight')); }) : el('p.empty', {}, 'No event is open now. The administrator can make one: Admin, Events.')), { wide: true });
}
export const giftName = g => { const [k, id] = g.split('/'), r = (state.content[k] || {})[id]; return r ? r.name : g; };

// a jutsu on its own, before you buy it
async function watch(j) { await attempt(async () => { close(); scene = null; $('#tools').replaceChildren(); await battle(null, { show, setScene: f => { scene = f; }, only: j }); village(); shop('jutsu'); }); }

(async () => { try { await reload(); for (const f of await get('mods')) await import('./mods/' + f).catch(e => { console.error(e); toast(`The addition ${f} has a mistake: ${e.message}`, true); }); tell('start'); await start(); } catch (e) { console.error(e); show(el('p.empty', {}, 'The game cannot start: ' + e.message)); } })();
