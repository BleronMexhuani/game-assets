// New colours for a jutsu, the same in the studio and in the game. look = { mode: 'one' | 'shift', hue, sat, light }
// one: every coloured part gets the hue; shift: all hues turn by that many degrees. Greys, black and white stay.
(function (root) {
  'use strict';
  const hsl = (R, G, B) => { R /= 255; G /= 255; B /= 255; const M = Math.max(R, G, B), m = Math.min(R, G, B), l = (M + m) / 2, d = M - m; if (!d) return [0, 0, l];
    return [(M === R ? (G - B) / d + (G < B ? 6 : 0) : M === G ? (B - R) / d + 2 : (R - G) / d + 4) * 60, l > .5 ? d / (2 - M - m) : d / (M + m), l]; };
  const rgb = (h, s, l) => { const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * Math.max(0, Math.min(1, l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))))); }; return [f(0), f(8), f(4)]; };
  const paint = look => (R, G, B) => { const [h, s, l] = hsl(R, G, B); if (!look || s < .12) return [R, G, B];
    return rgb((((look.mode === 'shift' ? h + look.hue : look.hue) % 360) + 360) % 360, Math.min(1, s * look.sat), Math.min(.98, l * look.light)); };
  if (typeof module !== 'undefined') module.exports = { paint, hsl, rgb }; else root.Paint = { paint, hsl, rgb };
})(this);
