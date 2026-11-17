import { VARIANT, PALETTES } from './palette.js';

// Tide startup: scattered particles gather into the dot-wave mark, the crest lights,
// then the TIDE wordmark lights lamp by lamp. Every frame is a pure function of time.
const MARK = [
  [5, 22, 1.5, 'crest'], [10, 18.5, 1.9, 'crest'], [15.5, 14.5, 2.3, 'crest'], [21.5, 11.5, 2.7, 'crest'], [27, 12.5, 2.2, 'crest'], [28.5, 5.5, 1.3, 'crest'],
  [5, 28, 1.5, 'body'], [10, 25, 1.7, 'body'], [15.5, 21.5, 1.9, 'body'], [21.5, 18.5, 2.1, 'body'], [27, 19, 1.9, 'body'],
  [15.5, 28, 1.5, 'foam'], [21.5, 25.5, 1.6, 'foam'], [27, 26, 1.6, 'foam'],
];
const GLYPHS = {
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
};
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = t => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = t => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const rand = seed => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

export default function ({ root, width, height, pixelRatio }) {
  const p = PALETTES[VARIANT];
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * pixelRatio); canvas.height = Math.round(height * pixelRatio);
  canvas.style.cssText = `width:${width}px;height:${height}px;display:block`;
  root.style.background = p.bg;
  root.append(canvas);
  const ctx = canvas.getContext('2d');

  // Layout: mark on the left, wordmark to its right, the pair centred.
  const markScale = 9.5, markSize = 32 * markScale;
  const pitch = 30, letterGap = 2, cols = 4 * 5 + 3 * letterGap;
  const wordWidth = cols * pitch, gap = 84;
  const total = markSize + gap + wordWidth;
  const left = (width - total) / 2, top = (height - markSize) / 2;
  const wordLeft = left + markSize + gap, wordTop = height / 2 - 3.5 * pitch + pitch / 2;

  const lamps = [];
  'TIDE'.split('').forEach((char, index) => {
    GLYPHS[char].forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === '1') lamps.push({ x: wordLeft + (index * (5 + letterGap) + c) * pitch + pitch / 2, y: wordTop + r * pitch, letter: index, order: rand(index * 40 + r * 5 + c) });
    }));
  });
  const ambient = Array.from({ length: 220 }, (_, i) => ({ x: rand(i) * width, y: rand(i + 999) * height, r: .8 + rand(i + 77) * 1.8, drift: rand(i + 5) * 40 - 20, phase: rand(i + 13) }));

  const dot = (x, y, r, fill, glow = 0) => {
    ctx.shadowBlur = glow; ctx.shadowColor = glow ? `rgba(${p.glow},.85)` : 'transparent';
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };

  return {
    prepareFrame(time) {
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      ctx.shadowBlur = 0;
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, width, height);

      // Ambient field: a faint tide of dots that settles as the mark forms.
      const settle = ease(time / 1.2);
      for (const a of ambient) {
        const y = a.y + Math.sin(time * 1.6 + a.phase * 6.28) * 6;
        const alpha = (.12 + .2 * a.phase) * (1 - .6 * settle) * clamp(time / .12);
        dot(a.x + a.drift * (1 - settle), y, a.r, `rgba(${p.glow},${alpha.toFixed(3)})`);
      }

      // The mark: each dot flies in from the field, staggered along the wave.
      MARK.forEach(([mx, my, mr, kind], i) => {
        const start = .05 + i * .035;
        const k = easeInOut((time - start) / .7);
        const tx = left + mx * markScale, ty = top + my * markScale;
        const sx = rand(i + 300) * width, sy = rand(i + 600) * height;
        const x = sx + (tx - sx) * k, y = sy + (ty - sy) * k;
        const lit = kind === 'crest' ? clamp((time - .75 - i * .04) / .25) : 0;
        const base = kind === 'crest' ? .55 : kind === 'body' ? .5 : .25;
        const r = mr * markScale * (.45 + .55 * k);
        if (lit > 0) {
          const pulse = 1 + .12 * Math.exp(-Math.pow((time - .95 - i * .04) / .12, 2));
          dot(x, y, r * pulse, p.accent, 18 * lit);
        } else {
          dot(x, y, r, `rgba(${hexRgb(p.fg)},${(base * (.45 + .55 * clamp(k * 1.4)) * clamp(time / .12)).toFixed(3)})`);
        }
      });

      // Wordmark lamps: unlit grid first, then letters light left to right.
      for (const lamp of lamps) {
        const shown = clamp((time - .55) / .3);
        dot(lamp.x, lamp.y, pitch * .34, `rgba(${hexRgb(p.fg)},${(.08 * shown).toFixed(3)})`);
        const on = clamp((time - (1.0 + lamp.letter * .11 + lamp.order * .08)) / .08);
        if (on > 0) dot(lamp.x, lamp.y, pitch * .34, `rgba(${hexRgb(p.fg)},${(.95 * on).toFixed(3)})`, 6 * on);
      }
    },
    dispose() { canvas.remove(); },
  };
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}
