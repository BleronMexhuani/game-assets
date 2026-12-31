'use strict';
// Your own hairstyles and jutsu. Each is one readable file in the folder mods; delete the file and it is gone.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const DIR = process.env.MODS || path.join(__dirname, '..', 'mods'), cache = {};
const unpack = b => b.toString('latin1', 0, 3) === 'CWS' ? Buffer.concat([Buffer.from('FWS'), b.subarray(3, 8), zlib.inflateSync(b.subarray(8))]) : Buffer.from(b);
function all(kind) {
  let names = []; try { names = fs.readdirSync(path.join(DIR, kind)).filter(f => /^\d+(_[01])?\.json$/.test(f)); } catch {}
  return names.map(f => { const full = path.join(DIR, kind, f), t = fs.statSync(full).mtimeMs; if (!cache[full] || cache[full].t !== t) try { cache[full] = { t, v: JSON.parse(fs.readFileSync(full, 'utf8')) }; } catch (e) { console.log('mods: ' + f + ' cannot be read, ' + e.message); return null; } return cache[full].v; }).filter(Boolean);
}
const save = (kind, name, data, extra = {}) => { const d = path.join(DIR, kind); fs.mkdirSync(d, { recursive: true }); for (const [n, b] of Object.entries(extra)) fs.writeFileSync(path.join(d, n), b); fs.writeFileSync(path.join(d, name + '.json.tmp'), JSON.stringify(data)); fs.renameSync(path.join(d, name + '.json.tmp'), path.join(d, name + '.json')); };
// the row of a hairstyle in the list that the game asks for
const hairRows = () => all('hair').map(h => ({ id: 'hair' + h.id, name: h.name, gold: 0, token: h.token || 0, rarity: 5, swfName: h.id + '_' + h.gender, description: h.name, level: 1, premium: false, vendor: true, gender: h.gender, is_new: 1, is_limited: 0, forge_material: { material: '' }, forge_base: 0, forge_group_id: 0, relate_set: '' }));
const jutsuRows = () => all('jutsu').map(j => ({ mod: true, from: 'skill' + j.from, key: 'skill' + j.id, set: { dbid: j.id, name: j.name, swfName: 'skill_' + j.id, vendor: true, gold: 0, crystal: j.crystal, prestige: 0, pvp_point: 0, merit: 0, damage: j.damage, cp: j.cp, cooldown: j.cooldown, level: j.level || 1, premium: false, description: j.description, tooltip: j.description }, effect: j.effect || null }));
const made = {};
function hairFile(name, folder) {
  const h = all('hair').find(x => 'items/hair_' + x.id + '_' + x.gender + '.swf' === name); if (!h) return null;
  if (!made[name] || made[name].h !== h) made[name] = { h, b: require('./build.js').replaceShapes(unpack(fs.readFileSync(path.join(folder, 'items', 'hair_' + h.base + '.swf'))), h.shapes) }; return made[name].b;
}
const jutsuParts = j => ['skills/skill_' + j.from + '.swf', String(j.from), String(j.id), require('./web/paint.js').paint(j.look)];
const jutsuFile = name => { const j = all('jutsu').find(x => 'skills/skill_' + x.id + '.swf' === name); return j && { from: jutsuParts(j), of: j }; };
const jutsuIcon = id => { try { return fs.readFileSync(path.join(DIR, 'jutsu', id + '.icon')); } catch { return null; } };
module.exports = { DIR, unpack, all, save, hairRows, jutsuRows, hairFile, jutsuFile, jutsuParts, jutsuIcon };
