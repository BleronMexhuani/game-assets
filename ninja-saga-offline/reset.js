'use strict';
const fs = require('fs'), path = require('path'), net = require('net'), rl = require('readline');
const save = path.join(process.env.GAME || path.join(__dirname, '..', 'KodaAsset'), 'server', 'characters.json'), keep = path.join(__dirname, 'backup');
const plain = j => String(j).replace(/^\D+/, '');
const unequip = (c, gone) => { if (c.equip) c.equip.jutsu = (c.equip.jutsu || []).filter(j => !gone(Number(plain(j)))); };
const DO = {
  1: ['Senjutsu (choose Toad or Snake again)', c => { c.senjutsu = []; c.senjutsuSystem = 1; c.senjutsuSS = Math.max(99999, c.senjutsuSS || 0); unequip(c, n => n >= 3000 && n < 4000); }],
  2: ['Talents (bloodline), with 99,999 points to spend', c => { c.bloodline = []; c.bloodlinePoint = Math.max(99999, c.bloodlinePoint || 0); unequip(c, n => n >= 1000 && n < 2000); }],
  3: ['Attribute points (fire, water, wind, earth, lightning)', c => { c.elements = [0, 0, 0, 0, 0]; }],
  4: ['Equipped techniques (empties the slots)', c => { if (c.equip) c.equip.jutsu = []; for (const k in c.skillProfiles || {}) c.skillProfiles[k] = []; }],
  5: ['Special Jounin class', c => { c.sjClass = 0; }],
  6: ['Refill gold', c => { c.gold = 999999999; }],
  7: ['New Year gifts: Frost Blade, Emerald Armor and Nine Tails of Ice', c => {
    const add = (bag, id) => { c[bag] = c[bag] || []; if (!c[bag].map(String).includes(id)) c[bag].unshift(id); };
    add('weapons', '1802'); add('bodysets', Number(c.gender) === 1 ? '2889' : '2888'); add('backitems', '904');
    c.gold = Math.min(999999999, (c.gold || 0) + 1000000);
  }],
  8: ['The New Year outfit is on', c => { const set = Number(c.gender) === 1 ? '2889' : '2888'; for (const [bag, id] of [['weapons', '1802'], ['bodysets', set], ['backitems', '904']]) { c[bag] = c[bag] || []; if (!c[bag].map(String).includes(id)) c[bag].unshift(id); }
    Object.assign(c.equip = c.equip || {}, { weapon: 'wpn1802', bodySet: 'set' + set, backItem: 'back904' }); }],
};
// The game lets a ninja use three of the five elements: the first three it finds among the jutsu.
// The jutsu of the other elements are put aside, not lost, so another choice brings them back.
const ELEMENTS = ['fire', 'wind', 'lightning', 'earth', 'water'];
function choose(c, wanted) {
  const type = JSON.parse(fs.readFileSync(path.join(__dirname, 'skill-types.json'), 'utf8')), of = j => String(type[plain(j)] || '').toLowerCase();
  const out = j => ELEMENTS.includes(of(j)) && !wanted.includes(of(j)), every = [...new Set([...(c.skills || []), ...(c.forgotten || [])].map(String))];
  c.forgotten = every.filter(out);
  c.skills = every.filter(j => !out(j)).sort((a, b) => wanted.includes(of(b)) - wanted.includes(of(a)));
  // Talents (1000 and up) and senjutsu (3000 and up) have an element too, but do not count: they stay equipped
  const off = j => out(j) && !(plain(j) >= 1000 && plain(j) < 4000);
  if (c.equip) c.equip.jutsu = (c.equip.jutsu || []).filter(j => !off(j));
  for (const k in c.skillProfiles || {}) c.skillProfiles[k] = c.skillProfiles[k].filter(j => !off(j));
}
// The three elements the ninja uses now: the first three it finds among the jutsu, in the order of their numbers as text
function current(c) {
  const type = JSON.parse(fs.readFileSync(path.join(__dirname, 'skill-types.json'), 'utf8')), found = [];
  for (const j of (c.skills || []).map(plain).sort()) { const e = String(type[plain(j)] || '').toLowerCase(); if (ELEMENTS.includes(e) && !found.includes(e)) found.push(e); }
  return found.slice(0, 3);
}
function apply(pick, elements) {
  const all = JSON.parse(fs.readFileSync(save, 'utf8')), last = (() => { try { return fs.readFileSync(path.join(path.dirname(save), 'active.txt'), 'utf8').trim(); } catch { return ''; } })(), c = all[last] || all[Object.keys(all)[0]];
  fs.mkdirSync(keep, { recursive: true });
  fs.copyFileSync(save, path.join(keep, 'before-reset-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json'));
  for (const p of pick) DO[p][1](c);
  // With jutsu of more than three elements the running game stops, so there are never more in the save
  choose(c, elements || current(c));
  fs.writeFileSync(save, JSON.stringify(all, null, 2));
  return pick.map(p => DO[p][0]).concat(elements ? ['Elements: ' + elements.join(', ')] : []);
}
module.exports = { DO, apply, current, ELEMENTS };
if (require.main === module) {
  const s = net.connect(8080, '127.0.0.1');
  s.on('connect', () => { console.log('Please close the game first, then start this again.'); process.exit(0); });
  s.on('error', () => {
    console.log('What do you want to reset?\n'); for (const k in DO) console.log('  ' + k + '  ' + DO[k][0]);
    const q = rl.createInterface({ input: process.stdin, output: process.stdout });
    q.question('\nType the numbers, for example 1 2, or just press Enter to cancel: ', a => {
      const pick = [...new Set((a.match(/\d+/g) || []).filter(x => DO[x]))];
      console.log(pick.length ? 'Done: ' + apply(pick).join('; ') + '\nA copy of the old save is in the backup folder.' : 'Nothing changed.'); q.close();
    });
  });
}
