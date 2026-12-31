'use strict';
// The studio: a page of the launcher (http://127.0.0.1:8090/studio/) to look at the game's pictures and make new hairstyles and jutsu.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), mods = require('./mods.js'), { replaceShapes } = require('./build.js'), readTable = require('./table.js');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' }, WEB = path.join(__dirname, 'web');
let table = null, taken = null;
const skills = folder => table || (table = readTable(mods.unpack(fs.readFileSync(path.join(folder, 'language', 'data_library_en.swf'))), 'skill813'));
// numbers of three digits that no jutsu uses and for which the game has an icon file
function freeNumbers(folder) {
  if (!taken) { const rows = Object.values(skills(folder)); taken = new Set([816, 967, 968, ...rows.map(r => Number(r.dbid)), ...rows.map(r => Number(String(r.id).slice(5))), ...fs.readdirSync(path.join(folder, 'skills')).map(f => Number((/\d+/.exec(f) || [0])[0]))]); }
  const mine = new Set(mods.all('jutsu').map(j => j.id)), free = [];
  for (const f of fs.readdirSync(path.join(folder, 'library', 'icons'))) { const m = /^skill_icon_(\d+)-(\d+)\.swf$/.exec(f); if (m) for (let n = +m[1]; n <= +m[2]; n++) if (n > 99 && n < 1000 && !taken.has(n) && !mine.has(n)) free.push(n); }
  return free.sort((a, b) => a - b);
}
const whole = (v, min, max, what) => { const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) throw new Error(what + ' must be a whole number from ' + min + ' to ' + max); return n; };
const words = (v, max, what) => { const s = String(v || '').replace(/[\u0000-\u001f<>]/g, ' ').trim(); if (!s || s.length > max) throw new Error(what + ' is needed, up to ' + max + ' letters'); return s; };
const HAIR = f => /^\d+_[01]$/.test(f);

function saveHair(d, folder) {
  if (!HAIR(d.base) || !fs.existsSync(path.join(folder, 'items', 'hair_' + d.base + '.swf'))) throw new Error('unknown hairstyle to start from');
  if (!d.shapes || !Object.keys(d.shapes).length) throw new Error('nothing was changed yet');
  const old = d.id && mods.all('hair').find(h => h.id === Number(d.id)), id = old ? old.id : Math.max(2000, ...mods.all('hair').map(h => h.id)) + 1;
  const hair = { id, name: words(d.name, 40, 'A name'), base: d.base, gender: Number(d.base.split('_')[1]), token: 0, shapes: d.shapes };
  replaceShapes(mods.unpack(fs.readFileSync(path.join(folder, 'items', 'hair_' + d.base + '.swf'))), hair.shapes);   // fails here, not in the game
  mods.save('hair', id + '_' + hair.gender, hair); return { id, file: id + '_' + hair.gender };
}
function saveJutsu(d, folder, files) {
  const base = skills(folder)['skill' + whole(d.from, 100, 999, 'The jutsu to start from')]; if (!base || !fs.existsSync(path.join(folder, 'skills', 'skill_' + d.from + '.swf'))) throw new Error('unknown jutsu to start from');
  const old = d.id && mods.all('jutsu').find(j => j.id === Number(d.id)), id = old ? old.id : freeNumbers(folder)[0]; if (!id) throw new Error('all free jutsu numbers are used');
  const e = base.effect && base.effect.type ? { amount: whole(d.amount, 0, 1000, 'The strength of the effect'), duration: whole(d.duration, 0, 30, 'The turns of the effect') } : null, look = d.look && ['one', 'shift'].includes(d.look.mode) ? { mode: d.look.mode, hue: Number(d.look.hue) || 0, sat: Number(d.look.sat) || 1, light: Number(d.look.light) || 1 } : null;
  const j = { id, from: Number(d.from), name: words(d.name, 60, 'A name'), description: words(d.description, 400, 'A description'), damage: whole(d.damage, 0, 5000, 'Damage'), cp: whole(d.cp, 0, 10000, 'Chakra'), cooldown: whole(d.cooldown, 0, 99, 'Cooldown'), crystal: whole(d.crystal, 0, 100000, 'The price'), level: 1, effect: e, look };
  const px = Buffer.from(String(d.icon || ''), 'base64'), side = 64; if (px.length !== side * side * 4) throw new Error('the icon is missing');
  const raw = Buffer.alloc(px.length); for (let i = 0; i < px.length; i += 4) { const a = px[i + 3]; raw[i] = a; for (let k = 0; k < 3; k++) raw[i + 1 + k] = Math.round(px[i + k] * a / 255); }
  files.build(j, folder);   // fails here, not in the game
  mods.save('jutsu', String(id), j, { [id + '.icon']: Buffer.concat([Buffer.from([side, 0, side, 0]), zlib.deflateSync(raw)]) }); return { id, type: base.type };
}
function remove(kind, id) {   // put aside, not deleted
  const h = mods.all(kind).find(x => x.id === Number(id)); if (!h) throw new Error('not found'); const d = path.join(mods.DIR, kind), away = path.join(mods.DIR, 'removed'); fs.mkdirSync(away, { recursive: true });
  for (const f of fs.readdirSync(d)) if (new RegExp('^' + h.id + '(_[01])?\\.(json|icon)$').test(f)) fs.renameSync(path.join(d, f), path.join(away, kind + '-' + Date.now() + '-' + f)); return { id: h.id };
}
const read = req => new Promise((ok, no) => { const p = []; let n = 0; req.on('data', c => { n += c.length; if (n > 16e6) { no(new Error('too large')); req.destroy(); } else p.push(c); }); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(p))); } catch (e) { no(e); } }); });

// files: (name, folder) => a file made by the launcher (new gear and jutsu), or null
module.exports = async function studio(req, res, folder, files) {
  const u = new URL(req.url, 'http://x'), at = u.pathname, send = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(type === 'application/json' ? JSON.stringify(body) : body); };
  if (at === '/studio') { res.writeHead(302, { Location: '/studio/' }); return res.end(); }
  try {
    if (req.method === 'GET') {
      const f = /^\/studio\/([\w.\-]*)$/.exec(at); if (f) { const full = path.join(WEB, f[1] || 'index.html'); return fs.existsSync(full) && fs.statSync(full).isFile() ? send(200, fs.readFileSync(full), TYPES[path.extname(full)] || 'text/plain') : send(404, 'not found', 'text/plain'); }
      if (at === '/studio/api/hair') { const names = Object.fromEntries(require('../KodaAsset/server/hairdata.js').HAIR_DATA.map(h => [h.swfName, h.name])); return send(200, { mine: mods.all('hair').map(({ id, name, base, gender }) => ({ id, name, base, file: id + '_' + gender })), game: fs.readdirSync(path.join(folder, 'items')).map(f => (/^hair_(\d+_[01])\.swf$/.exec(f) || [])[1]).filter(Boolean).map(f => ({ file: f, name: names[f] || '' })) }); }
      if (at === '/studio/api/jutsu') { const have = new Set(fs.readdirSync(path.join(folder, 'skills'))); return send(200, { free: freeNumbers(folder).length, mine: mods.all('jutsu'), game: Object.values(skills(folder)).filter(s => have.has(s.swfName + '.swf')).map(s => ({ id: s.dbid, file: s.swfName, name: s.name, type: s.type, damage: s.damage, cp: s.cp, cooldown: s.cooldown, crystal: s.crystal, description: s.description, effect: s.effect && s.effect.type ? { type: s.effect.type, amount: s.effect.amount, duration: s.effect.duration } : null })) }); }
      const s = /^\/studio\/swf\/((?:items|skills|enemies|pets)\/[\w\-]+\.swf)$/.exec(at); if (s) { const own = files(s[1], folder), full = path.join(folder, s[1]); return own || fs.existsSync(full) ? send(200, own || mods.unpack(fs.readFileSync(full)), 'application/octet-stream') : send(404, 'not found', 'text/plain'); }
    } else if (req.method === 'POST' && req.headers['x-game'] === '1') {
      const d = await read(req); if (at === '/studio/api/hair') return send(200, saveHair(d, folder)); if (at === '/studio/api/jutsu') return send(200, saveJutsu(d, folder, files)); if (at === '/studio/api/remove' && ['hair', 'jutsu'].includes(d.kind)) return send(200, remove(d.kind, d.id));
    }
    send(404, { error: 'not found' });
  } catch (e) { send(400, { error: e.message }); }
};
