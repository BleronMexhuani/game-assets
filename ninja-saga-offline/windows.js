'use strict';
// Small windows of our own, for files the game asks for and does not have. They pass the question on to the page around the game.
const writer = require('./abc.js'), { tag } = writer, home = 'ninjasaga.linkage';
const known = require('./missing-windows.json');
const pack = (codes, symbols) => {
  const names = Buffer.concat(symbols.map(([id, n]) => Buffer.concat([Buffer.from([id, 0]), Buffer.from(n + '\0')])));
  const body = Buffer.concat([Buffer.from([0x08, 0x00, 0, 24, 1, 0]), tag(69, Buffer.from([8, 0, 0, 0])), tag(39, Buffer.from([1, 0, 1, 0, 0x40, 0, 0, 0])),
    ...codes.map((c, i) => tag(82, Buffer.concat([Buffer.from([0, 0, 0, 0]), Buffer.from('w' + i + '\0'), c]))), tag(76, Buffer.concat([Buffer.from([symbols.length, 0]), names])), tag(43, Buffer.from('idle\0')), Buffer.from([0x40, 0, 0, 0])]);   // the game goes to "idle" when it closes a window
  const head = Buffer.from('FWS\x0a\0\0\0\0', 'latin1'); head.writeUInt32LE(body.length + 8, 4); return Buffer.concat([head, body]);
};
const send = (a, url) => a.make('URLLoader', 'flash.net', [a.make('URLRequest', 'flash.net', [url])]);
// The Reset buttons: asks the page, and closes the window when the reset is done. The page then calls refresh (bridge.js).
function resetWindow() {
  const a = writer(), { get, str, loc, put, run, make } = a;
  const main = [...a.lex('Central', 'ninjasaga'), ...get('main')];
  const show = [...make('URLLoader', 'flash.net', []), ...put(2), ...loc(2), ...str('complete'), ...loc(0), ...get('saved'), ...run('addEventListener', 2), ...loc(2),
    ...make('URLRequest', 'flash.net', [[...str('/ask-reset?kind='), ...loc(1), 0xa0]]), ...run('load', 1)];
  const saved = [...loc(1), ...get('target'), ...get('data'), ...str('ok'), 0xab, ...a.when([   // close the menu under it: with its own hide, or (Senjutsu) the way the game does it
      ...str('hide'), ...loc(0), ...get('parent'), ...get('parent'), 0xb4, ...a.when([...loc(0), ...get('parent'), ...get('parent'), ...run('hide', 0), 0x47]),
      ...main, ...main, ...a.call('getPanel', 0), ...run('removePanel', 1), ...main, ...run('gotoMap', 0)])];
  return pack([a.build({ name: 'ResetTalent_Skill', space: home, base: 'MovieClip', baseSpace: 'flash.display', methods: [['show', 1, show], ['saved', 1, saved]] })], [[1, home + '.ResetTalent_Skill']]);
}
// Any other window that is not in the files: closes itself and says so, instead of showing something else.
function missingWindow(name) {
  if (!/^[\w]{1,60}$/.test(name)) return null;
  const codes = [], symbols = [], url = '/missing?name=' + name;
  { const a = writer(), central = n => [...a.lex('Central', 'ninjasaga'), ...a.get(n)];
    codes.push(a.build({ name: 'MissingWindow', space: 'offline', base: 'MovieClip', baseSpace: 'flash.display', methods: [
      ['show', 'any', [...send(a, a.str(url)), 0x29, 0x5d, ...a.Q('setTimeout', 'flash.utils'), ...a.loc(0), ...a.get('leave'), 0x25, 0xf4, 0x03, ...a.run('setTimeout', 2, 'flash.utils')]],   // half a second later, when the game has finished opening it
      ['leave', 'any', [...central('panel'), ...a.call('getInstance', 0), ...a.loc(0), ...a.run('hide', 1)]]] })); symbols.push([0, 'offline.MissingWindow']); }
  if (known[name]) { const a = writer();
    codes.push(a.build({ name: known[name], space: home, base: 'MovieClip', baseSpace: 'flash.display', methods: [['show', 'any', [...send(a, a.str(url)), 0x29, ...a.lex('Central', 'ninjasaga'), ...a.get('main'), ...a.run('removeEventPopupPanel', 0)]]] })); symbols.push([1, home + '.' + known[name]]); }
  return pack(codes, symbols);
}
module.exports = { resetWindow, missingWindow };
