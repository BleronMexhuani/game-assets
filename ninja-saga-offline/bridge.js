'use strict';
// Adds a small listener to the game, so that the page around it can open a window (openEvent) and,
// after the save has changed, put the new jutsu, gear, talents and points into the running game (refresh).
const writer = require('./abc.js');
// What can change on the character itself. The learned jutsu, talents and senjutsu come with the second answer.
const FIELDS = ['character_skill_talent', 'character_skill_unallocated', 'character_skill_resistance', 'character_skill_resistance_unallocated', 'character_strength', 'character_speed',
  'character_intelligence', 'character_stamina', 'character_chakra', 'character_fire', 'character_water', 'character_wind', 'character_earth', 'character_lightning', 'character_taijutsu',
  'character_genjutsu', 'character_summon', 'character_control', 'character_bloodline', 'character_senjutsu', 'character_senjutsu_ss', 'character_max_hp', 'character_max_cp',
  'character_equipped_weapon', 'character_equipped_trade_weapon', 'character_body_set', 'character_equipped_trade_body_set',
  'character_equipped_back_item', 'character_equipped_trade_back_item', 'character_body_parts'];
const num30 = n => { const o = []; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return o; };
let made;
function bridge() {
  if (made) return made;
  const a = writer(), { lex, get, str, loc, put, call, run } = a, main = [...lex('Central', 'ninjasaga'), ...get('main')], hero = [...main, ...call('getMainChar', 0)];
  const add = n => [...lex('ExternalInterface', 'flash.external'), ...str(n), ...loc(0), ...get(n), ...run('addCallback', 2)], key = [...lex('Account', 'ninjasaga'), ...call('getAccountSessionKey', 0)];
  const ask = (what, list, n, then) => [...main, ...get('amfClient'), ...str(what), ...list, 0x56, n, ...loc(0), ...get(then), ...run('service', 3)];
  const openEvent = [...loc(2), ...a.when([...main, ...loc(1), ...loc(2), ...run('loadPopupPanel', 2), 0x47]), ...lex('Central', 'ninjasaga'), ...get('panel'), ...call('getInstance', 0), ...loc(1), ...run('show', 1)];
  const refresh = ask('CharacterDAO.getCharacterById', [...key, ...hero, ...call('getCharacterId', 0)], 2, 'character');
  const character = [...main, ...get('dataParser'), ...loc(1), ...get('result'), 0x26, 0x26, ...call('parseRawCharacter', 3), ...put(2), ...hero, ...put(3),
    ...FIELDS.flatMap(f => [...loc(3), ...str(f), ...loc(2), ...get(f), ...run('updateData', 2)]),
    ...lex('StaticVariables', 'ninjasaga.data'), ...lex('Sha1Encrypt', 'com.utils'), ...loc(2), ...get('character_body_parts'), ...get('weapon'), ...call('encrypt', 1), 0x61, ...a.Q('weaponStr'),
    ...['skill', 'weapon', 'body_set', 'back'].flatMap(f => [...loc(3), ...str(f), ...loc(2), ...get('character_inventory'), ...get(f), ...run('setInventory', 2)]),
    ...loc(3), ...loc(2), ...get('character_skills'), ...run('setSkillList', 1),
    ...ask('CharacterDAO.getExtraData', [...main, ...loc(3), ...get('xp'), 0x70, ...call('getHash', 1), ...key, ...main, ...get('ACCESS_TOKEN'), ...str('')], 4, 'rest')];
  const rest = [...main, ...get('dataParser'), ...loc(1), ...get('result'), ...run('parseCharacterData', 1), ...main, ...run('updateMenu', 0), ...ask('CharacterDAO.getSkillProfiles', key, 1, 'sets')];
  // The jutsu sets for missions, hunting, clan and arena: the menu and the fights share one object, so its contents are replaced
  const cache = [...lex('Central', 'ninjasaga'), ...get('skillProfiles')];
  const sets = [...cache, ...a.when(['hokage', 'hunting', 'clan', 'pvp', 'pve'].flatMap(n => [...cache, ...loc(0), ...loc(1), ...get('profiles'), ...get(n), ...call('list', 1), 0x61, ...a.Q(n)])),
    // an open Jutsu, Gear or Talent menu still shows the old things: close it
    ...str('idle'), ...main, ...get('mapMenu'), ...get('currentLabel'), 0xab, ...a.unless([...main, ...get('mapMenu'), ...run('hide', 0)])];
  // "541,896" becomes ["skill541", "skill896"]
  const list = [...loc(1), ...a.when([...str('skill'), ...loc(1), ...str(','), ...call('split', 1), ...str(',skill'), ...call('join', 1), 0xa0, ...str(','), ...call('split', 1), 0x48]), 0x56, 0, 0x48];
  const place = [...main, ...call('checkGameStatus', 0), 0x70, 0x48];
  const abc = a.build({ name: 'PageBridge', space: 'offline', base: 'Object', baseSpace: '', makeOne: true, start: ['openEvent', 'refresh', 'place'].flatMap(add),
    methods: [['openEvent', 2, openEvent], ['refresh', 0, refresh], ['character', 1, character], ['rest', 1, rest], ['place', 0, place], ['sets', 1, sets], ['list', 1, list]] });
  // The blow that follows every attack of a Susanoo (see strike in new-items.js). The fight remembers a running Susanoo as
  // "Susanoo", "Susanooa" or "Susanoob" with its strength; the green ones are stronger than 60, the red ones weaker.
  const b = writer(), me = b.lex('SusanooStrike', 'offline'), math = b.lex('Math', ''), num = n => n < 128 ? [0x24, n] : [0x25, ...num30(n)];
  const mark = key => [...b.loc(1), ...b.call('getBattleBuff', 0), ...b.get(key), ...b.put(3), ...b.loc(3), ...b.when([...me, ...b.loc(3), ...b.get('amount'), ...num(60), 0xaf, 0x61, ...b.Q('green')])];
  const green = yes => [...me, ...b.get('green'), ...b.when(yes)], chance = percent => [...math, ...b.call('random', 0), ...num(100), 0xa2, ...num(percent), 0xad];
  const row = n => [...b.lex('Central', 'ninjasaga'), ...b.get('main'), ...b.get('SKILL_DATA'), ...b.get(n), 0x48], effect = (type, duration, amount) => [...b.str('type'), ...b.str(type), ...b.str('duration'), ...num(duration), ...b.str('amount'), ...num(amount), 0x55, 3, 0x48];
  const share = (who, percent) => [...math, ...b.loc(who), ...b.get('maxHP'), ...num(percent), 0xa2, ...num(100), 0xa3, ...b.call('round', 1)];
  const blow = b.build({ name: 'SusanooStrike', space: 'offline', base: 'Object', baseSpace: '', methods: [],
    // how often the target loses its good effects: the fight compares this number with 0.3
    getters: [['luck', [...green([...math, ...b.call('random', 0), ...num(3), 0xa2, ...num(5), 0xa3, 0x48]), ...math, ...b.call('random', 0), 0x48]]],
    statics: [['rowC', 1, [...mark('Susanoo'), ...green(row('skill967')), ...row('skill813')]], ['rowA', 1, [...mark('Susanooa'), ...green(row('skill968')), ...row('skill814')]], ['rowB', 1, [...mark('Susanoob'), ...green(row('skill816')), ...row('skill815')]],
      // jade: the target bleeds; emerald: heals its owner and may stun; red: burns, as before
      ['hitC', 1, [...mark('Susanoo'), ...green(effect('bleeding', 3, 20)), ...effect('pet_burn', 3, 5)]],
      ['hitA', 1, [...mark('Susanooa'), ...green([...b.loc(1), ...share(1, 5), ...b.run('updateHP', 1), ...chance(35), ...b.when(effect('stun', 2, 0)), ...effect('pet_burn', 3, 5)]), ...effect('pet_burn', 3, 5)]],
      // perfect: 10% of the target's HP instead of 5%
      ['bite', 2, [...mark('Susanoob'), ...green([...share(2, 10), 0x48]), ...share(2, 5), 0x48]]] });
  const pack = (n, code) => writer.tag(82, Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from(n + '\0'), code]));
  return made = Buffer.concat([pack('strike', blow), pack('bridge', abc)]);
}
// goes in just before the first "show frame" that follows the game's own code
module.exports = swf => {
  if (swf.toString('latin1', 0, 3) !== 'FWS') return swf;
  let i = 8 + ((5 + 4 * (swf[8] >> 3) + 7) >> 3) + 4, code = false;
  while (i < swf.length) {
    const h = swf.readUInt16LE(i), t = h >> 6; let l = h & 63, p = i + 2; if (l === 63) { l = swf.readUInt32LE(p); p += 4; }
    if (t === 82) code = true;
    if (t === 1 && code) { const add = bridge(), out = Buffer.concat([swf.subarray(0, i), add, swf.subarray(i)]); out.writeUInt32LE(out.length, 4); return out; }
    i = p + l; if (!t) break;
  }
  return swf;
};
