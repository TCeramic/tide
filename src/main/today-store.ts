import fs from "node:fs";
import path from "node:path";
import { readTideHits, tideDayKey } from "../core/tide-today";
import type { TideToday } from "../shared/contract";

/** How many tide days of handed-out ids are remembered so a new list does not repeat them. */
const SERVED_DAYS = 7;
const SERVED_CAP = 400;

interface Snapshot { day: string; list: TideToday }

/**
 * The current 今日潮汐 list, keyed by tide day (local 06:00 boundary), plus the ids handed
 * out over the last week. Both survive restarts; a manual refresh replaces the list for the
 * same day and is what the next launch shows.
 */
export class TodayStore {
  private snapshot: Snapshot | null = null;
  private served = new Map<string, string[]>();
  private loaded = false;
  constructor(private readonly file?: string) {}

  read(now = new Date()): TideToday | null {
    this.load();
    return this.snapshot?.day === tideDayKey(now) ? copy(this.snapshot.list) : null;
  }

  /** Ids offered recently, including today's earlier lists, for the next generation to avoid. */
  recent(): Set<string> {
    this.load();
    return new Set([...this.served.values()].flat());
  }

  replace(list: TideToday, now = new Date()): void {
    if (!list.hits.length) return;
    this.load();
    const day = tideDayKey(now);
    const saved = copy({ ...list, hits: list.hits.slice(0, 20) });
    const today = new Set([...(this.served.get(day) ?? []), ...saved.hits.map((hit) => hit.id)]);
    this.served.set(day, [...today].slice(-SERVED_CAP));
    for (const key of [...this.served.keys()].sort().slice(0, Math.max(0, this.served.size - SERVED_DAYS))) this.served.delete(key);
    this.snapshot = { day, list: saved };
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const body = { v: 2, day, hits: saved.hits, message: saved.message, served: Object.fromEntries(this.served) };
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(body), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  private load(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.file) return;
    try {
      const value = JSON.parse(fs.readFileSync(this.file, "utf8"));
      const hits = readTideHits({ ok: true, hits: value.hits }).slice(0, 20);
      // Version 1 files used a midnight calendar key; they simply count as an older day.
      if (value.v === 2 && typeof value.day === "string" && hits.length) {
        this.snapshot = { day: value.day, list: { ok: true, hits, message: typeof value.message === "string" ? value.message.slice(0, 500) : null } };
      }
      if (value.served && typeof value.served === "object") {
        for (const [day, ids] of Object.entries(value.served as Record<string, unknown>)) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Array.isArray(ids)) {
            this.served.set(day, ids.filter((id): id is string => typeof id === "string" && /^\d{1,20}$/.test(id)).slice(-SERVED_CAP));
          }
        }
      } else if (hits.length) {
        this.served.set("0000-00-00", hits.map((hit) => hit.id));
      }
    } catch { /* A missing or damaged snapshot is rebuilt. */ }
  }
}

function copy(list: TideToday): TideToday { return { ...list, hits: list.hits.map(hit => ({ ...hit })) }; }
