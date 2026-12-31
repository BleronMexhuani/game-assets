'use strict';
// Answers for requests the game makes that the server did not know. Loaded by index.js.
module.exports = ({ chars, handlers, log, reward, give, rooms, hash }) => {
  const ok = (more) => ({ status: 1, error: null, result: 1, ...more });
  const obj = (result, more) => ({ status: 1, error: null, result, ...more });
  const add = (xp, gold) => chars.addProgress(xp, gold);
  const now = () => { const c = chars.characterById(chars.getActiveId()) || {}; return { showPopup: false, xp: c.xp || 0, gold: c.gold || 0, token: c.token || 0 }; };
  const noElements = () => { chars.setElements([0, 0, 0, 0, 0]); log('   element points reset'); return ok(); };
  // The fourth value is 0 for a win and 1 for a loss
  const eventFight = (xp, gold) => args => {
    const won = Number(args && args[3]) === 0;
    if (won) add(xp, gold);
    log('   event fight ' + (won ? 'won: +' + xp + ' xp, +' + gold + ' gold' : 'lost'));
    return obj(null, { reward_list: [], reward: won ? ['xp_' + xp, 'gold_' + gold] : [], reward_get: [], update_inventory: { add_item_id: ['item1'], ...now() } });
  };
  const text = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
  const pet = (id, change) => chars.edit(c => { const p = (c.pets || []).find(x => String(x.id) === String(id)); if (p) change(p); return p; });
  const buy = (...ids) => () => { for (const id of ids) give(id); return obj({}); };
  const mine = {
    // Element points
    'CharacterDAO.resetAPbyToken': noElements, 'CharacterDAO.saveResetAP': noElements,
    // Events: the energy is always full
    'HalloweenEvent2015.finishBattle': eventFight(60000, 80000), 'Anni7th.finishBattle': eventFight(60000, 80000),
    'Anni9th.getBattleStatus': () => obj({ energy: 50, max_energy: 50, refill_interval: 600, refill_remain: 0 }),
    'Anni9th.buyBattleEnergy': () => ok(), 'Anni9th.startBattle': () => ok(),
    'SLevelMission.getBattleStatus': () => obj({ chapter_status: 1, mission_status: 4 }, { remain_energy: 75, energy_refill_remain: 0 }),
    'SLevelMission.getChapterStatus': () => obj({ chapter_status: 1, mission_status: 4 }),
    'SLevelMission.startMission': () => ok(), 'SLevelMission.buyBigRamen': () => ok(), 'SLevelMission.useRamen': () => ok(),
    'FathersDay2015.getBattleStatus': () => obj({ is_free: 1 }),
    'MothersDay2016.getSpecialBattleStatus': () => obj({ daily_battle_data: 1 }),
    'ChildrensDay2018.getSpecialBattleStatus': () => obj({ daily_battle_data: 1 }),
    'WishingTree.claimWishingTreeReward': () => { add(20000, 50000); return obj('gold_50000', { reward: 'gold_50000', wishing_tree_time: 0, update_inventory: now() }); },
    'RouletteService.luckySpin': () => { add(0, 50000); return obj(1, { reward: ['gold_50000'], remaining_spin: 99 }); },
    'EudemonGarden.buyHuntingTime': () => ok({ get_times: 3 }),
    // Pets
    'CharacterDAO.deletePet': args => { chars.removePet(args && args[1]); return ok(); },
    'CharacterService.changePetName': args => { const n = text(args && args[2], 20); if (n) pet(args[1], p => { p.name = n; }); return ok(); },
    'PetDAO.addPetMaturityByItem': args => { const p = pet(args && args[1], x => { x.maturity = Math.min(100, (Number(x.maturity) || 0) + 10); }); return ok({ pet_maturity: p ? p.maturity : 0 }); },
    'CharacterDAO.upgradeInvSlot': () => ok(),
    // Name, hair, tokens
    'CharacterService.changeName': args => { const n = text(args && args[1], 16); if (n) chars.edit(c => { c.name = n; }); return ok(); },
    'CharacterManagement.buyHair': args => { const h = String((args && args[1]) || ''); const id = /\d+/.exec(typeof args[1] === 'string' && /hair/.test(h) ? h : String((args || []).find(x => /^hair_?\d+/.test(String(x))) || '')); if (id) give('hair_' + id[0]); return ok(); },
    // Daily gifts and mail
    'GiftService.confirmDailyItemReward': () => ok(),
    'SpecialReward.premiumDailyToken': () => ok(), 'SpecialReward.premiumClaimSkillSet': () => ok(), 'CharacterDAO.claimLevelUp': () => ok(),
    'MailService.getMail': () => ({ status: 1, error: null, result: [], now_time: Math.floor(Date.now() / 1000) }),
    'CharacterService.reviveBattleCharacter': () => ok(),
    'ReportService.pvpActionHitLog': () => ok(), 'ReportService.saveLog': () => ok(), 'ReportService.submitData': () => ok(),
    'CharacterDAO.startMission': () => ok(), 'Lvl80Exam.markRewardListRead': () => ok(),
    'CharacterDAO.updateDailyTask': () => ok(), 'CharacterService.completeDailyTask': () => ok(),
    // Packages: what is bought is kept
    'Anni9th.changeKageMission': () => obj({}), 'Anni9th.upgradeKageSkillPackacge': args => { const id = [0, 893, 913, 889, 903, 891][Number(args && args[1])]; if (id) give('skill_' + id); return obj({}); },
    'EasterEvent2017.buySkill2': buy('skill_787'), 'CharacterDAO.learnFullSkillSet': () => ok(),
  };
  // Buying with other money, forging and exchanging: the thing is really kept
  const buyItem = args => handlers['CharacterDAO.buyItem'](args);
  Object.assign(mine, {
    'CharacterDAO.buyItemWithPvpPoint': buyItem, 'CharacterDAO.buyItemWithPrestige': buyItem,
    'ItemDAO.forgeObject': args => { const id = String((args || [])[2] || ''), m = /^(wpn|set|back|acsy|skill|pet|hair|item)?_?(\d+)$/.exec(id); if (m) give((m[1] || args[1]) + '_' + m[2]); return obj(1, { materials: '', already_upgrade: 0 }); },
    'CharacterDAO.convertCrystal': args => { const n = Math.max(0, Math.floor(Number(args && args[1]) || 0)); add(0, n * 20); return ok(); },
    'CharacterService.exchangeTokenToGold': args => { const n = Math.max(0, Math.min(1e6, Math.floor(Number((args || []).find((x, i) => i && Number(x) > 0)) || 0))); add(0, n * 20); return ok(); },
    'EasterEvent2017.upgradeSkill2': buy('skill_788'),
    'Football2018.getFootballData': args => { const r = { price: 100, available_country: [], selected_combination: [], winner_1: '', winner_2: '', event_end: 1 }; return ok({ result: 1, ...r, hash: hash('1001', args[0]) }); },
    'Football2018.getFootballCardHistory': () => obj([]),
  });
  // Shisui's Susanoos from the Academy: the tokens are really taken
  const PRICE = { 967: 500, 968: 1000, 816: 2000 }, train = handlers['CharacterDAO.trainSkill'];
  handlers['CharacterDAO.trainSkill'] = args => {
    const n = String(args && args[1]).replace(/\D/g, ''), price = PRICE[n], c = chars.characterById(chars.getActiveId()) || {};
    if (!price) return train(args);
    if ((c.skills || []).map(String).includes(n)) return { status: 1, error: null, recall: 1, result: 0 };
    if ((Number(c.token) || 0) < price) return { status: 1, error: null, recall: 1, result: -1 };
    chars.edit(x => { x.token = Number(x.token) - price; }); log('   Susanoo ' + n + ' bought for ' + price + ' tokens'); return train(args);
  };
  // Boss fights: what the card promises is what is shown at the end and what is kept. The fourth value is 0 for a win.
  const pay = (args, xp, gold, things) => {
    if (Number(args && args[3]) !== 0) return reward({ reward: [], reward_get: [] });
    const c = chars.characterById(chars.getActiveId()) || {};
    things = things.map(x => x === 'set_2888' && Number(c.gender) === 1 ? 'set_2889' : x);
    add(xp, gold); for (const x of things) { try { give(x); } catch (e) { log('   !! reward ' + x + ': ' + e.message); } }
    return reward({ reward: ['xp_' + xp, 'gold_' + gold, ...things], reward_get: things });
  };
  const SPECIAL = { enemy531: [200000, 8000, 'item_1007'], enemy532: [200000, 8000, 'item_1009'] };
  handlers['EudemonGarden.finishHunting'] = args => { const r = rooms[Number(args && args[1])]; return r ? pay(args, r.xp, r.gold, r.rewards || []) : reward(); };
  handlers['ItemDAO.getBossReward'] = args => { const [xp, gold, ...things] = SPECIAL[args && args[2]] || [60000, 80000, 'item_600', 'item_604']; return pay(args, xp, gold, things); };
  for (const k in mine) if (!handlers[k]) handlers[k] = mine[k];
};
