'use strict';
// The three green Susanoos of Shisui: their colours, the parts drawn onto them and what they can do.
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hsl = (R, G, B) => { R /= 255; G /= 255; B /= 255; const M = Math.max(R, G, B), m = Math.min(R, G, B), l = (M + m) / 2, d = M - m; if (!d) return [0, 0, l];
  return [(M === R ? (G - B) / d + (G < B ? 6 : 0) : M === G ? (B - R) / d + 2 : (R - G) / d + 4) * 60, l > .5 ? d / (2 - M - m) : d / (M + m), l]; };
// colours from dark to light: [[lightness, colour], ...]
const ramp = (...stops) => { stops = stops.map(([l, c]) => [l, hex(c)]); return l => { let i = 0; while (i < stops.length - 2 && l > stops[i + 1][0]) i++; const [a, x] = stops[i], [b, y] = stops[i + 1], t = Math.max(0, Math.min(1, (l - a) / (b - a))); return x.map((v, k) => Math.round(v + (y[k] - v) * t)); }; };
// body(hue, lightness, shape) for the shapes in "ids", fire for all other warm colours; blue, brown and grey things stay as they are
const painter = (ids, body, fire) => (R, G, B, id) => { let [h, s, l] = hsl(R, G, B); if (h > 300) h -= 360; if (h < -60 || h > 75 || s < .12) return [R, G, B];
  if (ids(id)) return body(h, l, id); return s < .45 && l < .6 ? [R, G, B] : fire(h, l); };

// Shisui's eye: a wheel with four blades
const wheel = (x, y, r, fill, line, w) => { const p = (a, q) => (x + Math.cos(a) * q).toFixed(1) + ' ' + (y + Math.sin(a) * q).toFixed(1), out = [];
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 - .5; out.push([fill, line, w, `M${p(a, r * .2)}Q${p(a - .55, r * .75)} ${p(a + .35, r)}Q${p(a + .5, r * .5)} ${p(a + 1.2, r * .22)}L${p(a, r * .2)}`]); }
  return out; };
const disc = (x, y, r, fill, line, w) => { const p = (a, q) => (x + Math.cos(a) * q).toFixed(1) + ' ' + (y + Math.sin(a) * q).toFixed(1), n = 12, f = r / Math.cos(Math.PI / n); let d = 'M' + p(0, r);
  for (let k = 1; k <= n; k++) d += `Q${p((k - .5) * 2 * Math.PI / n, f)} ${p(k * 2 * Math.PI / n, r)}`; return [fill, line, w, d]; };
const ring = (x, y, r, t, fill) => { const p = (a, q) => (x + Math.cos(a) * q).toFixed(1) + ' ' + (y + Math.sin(a) * q).toFixed(1), n = 16, f = q => q / Math.cos(Math.PI / n); let d = 'M' + p(0, r);
  for (let k = 1; k <= n; k++) d += `Q${p((k - .5) * 2 * Math.PI / n, f(r))} ${p(k * 2 * Math.PI / n, r)}`; d += 'L' + p(0, r - t);
  for (let k = n - 1; k >= 0; k--) d += `Q${p((k + .5) * 2 * Math.PI / n, f(r - t))} ${p(k * 2 * Math.PI / n, r - t)}`; return [fill, null, 0, d]; };
const INK = '#02130d';

// 1. Jade skeleton: pale bones, lime horns, a burning heart behind the ribs
const bone = ramp([.05, '#06281f'], [.2, '#1d6b55'], [.38, '#8fd8bd'], [.5, '#c9f5e2'], [.65, '#f4fffa']), lime = ramp([.3, '#1f8a3a'], [.48, '#7be05a'], [.65, '#e6ffa0']);
const jade = { base: 813, icon: [76, -20, -70, 250],
  paint: painter(id => id >= 71 && id <= 79, (h, l) => h < 24 ? bone(l) : lime(l), (h, l) => h < 14 ? ramp([.2, '#0a5a3c'], [.45, '#19c27a'], [.8, '#c9ffe6'])(l) : ramp([.3, '#0f9a5a'], [.55, '#7dffb0'], [.9, '#ffffff'])(l)),
  parts: { 75: { under: [disc(125, 165, 78, '#1cff9a55'), disc(125, 165, 56, '#7dffc4aa'), ...wheel(125, 165, 50, '#ffffff', '#0b7a4c', 2)] },
    76: { under: [['#19c27acc', null, 0, 'M80 70Q90 -20 190 -70Q160 -30 180 -10Q215 -60 285 -75Q240 -30 250 5Q290 -15 330 -10Q270 25 262 65Q290 60 315 75Q250 95 215 150L120 130Q70 100 80 70'],
        ['#9dffd0cc', null, 0, 'M110 70Q125 10 175 -25Q165 10 185 30Q210 0 245 -20Q222 20 230 50Q252 45 275 48Q225 70 205 120L130 115Q100 95 110 70']],
      over: [['#f7ff9a', INK, 2, 'M80 146Q98 122 124 130Q118 152 96 158Q84 156 80 146'], disc(104, 141, 6, '#0a5a3c')] } } };

// 2. Emerald warrior: green body with gold, a samurai helmet with a gold crescent, plates on the shoulder, Shisui's eye on the chest
const skin = ramp([.04, '#01160e'], [.18, '#05432e'], [.36, '#0a8a57'], [.5, '#22c883'], [.65, '#8ff5c6']), gold = ramp([.3, '#9a6a12'], [.46, '#e0a92c'], [.55, '#f7d25a'], [.7, '#fff3b0']), mint = ramp([.1, '#04382c'], [.3, '#0b8f74'], [.47, '#45e6bd'], [.65, '#e2fff6']);
const plate = (y, w) => ['#0d6e4a', INK, 2, `M${-14 - w} ${y}Q70 ${y - 34} ${156 + w} ${y + 8}L${160 + w} ${y + 40}Q70 ${y + 4} ${-18 - w} ${y + 36}L${-14 - w} ${y}`], edge = (y, w) => ['#f0c445', INK, 1, `M${-17 - w} ${y + 28}Q70 ${y - 5} ${159 + w} ${y + 32}L${160 + w} ${y + 41}Q70 ${y + 5} ${-18 - w} ${y + 37}L${-17 - w} ${y + 28}`];
const warrior = { base: 814, icon: [76, -10, 30, 330],
  paint: painter(id => id >= 71 && id <= 79, (h, l, id) => id === 76 ? h < 14 ? skin(l) : mint(l) : h < 21 ? skin(l) : gold(l), (h, l) => h < 14 ? ramp([.2, '#045b57'], [.45, '#10b8a6'], [.8, '#c4fff4'])(l) : ramp([.3, '#0a8f86'], [.55, '#5ff5dc'], [.9, '#ffffff'])(l)),
  parts: { 71: { over: [0, 1, 2].flatMap(k => [plate(84 - 34 * k, 4 - 5 * k), edge(84 - 34 * k, 4 - 5 * k)]) },
    75: { over: [disc(106, 178, 40, '#f0c445', INK, 2), disc(106, 178, 33, '#05432e'), ...wheel(106, 178, 31, '#c9ffe9', null, 0)] },
    76: { over: [['#0d6e4a', INK, 2, 'M160 196Q205 215 222 262L196 268Q188 236 156 226L160 196'], ['#0a5539', INK, 2, 'M150 224Q190 238 200 296L172 300Q168 262 146 250L150 224'],
        ['#0d6e4a', INK, 2.5, 'M42 222Q38 128 112 118Q178 122 176 232Q150 204 108 206Q70 206 42 222'], ['#1fae74', null, 0, 'M54 196Q60 136 108 128Q76 150 72 196L54 196'],
        ['#f0c445', INK, 2, 'M36 226Q72 196 112 197Q154 198 182 234L178 246Q150 214 112 212Q72 212 40 238L36 226'],
        ['#ffe07a', INK, 2.5, 'M92 176Q30 140 26 40Q58 116 108 140Q160 112 186 22Q194 134 126 176Q108 186 92 176'], disc(109, 163, 13, '#c9ffe9', INK, 2), disc(109, 163, 6, '#0a8a57')] } } };

// 3. The perfect one: dark jade armor with gold edges, white wings and hair, a wheel of light behind it and Shisui's spiral lance
const steel = ramp([.3, '#0b5139'], [.46, '#17925f'], [.55, '#3fd092'], [.7, '#b9ffdd']), dark = ramp([.04, '#010d08'], [.2, '#04291c'], [.4, '#0b5c40'], [.55, '#1f9a6a']), feather = ramp([.05, '#0a4535'], [.2, '#3fae8a'], [.38, '#bdf5de'], [.55, '#ffffff']), pale = ramp([.2, '#0b9a64'], [.42, '#6ff0b4'], [.52, '#d9ffee'], [.7, '#ffffff']);
const HAIR = [83, 84, 85, 98, 99, 106, 107, 112, 113, 119];
const lance = (() => { const out = [], tip = [-330, 210], from = [40, 60], n = 9, dx = tip[0] - from[0], dy = tip[1] - from[1], len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len, at = (t, s) => { const w = 34 * (1 - t) ** .8 + 1; return (from[0] + dx * t + nx * w * s).toFixed(1) + ' ' + (from[1] + dy * t + ny * w * s).toFixed(1); };
  out.push(['#7dffc4', INK, 2.5, `M${at(0, 1)}Q${at(.5, 1)} ${at(1, 0)}Q${at(.5, -1)} ${at(0, -1)}L${at(0, 1)}`]);
  for (let k = 0; k < n; k++) { const a = k / n * .92, b = a + .05, c = a + .1; out.push([k & 1 ? '#0b5c40' : '#17925f', INK, 1.5, `M${at(a, 1)}Q${at(a + .02, 0)} ${at(b, -1)}L${at(c, -1)}Q${at(b + .03, 0)} ${at(b, 1)}L${at(a, 1)}`]); }
  return out; })();
const perfect = { base: 815, icon: [86, -30, 70, 280],
  paint: painter(id => id >= 71 && id <= 92 || HAIR.includes(id), (h, l, id) => HAIR.includes(id) ? pale(l) : id === 71 ? h < 24 ? feather(l) : gold(l) : h < 16 ? dark(l) : h < 40 ? steel(l) : gold(l), (h, l) => h < 14 ? ramp([.2, '#04693f'], [.45, '#0fd07a'], [.8, '#d8ffe9'])(l) : ramp([.3, '#12b86a'], [.55, '#b2ff9a'], [.9, '#ffffff'])(l)),
  parts: { 80: { under: [ring(175, 20, 300, 16, '#c9ffe9cc'), ring(175, 20, 262, 6, '#f7d25acc'), ...wheel(175, 20, 262, '#3fd09266', null, 0)], over: [disc(98, 190, 26, '#f0c445', INK, 2), disc(98, 190, 20, '#04291c'), ...wheel(98, 190, 19, '#c9ffe9', null, 0)] }, 76: { under: lance } } };
module.exports = { jade, warrior, perfect };
