'use strict';
// Writes the list of the hairstyles to content/base/hair.json. All other tables are read by the server from content/rules/tables.gz (see rules.js).
const fs = require('fs'), path = require('path');
const FROM = path.join(__dirname, '../../KodaAsset/web/cdn/swf/latest/swf'), OUT = path.join(__dirname, '../content/base');
const text = s => String(s || '').replace(/<[^>]*>/g, ' ').replace(/[\r\n\t ]+/g, ' ').trim(), items = new Set(fs.readdirSync(path.join(FROM, 'items'))), there = (d, f) => items.has(f + '.swf');
const write = (n, rows) => { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, n + '.json'), '{\n' + Object.entries(rows).map(([k, v]) => JSON.stringify(k) + ': ' + JSON.stringify(v)).join(',\n') + '\n}\n'); console.log(n, Object.keys(rows).length); };
const hair = {}, mine = new Set(require('../../studio/mods.js').all('hair').map(h => h.id + '_' + h.gender)); // your own hairstyles are added by the server
 for (const h of require('../../KodaAsset/server/hairdata.js').HAIR_DATA) if (!mine.has(h.swfName) && there('items', 'hair_' + h.swfName)) hair[h.swfName] = { id: h.swfName, name: /^\d*$/.test(h.name) ? 'Style ' + h.swfName.split('_')[0] : text(h.name), gender: +h.swfName.split('_')[1], gold: 0, token: 0, shop: true, old: String(h.id).replace(/\D/g, '') }; write('hair', hair);
