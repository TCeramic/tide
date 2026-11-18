import fs from "node:fs";
import path from "node:path";
import type { RepeatMode } from "../core/playback/order";
import type { PlaybackSnapshot, Track } from "../core/playback/types";

/** What survives a restart: the list, where in it, how far into the song, and the play modes. */
export interface SavedQueue {
  queue: Track[];
  index: number;
  positionMs: number;
  repeat: RepeatMode;
  shuffle: boolean;
  explore: boolean;
}

const MAX_TRACKS = 5000;
const REPEAT_MODES: readonly RepeatMode[] = ["off", "all", "one"];

export class QueueStore {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: SavedQueue | null = null;

  constructor(private readonly file: string) {}

  read(): SavedQueue | null {
    try {
      return parseSavedQueue(JSON.parse(fs.readFileSync(this.file, "utf8")));
    } catch {
      return null;
    }
  }

  /** Coalesces bursts (seek drags, queue edits) into one write. */
  schedule(snapshot: PlaybackSnapshot, delayMs = 800): void {
    this.pending = fromSnapshot(snapshot);
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, delayMs);
  }

  /** Writes immediately; used on quit so the last position is not lost. */
  flush(snapshot?: PlaybackSnapshot): void {
    if (snapshot) this.pending = fromSnapshot(snapshot);
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const value = this.pending;
    this.pending = null;
    if (!value) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(`${this.file}.tmp`, JSON.stringify({ v: 1, ...value }), { encoding: "utf8", mode: 0o600 });
      fs.renameSync(`${this.file}.tmp`, this.file);
    } catch { /* The next change tries again. */ }
  }
}

function fromSnapshot(snapshot: PlaybackSnapshot): SavedQueue {
  return {
    queue: snapshot.queue.slice(0, MAX_TRACKS),
    index: snapshot.index,
    positionMs: Math.max(0, Math.round(snapshot.positionMs)),
    repeat: snapshot.repeat,
    shuffle: snapshot.shuffle,
    explore: snapshot.explore,
  };
}

export function parseSavedQueue(value: unknown): SavedQueue | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.queue)) return null;
  const queue: Track[] = [];
  for (const item of raw.queue.slice(0, MAX_TRACKS)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.id !== "string" || !row.id || typeof row.title !== "string" || typeof row.artist !== "string") continue;
    const track: Track = {
      id: row.id.slice(0, 200),
      title: row.title.slice(0, 300),
      artist: row.artist.slice(0, 300),
      durationMs: typeof row.durationMs === "number" && Number.isFinite(row.durationMs) && row.durationMs >= 0 ? Math.trunc(row.durationMs) : 0,
    };
    if (typeof row.albumTitle === "string") track.albumTitle = row.albumTitle.slice(0, 200);
    if (typeof row.albumId === "string") track.albumId = row.albumId.slice(0, 40);
    if (typeof row.cover === "string" && /^https?:\/\//.test(row.cover)) track.cover = row.cover.slice(0, 500);
    queue.push(track);
  }
  if (!queue.length) return null;
  const index = typeof raw.index === "number" && Number.isInteger(raw.index) ? Math.min(queue.length - 1, Math.max(0, raw.index)) : 0;
  return {
    queue,
    index,
    positionMs: typeof raw.positionMs === "number" && Number.isFinite(raw.positionMs) ? Math.max(0, raw.positionMs) : 0,
    repeat: REPEAT_MODES.includes(raw.repeat as RepeatMode) ? raw.repeat as RepeatMode : "all",
    shuffle: raw.shuffle === true,
    explore: raw.explore === true,
  };
}
