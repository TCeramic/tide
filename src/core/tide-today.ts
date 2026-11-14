import type { SearchHit } from "../shared/contract";
import { normalizeArtworkUrl } from "./artwork";

export type ListenKind = "play" | "skip";

/** One local listening signal. No cookies or account secrets. */
export interface ListenEvent {
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  at: number;
  kind: ListenKind;
  cover?: string;
}

export interface TideTodayList {
  hits: SearchHit[];
  message: string | null;
}

export interface LikedPlaylist {
  id: string;
  name: string;
  specialType?: number;
}

export interface LikedTarget {
  signedIn: boolean;
  playlistId: string | null;
}

const LIKED_SPECIAL_TYPE = 5;
const LIKED_SUFFIX = "喜欢的音乐";
const CLASSIC_LIKED_NAME = "我喜欢的音乐";
const SIGNED_OUT_EMPTY = "还没有收听记录。登录后会按听过的歌找相似歌曲，补上今日潮汐 · 探索。";
const LOGGED_IN_EMPTY = "还没有收听记录，相似歌曲也没有找到。";

const TODAY_LIMIT = 20;
const HEARD_CAP = 10;
/** Similar songs below this count may be topped up from daily recommend. Radar is not a source. */
const SIMILAR_TARGET = 20;
const THIN_DISTINCT_PLAYS = 5;

/** Unheard explore tracks come from this NeteaseCloudMusicApi export, not a daily∪radar splice. */
export const SIMILAR_API = "simi_song";
/** Leaving a track before this point counts as a skip. */
export const SKIP_WITHIN_MS = 30_000;

export function countsAsSkip(status: string, positionMs: number): boolean {
  return (status === "playing" || status === "loading")
    && Number.isFinite(positionMs)
    && positionMs < SKIP_WITHIN_MS;
}

export function isThin(events: readonly ListenEvent[]): boolean {
  const played = new Set<string>();
  for (const event of events) {
    if (event.kind === "play" && event.id) played.add(event.id);
  }
  return played.size < THIN_DISTINCT_PLAYS;
}

/**
 * Pick the personal liked playlist.
 * `specialType` 5 wins. Otherwise the nickname form, then 「我喜欢的音乐」,
 * then any name that ends with 「喜欢的音乐」.
 */
export function pickLikedPlaylistId(playlists: readonly LikedPlaylist[], nickname?: string | null): string | null {
  const usable = playlists.filter((playlist) => /^\d{1,20}$/.test(playlist.id) && playlist.name.trim().length > 0);
  const marked = usable.find((playlist) => playlist.specialType === LIKED_SPECIAL_TYPE);
  if (marked) return marked.id;
  const nick = nickname?.trim();
  if (nick) {
    const personal = usable.find((playlist) => playlist.name.trim() === `${nick}${LIKED_SUFFIX}`);
    if (personal) return personal.id;
  }
  const classic = usable.find((playlist) => playlist.name.trim() === CLASSIC_LIKED_NAME);
  if (classic) return classic.id;
  const suffix = usable.find((playlist) => playlist.name.trim().endsWith(LIKED_SUFFIX));
  return suffix?.id ?? null;
}

export function likedTargetFromSession(body: unknown): LikedTarget {
  if (!body || typeof body !== "object") return { signedIn: false, playlistId: null };
  const record = body as { ok?: unknown; state?: unknown; user?: unknown; playlists?: unknown };
  if (record.ok !== true || record.state !== "logged_in" || !Array.isArray(record.playlists)) {
    return { signedIn: false, playlistId: null };
  }
  const nickname = record.user && typeof record.user === "object"
    ? (record.user as { nickname?: unknown }).nickname
    : null;
  const playlists: LikedPlaylist[] = [];
  for (const item of record.playlists) {
    if (!item || typeof item !== "object") continue;
    const playlist = item as { id?: unknown; name?: unknown; specialType?: unknown };
    if (typeof playlist.id !== "string" || typeof playlist.name !== "string") continue;
    const candidate: LikedPlaylist = { id: playlist.id, name: playlist.name };
    if (typeof playlist.specialType === "number" && Number.isInteger(playlist.specialType)) {
      candidate.specialType = playlist.specialType;
    }
    playlists.push(candidate);
  }
  return {
    signedIn: true,
    playlistId: pickLikedPlaylistId(playlists, typeof nickname === "string" ? nickname : null),
  };
}

export interface TideExploreSources {
  /** Tracks from `simi_song`. This is the unheard pool. */
  similar?: readonly SearchHit[];
  /** Optional spare source. Used only when similar songs are scarce. Not mixed 1:1 with radar. */
  daily?: readonly SearchHit[];
  similarFailed?: boolean;
  signedIn?: boolean;
}

/**
 * 今日潮汐 · 探索. Heard rows come from the listen log.
 * Unheard rows come from similar songs (`simi_song`). Daily recommend can fill
 * only the remainder when that similar list is short. 私人雷达 is not read here.
 */
export function buildTideToday(
  events: readonly ListenEvent[],
  sources: TideExploreSources = {},
): TideTodayList {
  const heard = ranked(events);
  const heardIds = new Set(heard.map((hit) => hit.id));
  const similar = unseen(sources.similar ?? [], heardIds);
  const unheard = [...similar];
  if (unheard.length < SIMILAR_TARGET) {
    const seen = new Set([...heardIds, ...unheard.map((hit) => hit.id)]);
    for (const hit of unseen(sources.daily ?? [], seen)) {
      if (unheard.length >= SIMILAR_TARGET) break;
      unheard.push(hit);
    }
  }

  const heardTake = heard.slice(0, heard.length > 0 && unheard.length > 0 ? HEARD_CAP : TODAY_LIMIT);
  const hits = [...heardTake];
  for (const hit of unheard) {
    if (hits.length >= TODAY_LIMIT) break;
    hits.push(hit);
  }

  if (hits.length === 0) {
    if (sources.similarFailed) {
      return { hits, message: sources.signedIn ? "相似歌曲暂时没有拉到。" : SIGNED_OUT_EMPTY };
    }
    return { hits, message: sources.signedIn ? LOGGED_IN_EMPTY : SIGNED_OUT_EMPTY };
  }
  if (sources.similarFailed && similar.length === 0) {
    return { hits, message: "相似歌曲暂时没有拉到，先按听过的排。" };
  }
  if (heard.length === 0) {
    return { hits, message: "还没有收听记录，这些是按喜欢的歌找到的相似歌曲。" };
  }
  if (similar.length === 0 && (sources.daily ?? []).length > 0) {
    return { hits, message: "相似歌曲不够，后面用每日推荐补了一点。" };
  }
  return { hits, message: null };
}

function unseen(hits: readonly SearchHit[], seen: ReadonlySet<string>): SearchHit[] {
  const rows: SearchHit[] = [];
  const local = new Set(seen);
  for (const hit of hits) {
    if (!isSeedHit(hit) || local.has(hit.id)) continue;
    local.add(hit.id);
    rows.push(hit);
  }
  return rows;
}

function ranked(events: readonly ListenEvent[]): SearchHit[] {
  const rows = new Map<string, { plays: number; skips: number; at: number; hit: SearchHit }>();
  const ordered = [...events].sort((a, b) => a.at - b.at);
  for (const event of ordered) {
    const hit = eventHit(event);
    if (!hit) continue;
    const row = rows.get(hit.id) ?? { plays: 0, skips: 0, at: event.at, hit };
    if (event.kind === "play") row.plays += 1;
    else row.skips += 1;
    row.at = event.at;
    row.hit = hit;
    rows.set(hit.id, row);
  }
  return [...rows.values()]
    .filter((row) => row.plays > row.skips)
    .sort((a, b) => (b.plays - b.skips) - (a.plays - a.skips) || b.at - a.at)
    .map((row) => row.hit);
}

function eventHit(event: ListenEvent): SearchHit | null {
  if (!/^\d{1,20}$/.test(event.id)) return null;
  if (!event.title || !event.artist) return null;
  if (!Number.isFinite(event.durationMs) || event.durationMs < 0) return null;
  return {
    id: event.id,
    title: event.title,
    artist: event.artist,
    durationMs: Math.trunc(event.durationMs),
    playable: true,
    ...(normalizeArtworkUrl(event.cover) ? { cover: normalizeArtworkUrl(event.cover)! } : {}),
  };
}

function isSeedHit(hit: SearchHit): boolean {
  return /^\d{1,20}$/.test(hit.id) && hit.title.length > 0 && hit.artist.length > 0 && hit.durationMs >= 0;
}

export function readTideHits(body: unknown): SearchHit[] {
  if (!body || typeof body !== "object" || (body as { ok?: unknown }).ok !== true) return [];
  const hits = (body as { hits?: unknown }).hits;
  if (!Array.isArray(hits)) return [];
  const parsed: SearchHit[] = [];
  for (const item of hits) {
    if (!item || typeof item !== "object") continue;
    const hit = item as Record<string, unknown>;
    if (typeof hit.id !== "string" || !/^\d{1,20}$/.test(hit.id)) continue;
    if (typeof hit.title !== "string" || hit.title.length === 0) continue;
    if (typeof hit.artist !== "string" || hit.artist.length === 0) continue;
    if (typeof hit.durationMs !== "number" || !Number.isFinite(hit.durationMs) || hit.durationMs < 0) continue;
    if (typeof hit.playable !== "boolean") continue;
    parsed.push({
      id: hit.id,
      title: hit.title,
      artist: hit.artist,
      durationMs: Math.trunc(hit.durationMs),
      playable: hit.playable,
      ...(normalizeArtworkUrl(hit.cover) ? { cover: normalizeArtworkUrl(hit.cover)! } : {}),
      ...(typeof hit.liked === "boolean" ? { liked: hit.liked } : {}),
      ...(typeof hit.albumTitle === "string" ? { albumTitle: hit.albumTitle.slice(0, 200) } : {}),
      ...(typeof hit.albumId === "string" && /^\d{1,20}$/.test(hit.albumId) ? { albumId: hit.albumId } : {}),
    });
  }
  return parsed;
}

/** The daily list turns over at this local hour, so a late-night session keeps yesterday's list. */
export const TIDE_DAY_START_HOUR = 6;
const TIDE_LIMIT = 20;
const PER_ARTIST = 2;
const SEED_COUNT = 8;
const LIKED_SEEDS = 2;
const SEED_WINDOW_MS = 60 * 86_400_000;

/** Local calendar day the list belongs to, using the system time zone. Before 06:00 it is still the previous day. */
export function tideDayKey(now: Date, startHour = TIDE_DAY_START_HOUR): string {
  const shifted = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() - startHour, now.getMinutes());
  const month = String(shifted.getMonth() + 1).padStart(2, "0");
  const day = String(shifted.getDate()).padStart(2, "0");
  return `${shifted.getFullYear()}-${month}-${day}`;
}

/** The next local 06:00 strictly after `now`. */
export function nextTideBoundary(now: Date, startHour = TIDE_DAY_START_HOUR): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), startHour);
  return today.getTime() > now.getTime() ? today : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, startHour);
}

/**
 * Seeds for the similar-song search. Recent, repeated, unskipped listens weigh most, so the
 * list follows what the user is into now; a couple of liked tracks keep it from narrowing.
 */
export function pickTideSeeds(
  events: readonly ListenEvent[],
  liked: readonly string[] = [],
  random: () => number = Math.random,
  now = Date.now(),
  count = SEED_COUNT,
): string[] {
  const scores = new Map<string, number>();
  for (const event of events) {
    if (!/^\d{1,20}$/.test(event.id) || now - event.at > SEED_WINDOW_MS) continue;
    const recency = Math.exp(-Math.max(0, now - event.at) / (21 * 86_400_000));
    const delta = event.kind === "play" ? recency : -1.5 * recency;
    scores.set(event.id, (scores.get(event.id) ?? 0) + delta);
  }
  const pool = [...scores].filter(([, score]) => score > 0);
  const historyCount = Math.min(pool.length, liked.length > 0 ? count - LIKED_SEEDS : count);
  const seeds = weightedSample(pool, historyCount, random);
  const chosen = new Set(seeds);
  const spareLiked = liked.filter((id) => /^\d{1,20}$/.test(id) && !chosen.has(id));
  for (const id of sample(spareLiked, count - seeds.length, random)) seeds.push(id);
  return seeds;
}

export interface TideComposeSources {
  /** One `simi_song` result per seed, in seed order. */
  similarBySeed: readonly (readonly SearchHit[])[];
  /** Personalised daily recommend; used only after the similar pools run dry. */
  daily?: readonly SearchHit[];
  /** Ids already handed out in the last few tide days. Avoided unless the pool is too thin. */
  recent?: ReadonlySet<string>;
  /** Songs the user already owns (the liked playlist). Never offered as new. */
  owned?: ReadonlySet<string>;
  signedIn?: boolean;
  similarFailed?: boolean;
}

/**
 * 今日潮汐 · 探索. Every row is a song the user has not played. Seeds take turns so no single
 * seed's neighbourhood dominates, and an artist appears at most twice, which keeps the list
 * close to the user's taste without collapsing into one artist's catalogue.
 */
export function composeTideToday(events: readonly ListenEvent[], sources: TideComposeSources): TideTodayList {
  const heard = new Set(events.filter((event) => event.kind === "play").map((event) => event.id));
  const recent = sources.recent ?? new Set<string>();
  const picked: SearchHit[] = [];
  const pickedIds = new Set<string>();
  const artists = new Map<string, number>();
  const take = (hit: SearchHit, avoidRecent: boolean): boolean => {
    if (!isSeedHit(hit) || !hit.playable || heard.has(hit.id) || sources.owned?.has(hit.id) || pickedIds.has(hit.id)) return false;
    if (avoidRecent && recent.has(hit.id)) return false;
    const artist = hit.artist.split(" / ")[0]!.trim().toLowerCase();
    if ((artists.get(artist) ?? 0) >= PER_ARTIST) return false;
    artists.set(artist, (artists.get(artist) ?? 0) + 1);
    pickedIds.add(hit.id);
    picked.push(hit);
    return true;
  };
  const roundRobin = (avoidRecent: boolean) => {
    const cursors = sources.similarBySeed.map(() => 0);
    let progressed = true;
    while (picked.length < TIDE_LIMIT && progressed) {
      progressed = false;
      sources.similarBySeed.forEach((pool, seed) => {
        while (picked.length < TIDE_LIMIT && cursors[seed]! < pool.length) {
          const hit = pool[cursors[seed]!]!;
          cursors[seed]! += 1;
          progressed = true;
          if (take(hit, avoidRecent)) break;
        }
      });
    }
  };
  roundRobin(true);
  for (const hit of sources.daily ?? []) if (picked.length < TIDE_LIMIT) take(hit, true);
  const fresh = picked.length;
  if (picked.length < TIDE_LIMIT) roundRobin(false);
  for (const hit of sources.daily ?? []) if (picked.length < TIDE_LIMIT) take(hit, false);

  if (picked.length === 0) {
    const favourites = ranked(events).slice(0, TIDE_LIMIT);
    if (favourites.length > 0) {
      return { hits: favourites, message: sources.signedIn ? "相似歌曲暂时没有拉到，先放你最近常听的。" : "登录后会按你听过的歌找新歌，先放你最近常听的。" };
    }
    if (sources.similarFailed) return { hits: [], message: sources.signedIn ? "相似歌曲暂时没有拉到。" : SIGNED_OUT_EMPTY };
    return { hits: [], message: sources.signedIn ? LOGGED_IN_EMPTY : SIGNED_OUT_EMPTY };
  }
  if (fresh < picked.length) return { hits: picked, message: "新歌不太够，混入了几首最近推过、你还没听的。" };
  return { hits: picked, message: null };
}

function weightedSample(pool: readonly (readonly [string, number])[], count: number, random: () => number): string[] {
  const rest = [...pool];
  const out: string[] = [];
  while (out.length < count && rest.length > 0) {
    const total = rest.reduce((sum, [, weight]) => sum + weight, 0);
    let roll = random() * total;
    let index = rest.length - 1;
    for (let i = 0; i < rest.length; i++) {
      roll -= rest[i]![1];
      if (roll <= 0) { index = i; break; }
    }
    out.push(rest[index]![0]);
    rest.splice(index, 1);
  }
  return out;
}

function sample<T>(values: readonly T[], count: number, random: () => number): T[] {
  const rest = [...values];
  const out: T[] = [];
  while (out.length < count && rest.length > 0) out.push(rest.splice(Math.floor(random() * rest.length), 1)[0]!);
  return out;
}
