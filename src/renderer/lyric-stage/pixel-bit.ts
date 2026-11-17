import { toLumiLines } from "./lines";
import type { LumiLine } from "./engine";
import type { LyricStageErrorHandler, LyricStageHandle, LyricStageState } from "./index";
import { sampleAudioSpectrum } from "../audio-reactivity";

const hexChannels = (value: string): [number, number, number] | null => {
  const match = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const digits = match[1].length === 3 ? [...match[1]].map(char => char + char).join("") : match[1];
  return [
    Number.parseInt(digits.slice(0, 2), 16),
    Number.parseInt(digits.slice(2, 4), 16),
    Number.parseInt(digits.slice(4, 6), 16),
  ];
};

const paint = (color: string, alpha: number, fallback: string): string => {
  const channels = hexChannels(color) ?? hexChannels(fallback) ?? [255, 255, 255];
  return `rgba(${channels[0]}, ${channels[1]}, ${channels[2]}, ${alpha})`;
};

const LYRIC_FONT = "'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', 'Yu Gothic', system-ui, sans-serif";
const SPECTRUM_BANDS = 64;

/** Cell kinds on the LED board. 0 is an unlit lamp. */
const enum Lamp { Off, Dim, Sung, Faint, Low, Mid, High, Peak, Bar }

/** A text block rasterised once into board cells; only the sung split changes per frame. */
interface Glyphs { key: string; cells: Int32Array; columns: Int16Array; left: number; right: number; top: number; bottom: number }

/**
 * 像素信号: an LED dot-matrix signal board. The lyric, the line progress and a spectrum all
 * light lamps on one grid; unlit lamps stay faintly visible so the board reads as hardware.
 * Every frame derives from Tide's audio time; the spectrum uses the shared analyser when
 * one exists and a clock-driven envelope otherwise.
 */
export function mountBitStage(parent: HTMLElement, initial: LyricStageState, onError?: LyricStageErrorHandler): LyricStageHandle {
  const host = document.createElement("div");
  host.className = "tide-lyric-stage-host";
  host.dataset.pack = "pixel-bit";
  host.setAttribute("aria-hidden", "true");
  const canvas = document.createElement("canvas");
  canvas.className = "tide-lyric-stage-canvas tide-bit-stage-canvas";
  host.append(canvas);
  parent.prepend(host);
  const context = canvas.getContext("2d", { alpha: true });
  const mask = document.createElement("canvas");
  const maskContext = mask.getContext("2d", { willReadFrequently: true });
  const board = document.createElement("canvas");
  const boardContext = board.getContext("2d");
  let state = initial;
  let visible = true;
  let destroyed = false;
  let lines: LumiLine[] = [];
  let inputs: unknown[] = [];
  let lastPosition = Number.NaN;
  let lastTheme: LyricStageState["theme"] | null = null;
  let lastRender = 0;
  let grid = { cols: 0, rows: 0, pitch: 0, ox: 0, oy: 0, key: "" };
  let lamps = new Uint8Array(0);
  const glyphCache = new Map<string, Glyphs>();
  const spectrum = new Float32Array(SPECTRUM_BANDS);
  const peaks = new Float32Array(SPECTRUM_BANDS);
  const level = new Float32Array(SPECTRUM_BANDS);
  let peakTime = 0;

  /** Rasterise `text` at `size` board rows, centred on board row `centre`, inside `widthCells`. */
  const glyphs = (text: string, size: number, centre: number, widthCells: number): Glyphs | null => {
    if (!maskContext || !text.trim()) return null;
    const key = `${grid.key}|${text}|${size}|${centre}|${widthCells}`;
    const cached = glyphCache.get(key);
    if (cached) return cached;
    // Shrinking a long line until CJK strokes merge is worse than a second row, so a line
    // that would drop below three quarters of its size wraps at the middle instead.
    maskContext.font = `900 ${size}px ${LYRIC_FONT}`;
    let rowsText = [text];
    let fontSize = size;
    const fit = (parts: string[]) => Math.min(size, ...parts.map(part => Math.floor(size * widthCells / Math.max(1, maskContext.measureText(part).width))));
    if (fit(rowsText) < size * .75) {
      const chars = Array.from(text), half = Math.ceil(chars.length / 2);
      const space = chars.findIndex((char, index) => index >= half - 3 && /\s/.test(char));
      const cut = space > 0 && space < half + 3 ? space : half;
      rowsText = [chars.slice(0, cut).join("").trim(), chars.slice(cut).join("").trim()].filter(Boolean);
      fontSize = Math.max(5, Math.min(Math.round(size * .82), fit(rowsText)));
    } else fontSize = Math.max(5, fit(rowsText));
    const lineHeight = Math.ceil(fontSize * 1.18);
    const width = grid.cols, height = Math.ceil(lineHeight * rowsText.length + fontSize * .3);
    mask.width = width; mask.height = height;
    maskContext.clearRect(0, 0, width, height);
    maskContext.font = `900 ${fontSize}px ${LYRIC_FONT}`;
    maskContext.textAlign = "center";
    maskContext.textBaseline = "middle";
    maskContext.fillStyle = "#fff";
    rowsText.forEach((part, index) => maskContext.fillText(part, width / 2, height / 2 + (index - (rowsText.length - 1) / 2) * lineHeight));
    const pixels = maskContext.getImageData(0, 0, width, height).data;
    const top = Math.round(centre - height / 2);
    const cells: number[] = [], columns: number[] = [];
    let left = width, right = 0, first = grid.rows, last = 0;
    for (let y = 0; y < height; y++) {
      const row = top + y;
      if (row < 0 || row >= grid.rows) continue;
      for (let x = 0; x < width; x++) {
        if (pixels[(y * width + x) * 4 + 3]! < 118) continue;
        cells.push(row * grid.cols + x); columns.push(x);
        if (x < left) left = x;
        if (x > right) right = x;
        if (row < first) first = row;
        if (row > last) last = row;
      }
    }
    const result = { key, cells: Int32Array.from(cells), columns: Int16Array.from(columns), left, right, top: first, bottom: last };
    if (glyphCache.size > 24) glyphCache.clear();
    glyphCache.set(key, result);
    return result;
  };

  const layout = (width: number, height: number, dpr: number) => {
    const pitch = Math.max(6, Math.min(11, Math.round(Math.min(width, height * 1.6) / 158))) * dpr;
    const cols = Math.floor(width * dpr / pitch), rows = Math.floor(height * dpr / pitch);
    const key = `${cols}x${rows}@${pitch}|${state.theme.backgroundColor}|${state.theme.primaryColor}`;
    if (key === grid.key) return;
    grid = { cols, rows, pitch, ox: Math.round((width * dpr - cols * pitch) / 2), oy: Math.round((height * dpr - rows * pitch) / 2), key };
    lamps = new Uint8Array(cols * rows);
    glyphCache.clear();
    // The unlit board never changes between frames, so it is drawn once per size.
    board.width = Math.round(width * dpr); board.height = Math.round(height * dpr);
    if (!boardContext) return;
    boardContext.clearRect(0, 0, board.width, board.height);
    boardContext.fillStyle = paint(state.theme.backgroundColor, .94, "#050506");
    boardContext.fillRect(0, 0, board.width, board.height);
    boardContext.fillStyle = paint(state.theme.primaryColor, .07, "#ECE7DD");
    boardContext.beginPath();
    const radius = pitch * .2;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const x = grid.ox + c * pitch + pitch / 2, y = grid.oy + r * pitch + pitch / 2;
      boardContext.moveTo(x + radius, y); boardContext.arc(x, y, radius, 0, Math.PI * 2);
    }
    boardContext.fill();
  };

  const render = (force = false) => {
    if (destroyed || !visible || !context) return;
    const next = [state.trackId, state.yrc, state.original, state.translation, state.romanization, state.durationMs];
    const changed = next.some((value, index) => value !== inputs[index]);
    if (changed) {
      inputs = next;
      lines = toLumiLines(state, state.durationMs);
    }
    const now = performance.now();
    if (!force && !changed && state.theme === lastTheme && state.positionMs === lastPosition && !state.playing) return;
    const frame = 1000 / (state.performance === "smooth" ? 30 : state.performance === "balanced" ? 40 : 50);
    if (!force && now - lastRender < frame) return;

    const rect = parent.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(320, rect.width || window.innerWidth), height = Math.max(240, rect.height || window.innerHeight);
    const pixelWidth = Math.round(width * dpr), pixelHeight = Math.round(height * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) { canvas.width = pixelWidth; canvas.height = pixelHeight; }
    layout(width, height, dpr);
    const { cols, rows, pitch, ox, oy } = grid;
    const theme = state.theme;
    const time = Math.max(0, state.positionMs) / 1000;
    lamps.fill(Lamp.Off);

    let active = -1;
    for (let i = 0; i < lines.length; i++) { if (lines[i]!.startTime <= time) active = i; else break; }
    const line = lines[Math.max(0, active)];
    const previous = active > 0 ? lines[active - 1] : undefined;
    const upcoming = lines[active + 1];

    // Line progress: one row of lamps under the status strip.
    const barRow = Math.max(3, Math.round(rows * .1));
    if (line) {
      const span = Math.max(.01, line.endTime - line.startTime);
      const progress = Math.max(0, Math.min(1, (time - line.startTime) / span));
      const from = Math.round(cols * .08), to = Math.round(cols * .92);
      for (let c = from; c < to; c++) lamps[barRow * cols + c] = (c - from) / (to - from) <= progress ? Lamp.Bar : Lamp.Faint;
    }

    const wide = cols * .9;
    const big = Math.max(10, Math.min(Math.round(rows * .2), 24));
    const small = Math.max(6, Math.round(big * .45));
    const centre = Math.round(rows * .44);
    const light = (block: Glyphs | null, kind: Lamp) => { if (block) for (const cell of block.cells) lamps[cell] = kind; };
    const current = glyphs(line?.fullText ?? "", big, centre, wide);
    const translation = line ? line.translation || line.romanization || "" : "";
    const blockTop = current ? current.top : centre - big / 2, blockBottom = current ? current.bottom : centre + big / 2;
    // Neighbouring lines hang off the measured block, so a wrapped line never collides with them.
    light(glyphs(previous?.fullText ?? "", small, Math.round(blockTop - 2 - small * .6), wide), Lamp.Faint);
    const translationRow = blockBottom + 3.2;
    light(glyphs(upcoming?.fullText ?? "", small, Math.round(blockBottom + (translation ? 5.5 : 2) + small * .6), wide), Lamp.Dim);
    if (current && line) {
      let played = 0, total = 0;
      for (const word of line.words) {
        const count = Array.from(word.text).length;
        total += count;
        played += count * Math.max(0, Math.min(1, (time - word.startTime) / Math.max(.001, word.endTime - word.startTime)));
      }
      const split = current.left + (current.right - current.left + 1) * (total ? played / total : 0);
      for (let i = 0; i < current.cells.length; i++) lamps[current.cells[i]!] = current.columns[i]! < split ? Lamp.Sung : Lamp.Dim;
    }

    // Spectrum along the bottom of the board, one band per column group.
    const bands = Math.min(SPECTRUM_BANDS, Math.floor(cols * .84 / 2));
    const live = state.playing && sampleAudioSpectrum(spectrum);
    const dt = peakTime ? Math.min(.1, (now - peakTime) / 1000) : 0; peakTime = now;
    for (let b = 0; b < bands; b++) {
      let target = live ? spectrum[Math.floor(b * SPECTRUM_BANDS / bands)]! : 0;
      if (!live && state.playing) {
        const x = b / bands;
        target = (.55 * Math.exp(-x * 2.4) + .18) * (.62 + .38 * Math.sin(time * (2.1 + x * 5) + b * 1.7) * Math.sin(time * .9 + b * .37));
      }
      level[b] = level[b]! + (Math.max(0, target) - level[b]!) * Math.min(1, dt * 14 || 1);
      peaks[b] = Math.max(level[b]!, peaks[b]! - dt * .45);
    }
    const height16 = Math.max(6, Math.round(rows * .17));
    const baseRow = rows - Math.max(2, Math.round(rows * .05));
    const startCol = Math.round((cols - bands * 2) / 2);
    for (let b = 0; b < bands; b++) {
      const lit = Math.round(level[b]! * height16), peak = Math.min(height16 - 1, Math.round(peaks[b]! * height16));
      const col = startCol + b * 2;
      for (let h = 0; h < height16; h++) {
        const row = baseRow - h;
        if (row < 0) continue;
        const kind = h < lit ? (h > height16 * .7 ? Lamp.High : h > height16 * .42 ? Lamp.Mid : Lamp.Low) : h === peak && peak > 0 ? Lamp.Peak : Lamp.Off;
        if (kind !== Lamp.Off) lamps[row * cols + col] = kind;
      }
    }

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(board, 0, 0);
    const accent = theme.accentColor, ink = theme.primaryColor;
    const styles: Record<number, { fill: string; glow?: string; scale: number }> = {
      [Lamp.Dim]: { fill: paint(ink, .5, "#ECE7DD"), scale: .34 },
      [Lamp.Faint]: { fill: paint(ink, .22, "#ECE7DD"), scale: .3 },
      [Lamp.Sung]: { fill: paint(accent, 1, "#FF6A2B"), glow: paint(accent, .75, "#FF6A2B"), scale: .38 },
      [Lamp.Low]: { fill: paint(accent, .95, "#FF6A2B"), glow: paint(accent, .45, "#FF6A2B"), scale: .36 },
      [Lamp.Mid]: { fill: "rgba(255, 154, 92, 0.95)", scale: .36 },
      [Lamp.High]: { fill: "rgba(255, 208, 149, 0.95)", scale: .36 },
      [Lamp.Peak]: { fill: paint(ink, .95, "#ECE7DD"), scale: .34 },
      [Lamp.Bar]: { fill: paint(accent, .95, "#FF6A2B"), glow: paint(accent, .6, "#FF6A2B"), scale: .3 },
    };
    for (const [kindText, style] of Object.entries(styles)) {
      const kind = Number(kindText);
      const radius = pitch * style.scale;
      context.beginPath();
      let any = false;
      for (let i = 0; i < lamps.length; i++) {
        if (lamps[i] !== kind) continue;
        const x = ox + (i % cols) * pitch + pitch / 2, y = oy + Math.floor(i / cols) * pitch + pitch / 2;
        context.moveTo(x + radius, y); context.arc(x, y, radius, 0, Math.PI * 2);
        any = true;
      }
      if (!any) continue;
      context.shadowBlur = style.glow ? pitch * 1.1 : 0;
      context.shadowColor = style.glow ?? "transparent";
      context.fillStyle = style.fill;
      context.fill();
    }
    context.shadowBlur = 0;

    // Status strip and the translation are real type; they are too small to read as lamps.
    const stripY = oy + pitch * Math.max(1.6, barRow - 1.4);
    const fontPx = Math.max(11, Math.round(pitch * 1.15));
    context.font = `800 ${fontPx}px Doto, ui-monospace, monospace`;
    context.textBaseline = "middle";
    context.textAlign = "left";
    context.fillStyle = paint(accent, .95, "#FF6A2B");
    context.fillText(`● ${state.playing ? "LIVE" : "HOLD"} · SIGNAL`, ox + cols * pitch * .08, stripY);
    context.textAlign = "right";
    const clock = `${Math.floor(time / 60).toString().padStart(2, "0")}:${Math.floor(time % 60).toString().padStart(2, "0")}`;
    context.fillText(clock, ox + cols * pitch * .92, stripY);
    context.textAlign = "center";
    context.font = `500 ${fontPx}px ${LYRIC_FONT}`;
    context.fillStyle = paint(ink, .55, "#ECE7DD");
    const title = [state.metadata.title, state.metadata.artist].filter(Boolean).join(" — ");
    if (title) context.fillText(title, canvas.width / 2, stripY);
    if (translation) {
      context.font = `500 ${Math.round(fontPx * 1.5)}px ${LYRIC_FONT}`;
      context.fillStyle = paint(ink, .72, "#ECE7DD");
      context.fillText(translation, canvas.width / 2, oy + translationRow * pitch, cols * pitch * .86);
    }

    lastPosition = state.positionMs; lastTheme = state.theme; lastRender = now;
    window.dispatchEvent(new CustomEvent("tide:lyric-stage-frame", { detail: { canvas, trackId: state.trackId, pack: "pixel-bit", positionMs: state.positionMs } }));
  };

  const safeRender = (force = false) => { try { render(force); } catch (error) { onError?.(error); } };
  const resize = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => safeRender(true)) : null;
  resize?.observe(parent);
  safeRender(true);
  return {
    ready: context ? Promise.resolve() : Promise.reject(new Error("Pixel stage canvas unavailable")),
    update(next) { state = next; safeRender(); },
    setVisible(next) { visible = next; host.hidden = !next; if (next) safeRender(true); },
    async captureFrame() { if (destroyed || !context) return null; safeRender(true); return canvas.toDataURL("image/png"); },
    destroy() { destroyed = true; resize?.disconnect(); host.remove(); canvas.width = canvas.height = 0; board.width = board.height = 0; mask.width = mask.height = 0; },
  };
}
