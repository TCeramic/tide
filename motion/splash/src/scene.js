import { VARIANT, PALETTES } from './palette.js';

// Tide startup, 2.4 s. A tide of dots rolls in from the bottom; its crest lifts off and
// becomes the mark, the crest lights with a ripple, a scanline lights the TIDE lamps and
// the tagline settles under them. Every frame is a pure function of time.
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
  const fg = hexRgb(p.fg);

  // Layout: mark left, wordmark right, the pair centred a little above the middle.
  const markScale = 9.5, markSize = 32 * markScale;
  const pitch = 30, letterGap = 2, cols = 4 * 5 + 3 * letterGap;
  const wordWidth = cols * pitch, gap = 84;
  const total = markSize + gap + wordWidth;
  const left = (width - total) / 2, top = (height - markSize) / 2 - 40;
  const wordLeft = left + markSize + gap, wordTop = top + markSize / 2 - 3.5 * pitch + pitch / 2;
  const markCx = left + markSize * .55, markCy = top + markSize * .45;

  const lamps = [];
  'TIDE'.split('').forEach((char, index) => {
    GLYPHS[char].forEach((row, r) => [...row].forEach((bit, c) => {
      if (bit === '1') lamps.push({ x: wordLeft + (index * (5 + letterGap) + c) * pitch + pitch / 2, y: wordTop + r * pitch });
    }));
  });

  // The tide: a dot grid whose crest rises and rolls left to right.
  const tidePitch = 22;
  const tideCols = Math.ceil(width / tidePitch) + 1, tideRows = Math.ceil(height / tidePitch) + 1;
  const crestY = (x, time) => {
    const rise = ease(time / .75);
    const base = height * (1.04 - .4 * rise) + height * .1 * easeInOut((time - 1.3) / .9);
    const roll = Math.sin(x / width * 6.5 - time * 3.2) * 26 + Math.sin(x / width * 15 + time * 2) * 9;
    const swell = 70 * Math.exp(-Math.pow((x - markCx) / 260, 2)) * clamp(time / .8) * (1 - clamp((time - 1.1) / .6));
    return base + roll - swell;
  };

  const dot = (x, y, r, fill, glow = 0) => {
    ctx.shadowBlur = glow; ctx.shadowColor = glow ? `rgba(${p.glow},.85)` : 'transparent';
    ctx.fillStyle = fill; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  };

  return {
    prepareFrame(time) {
      ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      ctx.shadowBlur = 0;
      ctx.fillStyle = p.bg; ctx.fillRect(0, 0, width, height);

      // 1. The tide of dots.
      for (let c = 0; c < tideCols; c++) {
        const x = c * tidePitch;
        const crest = crestY(x, time);
        for (let r = Math.max(0, Math.floor(crest / tidePitch)); r < tideRows; r++) {
          const y = r * tidePitch;
          const depth = (y - crest) / 160;
          if (depth < 0) continue;
          const near = depth < .14;
          const size = near ? 3.4 : 1.4 + 2.4 * Math.min(1, depth) * (.6 + .4 * rand(c * 97 + r));
          const alpha = (near ? .9 : .16 + .18 * Math.min(1, depth)) * clamp(time / .12);
          dot(x, y, size, near ? `rgba(${p.glow},${alpha.toFixed(3)})` : `rgba(${fg},${alpha.toFixed(3)})`);
        }
      }

      // 2. The mark: its dots lift off the crest under it and fly into place.
      MARK.forEach(([mx, my, mr, kind], i) => {
        const start = .55 + i * .03;
        const k = easeInOut((time - start) / .55);
        const tx = left + mx * markScale, ty = top + my * markScale;
        const sx = left + mx * markScale * 1.6 - 60, sy = crestY(sx, start);
        if (k <= 0 && time < start) {
          // Waiting on the crest: ride the wave as a brighter dot.
          const y = crestY(sx, time);
          if (y < height) dot(sx, y, 3, `rgba(${p.glow},${(.9 * clamp(time / .3)).toFixed(3)})`, 8);
          return;
        }
        const arc = Math.sin(k * Math.PI) * -60;
        const x = sx + (tx - sx) * k, y = sy + (ty - sy) * k + arc;
        const lit = kind === 'crest' ? clamp((time - 1.12 - i * .03) / .2) : 0;
        const base = kind === 'crest' ? .55 : kind === 'body' ? .5 : .25;
        const r = mr * markScale * (.3 + .7 * k);
        if (lit > 0) dot(x, y, r * (1 + .1 * Math.exp(-Math.pow((time - 1.3) / .1, 2))), p.accent, 20 * lit);
        else dot(x, y, r, kind === 'crest' && k < 1 ? p.accent : `rgba(${fg},${(base * (.5 + .5 * k)).toFixed(3)})`);
      });

      // 3. The ripple when the crest lights.
      const ripple = clamp((time - 1.18) / .7);
      if (ripple > 0 && ripple < 1) {
        const radius = 40 + ripple * 360, count = 64;
        for (let n = 0; n < count; n++) {
          const a = n / count * Math.PI * 2;
          dot(markCx + Math.cos(a) * radius, markCy + Math.sin(a) * radius * .72, 2.4 * (1 - ripple) + .6, `rgba(${p.glow},${(.7 * (1 - ripple)).toFixed(3)})`);
        }
      }

      // 4. Wordmark: the unlit lamp grid, then a scanline lights it left to right.
      const grid = clamp((time - .7) / .3);
      const scan = wordLeft - 40 + (wordWidth + 80) * easeInOut((time - 1.2) / .45);
      for (const lamp of lamps) {
        dot(lamp.x, lamp.y, pitch * .34, `rgba(${fg},${(.08 * grid).toFixed(3)})`);
        const on = clamp((scan - lamp.x) / 50);
        if (on > 0) dot(lamp.x, lamp.y, pitch * .34, `rgba(${fg},${(.95 * on).toFixed(3)})`, 6 * on);
      }
      if (time > 1.2 && time < 1.7) {
        const fade = 1 - clamp((time - 1.62) / .08);
        ctx.shadowBlur = 0;
        ctx.fillStyle = `rgba(${p.glow},${(.55 * fade).toFixed(3)})`;
        ctx.fillRect(scan - 1.5, wordTop - pitch, 3, pitch * 8);
      }

      // 5. Tagline.
      const tag = ease((time - 1.55) / .45);
      if (tag > 0) {
        ctx.shadowBlur = 0;
        ctx.font = `500 26px "Noto Serif SC", "Source Han Serif SC", serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = `rgba(${fg},${(.78 * tag).toFixed(3)})`;
        ctx.fillText('潮汐 · 随音乐而动', wordLeft + 2, wordTop + 7 * pitch + 30 + 10 * (1 - tag));
      }
    },
    dispose() { canvas.remove(); },
  };
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}
