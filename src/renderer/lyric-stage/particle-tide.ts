import { toLumiLines } from "./lines";
import type { LumiLine } from "./engine";
import type { LyricStageErrorHandler, LyricStageHandle, LyricStageState } from "./index";
import { sampleAudioReactivity } from "../audio-reactivity";
import { isRenderingActive } from "../render-activity";

const GRID = 40;
const SERIF = "'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', 'STSong', serif";

const channels = (value: string, fallback: [number, number, number]): [number, number, number] => {
  const match = /^#([\da-f]{6})$/i.exec(value.trim());
  if (!match) return fallback;
  const n = Number.parseInt(match[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const rgba = (rgb: [number, number, number], alpha: number) => `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
const hash = (i: number, j: number) => { const x = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453; return x - Math.floor(x); };

interface CoverDot { x: number; y: number; size: number; color: string; seed: number }

/**
 * 粒子潮: the cover becomes a dot halftone whose right edge comes loose and drifts toward the
 * lyric, over a tide of dots that rises with the music. The current line is set large in
 * serif and fills in the accent colour as it is sung. Every frame derives from audio time.
 */
export function mountParticleTideStage(parent: HTMLElement, initial: LyricStageState, onError?: LyricStageErrorHandler): LyricStageHandle {
  const host = document.createElement("div");
  host.className = "tide-lyric-stage-host";
  host.dataset.pack = "particle-tide";
  host.setAttribute("aria-hidden", "true");
  const canvas = document.createElement("canvas");
  canvas.className = "tide-lyric-stage-canvas";
  host.append(canvas);
  parent.prepend(host);
  const context = canvas.getContext("2d", { alpha: true });
  let state = initial;
  let visible = true;
  let destroyed = false;
  let lines: LumiLine[] = [];
  let inputs: unknown[] = [];
  let lastRender = 0;
  let coverBlob: Blob | null = null;
  let coverDots: CoverDot[] = [];
  let coverToken = 0;

  /** Sample the cover into a GRID×GRID dot halftone (size from luminance, colour from the pixel). */
  const loadCover = (blob: Blob | null) => {
    coverBlob = blob;
    const token = ++coverToken;
    if (!blob || typeof createImageBitmap !== "function") { coverDots = fallbackDots(); return; }
    void createImageBitmap(blob).then((bitmap) => {
      if (token !== coverToken || destroyed) { bitmap.close(); return; }
      const sample = document.createElement("canvas");
      sample.width = GRID; sample.height = GRID;
      const sampleContext = sample.getContext("2d", { willReadFrequently: true });
      if (!sampleContext) { bitmap.close(); return; }
      sampleContext.drawImage(bitmap, 0, 0, GRID, GRID);
      bitmap.close();
      const pixels = sampleContext.getImageData(0, 0, GRID, GRID).data;
      const dots: CoverDot[] = [];
      for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
        const k = (j * GRID + i) * 4;
        const r = pixels[k]!, g = pixels[k + 1]!, b = pixels[k + 2]!;
        const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
        dots.push({ x: (i + 0.5) / GRID, y: (j + 0.5) / GRID, size: 0.42 + 0.5 * Math.sqrt(luminance), color: `rgb(${r}, ${g}, ${b})`, seed: hash(i, j) });
      }
      coverDots = dots;
      safeRender(true);
    }).catch(() => { if (token === coverToken) coverDots = fallbackDots(); });
  };
  const fallbackDots = (): CoverDot[] => {
    const accent = state.theme.accentColor;
    const dots: CoverDot[] = [];
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const x = (i + 0.5) / GRID, y = (j + 0.5) / GRID;
      const v = Math.max(0, 1 - Math.hypot(x - 0.6, y - 0.38) * 3.2) + (y > 0.62 ? 0.35 + 0.3 * Math.sin(y * 40) : 0.12);
      dots.push({ x, y, size: 0.35 + 0.55 * Math.min(1, v), color: v > 0.7 ? accent : state.theme.secondaryColor || accent, seed: hash(i, j) });
    }
    return dots;
  };

  const render = (force = false) => {
    if (destroyed || !visible || !context) return;
    const next = [state.trackId, state.yrc, state.original, state.translation, state.romanization, state.durationMs];
    if (next.some((value, index) => value !== inputs[index])) { inputs = next; lines = toLumiLines(state, state.durationMs); }
    if (state.coverBlob !== coverBlob) loadCover(state.coverBlob);
    const now = performance.now();
    const frame = 1000 / (state.performance === "smooth" ? 30 : state.performance === "balanced" ? 45 : 60);
    if (!force && now - lastRender < frame) return;

    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(320, rect.width || window.innerWidth), height = Math.max(240, rect.height || window.innerHeight);
    const pw = Math.round(width * dpr), ph = Math.round(height * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, width, height);

    const theme = state.theme;
    const ink = channels(theme.primaryColor, [236, 231, 221]);
    const accent = channels(theme.accentColor, [255, 106, 43]);
    const time = Math.max(0, state.positionMs) / 1000;
    const { bass, beat } = sampleAudioReactivity(now);
    const swell = state.playing ? 0.35 + 0.65 * bass : 0.2;
    const portrait = height > width * 1.1;

    // Tide field along the bottom: a dot crest that rises with the bass.
    const pitch = Math.max(12, Math.round(Math.min(width, height) / 48));
    const cols = Math.ceil(width / pitch) + 1, rows = Math.ceil(height / pitch);
    for (let c = 0; c < cols; c++) {
      const x = c * pitch, u = x / width;
      const crest = height * (0.82 - 0.06 * swell) + Math.sin(u * 7 + time * 0.9) * height * 0.025 + Math.sin(u * 17 - time * 1.7) * height * 0.01;
      for (let r = Math.floor(crest / pitch); r < rows; r++) {
        const y = r * pitch, depth = (y - crest) / (height * 0.2);
        const near = depth < 0.12;
        const size = near ? 2.2 + 1.6 * beat : 1.2 + 2.2 * Math.min(1, depth) * (0.6 + 0.4 * hash(c, r));
        context.fillStyle = near ? rgba(accent, 0.55 + 0.4 * swell) : rgba(ink, 0.08 + 0.1 * Math.min(1, depth));
        context.beginPath(); context.arc(x, y, size, 0, Math.PI * 2); context.fill();
      }
    }

    // Cover halftone, dissolving to the right toward the lyric.
    const size = portrait ? Math.min(width * 0.72, height * 0.36) : Math.min(height * 0.56, width * 0.34);
    const coverX = portrait ? (width - size) / 2 : width * 0.08, coverY = portrait ? height * 0.1 : (height - size) / 2 - height * 0.03;
    const cell = size / GRID;
    if (!coverDots.length) coverDots = fallbackDots();
    for (const dot of coverDots) {
      const loose = portrait ? 0 : Math.max(0, dot.x - 0.6) / 0.4;
      const flow = (time * 0.18 + dot.seed) % 1;
      const drift = loose * loose * (60 + 260 * dot.seed) * (0.4 + 0.6 * flow) * (1 + 0.4 * beat);
      const lift = loose * Math.sin(dot.seed * 20 + time * 1.2) * 26;
      const alpha = 1 - 0.8 * loose * flow;
      if (alpha <= 0.02) continue;
      context.globalAlpha = alpha;
      context.fillStyle = dot.color;
      context.beginPath();
      context.arc(coverX + dot.x * size + drift, coverY + dot.y * size + lift, cell * 0.5 * dot.size * (1 + 0.15 * beat * loose), 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;

    // Lyrics: the current line large, neighbours faint, filled as it is sung.
    let active = -1;
    for (let i = 0; i < lines.length; i++) { if (lines[i]!.startTime <= time) active = i; else break; }
    const line = lines[Math.max(0, active)];
    const textLeft = portrait ? width * 0.08 : coverX + size + width * 0.06;
    const textWidth = portrait ? width * 0.84 : width - textLeft - width * 0.06;
    const centreY = portrait ? height * 0.62 : height * 0.48;
    const big = Math.max(26, Math.min(portrait ? width * 0.085 : width * 0.045, 72) * (state.lyricsScale ?? 1));
    context.textBaseline = "middle";
    context.textAlign = "left";
    const wrap = (text: string, font: string, max: number): string[] => {
      context.font = font;
      const out: string[] = []; let row = "";
      for (const char of Array.from(text)) {
        if (row && context.measureText(row + char).width > max) { out.push(row); row = ""; }
        row += char;
      }
      if (row) out.push(row);
      return out.slice(0, 3);
    };
    const neighbour = (index: number, y: number, alpha: number) => {
      const text = lines[index]?.fullText;
      if (!text) return;
      context.font = `500 ${Math.round(big * 0.42)}px ${SERIF}`;
      context.fillStyle = rgba(ink, alpha);
      context.fillText(wrap(text, context.font, textWidth)[0] ?? "", textLeft, y);
    };
    if (line) {
      const font = `900 ${Math.round(big)}px ${SERIF}`;
      const rowsText = wrap(line.fullText, font, textWidth);
      const leading = big * 1.18;
      const top = centreY - (rowsText.length - 1) * leading / 2;
      neighbour(active - 1, top - leading * 1.1, 0.32);
      let played = 0, total = 0;
      for (const word of line.words) {
        const count = Array.from(word.text).length;
        total += count;
        played += count * Math.max(0, Math.min(1, (time - word.startTime) / Math.max(0.001, word.endTime - word.startTime)));
      }
      let consumed = 0;
      context.font = font;
      rowsText.forEach((row, index) => {
        const y = top + index * leading;
        const chars = Array.from(row);
        context.fillStyle = rgba(ink, 0.92);
        context.fillText(row, textLeft, y);
        const partial = Math.max(0, Math.min(chars.length, (total ? played / total * Array.from(line.fullText).length : 0) - consumed));
        if (partial > 0) {
          const whole = Math.floor(partial);
          const filled = context.measureText(chars.slice(0, whole).join("")).width + (chars[whole] ? context.measureText(chars[whole]!).width * (partial - whole) : 0);
          context.save();
          context.beginPath(); context.rect(textLeft - 2, y - big, filled + 2, big * 2); context.clip();
          context.shadowColor = rgba(accent, 0.6); context.shadowBlur = 18;
          context.fillStyle = rgba(accent, 1);
          context.fillText(row, textLeft, y);
          context.restore();
        }
        consumed += chars.length;
      });
      const bottom = top + (rowsText.length - 1) * leading;
      const translation = line.translation || line.romanization || "";
      if (translation) {
        context.font = `400 ${Math.round(big * 0.3)}px 'Noto Sans SC', system-ui, sans-serif`;
        context.fillStyle = rgba(ink, 0.6);
        context.fillText(wrap(translation, context.font, textWidth)[0] ?? "", textLeft, bottom + big * 1.02);
      }
      neighbour(active + 1, bottom + big * (translation ? 1.75 : 1.15), 0.45);
    }

    lastRender = now;
    window.dispatchEvent(new CustomEvent("tide:lyric-stage-frame", { detail: { canvas, trackId: state.trackId, pack: "particle-tide", positionMs: state.positionMs } }));
  };

  const safeRender = (force = false) => { try { render(force); } catch (error) { onError?.(error); } };
  // The tide and the loose particles keep moving between position updates while playing.
  let raf = 0;
  // Stops while the window is hidden or minimised; the next position update restarts it.
  const tick = () => { raf = 0; if (destroyed || !visible || !isRenderingActive()) return; safeRender(); if (state.playing) raf = requestAnimationFrame(tick); };
  const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => safeRender(true)) : null;
  resize?.observe(parent);
  safeRender(true);
  return {
    ready: context ? Promise.resolve() : Promise.reject(new Error("Particle stage canvas unavailable")),
    update(next) { state = next; safeRender(); if (state.playing && !raf) raf = requestAnimationFrame(tick); },
    setVisible(next) { visible = next; host.hidden = !next; if (next) { safeRender(true); if (state.playing && !raf) raf = requestAnimationFrame(tick); } },
    async captureFrame() { if (destroyed || !context) return null; safeRender(true); return canvas.toDataURL("image/png"); },
    destroy() { destroyed = true; if (raf) cancelAnimationFrame(raf); resize?.disconnect(); host.remove(); canvas.width = canvas.height = 0; },
  };
}
