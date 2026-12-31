'use strict';
// The rules of the fights are the original ones: the compiled code inside the old files. This writes them where the server reads them:
//   content/rules/library.gz   the fight itself (with the changes that the old game got on its way to the page: the Susanoo blow)
//   content/rules/tables.gz    all tables: jutsu, gear, enemies, missions, talents, ...
//   content/rules/words.gz     every text of the game
// The code of single enemies and jutsu stays in their own files and is read when it is needed.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const ROOT = path.join(__dirname, '../..'), FROM = path.join(ROOT, 'KodaAsset/web/cdn/swf/latest/swf'), OUT = path.join(__dirname, '../content/rules');
const { unpack } = require('../../studio/mods.js'), items = require('../../ninja-saga-offline/new-items.js'), bridge = require('../../ninja-saga-offline/bridge.js');
const read = f => unpack(fs.readFileSync(path.join(FROM, f)));
// keeps only the code, the timelines and the names of a file
function code(swf) {
  const start = 8 + ((5 + 4 * (swf[8] >> 3) + 7) >> 3) + 4, keep = [swf.subarray(0, start)]; let i = start;
  while (i < swf.length) { const a = i, h = swf.readUInt16LE(i); let l = h & 63; i += 2; if (l === 63) { l = swf.readUInt32LE(i); i += 4; } i += l; if ([82, 76, 0].includes(h >> 6)) keep.push(swf.subarray(a, i)); if (!(h >> 6)) break; }
  return Buffer.concat(keep);
}
// "One hit kills" and "you cannot be hurt" are two shortcuts in the old code. They are taken out here; the server puts them back if that is the chosen difficulty.
const SHORTCUTS = /\xd0\x66([\s\S]{2})\xd0\x66[\s\S]{2}\x14\x09\x00\x00\xd1\x24\x00\x0c\x02\x00\x00\xd2\x48(\xd0\x66\1\xd0\x66[\s\S]{2}\x14\x17\x00\x00\xd1\x24\x00\x0c\x10\x00\x00\xd0\x60[\s\S]{7}\x4f[\s\S]{2}\x02\x24\x00\x48)/g;
function real(swf) { const found = [...swf.toString('latin1').matchAll(SHORTCUTS)]; if (found.length !== 1) throw new Error('fight shortcuts found ' + found.length + ' times'); const out = Buffer.from(swf); out.fill(2, found[0].index, found[0].index + found[0][0].length); return out; }
fs.mkdirSync(OUT, { recursive: true });
const put = (name, swf) => { const b = zlib.gzipSync(code(swf), { level: 9 }); fs.writeFileSync(path.join(OUT, name + '.gz'), b); console.log(name, (b.length / 1024).toFixed(0) + ' KB'); };
put('library', real(items.strike(bridge(read('library/code_library.swf')))));
put('network', read('library/network_library.swf'));
put('tables', items.table(read('language/data_library_en.swf')));
put('words', read('language/en.swf'));
