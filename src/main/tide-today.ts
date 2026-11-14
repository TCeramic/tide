import { composeTideToday, likedTargetFromSession, pickTideSeeds, readTideHits, type ListenEvent } from "../core/tide-today";
import type { SearchHit, TideToday } from "../shared/contract";
import { loopbackJson } from "./session-host";
import { normalizeArtworkUrl } from "../core/artwork";

/**
 * 今日潮汐 · 探索.
 * Seeds are drawn from recent listens (plus a couple of liked tracks), each seed's
 * `simi_song` neighbours (`GET /similar`) make up the list, and daily recommend only
 * fills what the similar pools cannot. `recent` holds ids handed out in the last few days.
 */
export async function loadTideToday(
  port: number | null,
  events: readonly ListenEvent[],
  recent: ReadonlySet<string> = new Set(),
): Promise<TideToday> {
  const session = port == null ? null : await loopbackJson(port, "GET", "/session");
  const target = likedTargetFromSession(session);
  const liked = target.signedIn && target.playlistId ? await likedTracks(port, target.playlistId) : [];
  const seeds = pickTideSeeds(events, liked.filter((hit) => hit.playable).map((hit) => hit.id));

  const similarBySeed: SearchHit[][] = [];
  let similarFailed = false;
  if (target.signedIn) {
    const bodies = await Promise.all(seeds.map((id) => loopbackJson(port, "GET", `/similar?id=${encodeURIComponent(id)}`).catch(() => null)));
    for (const body of bodies) {
      if (!isOk(body)) similarFailed = true;
      similarBySeed.push(readTideHits(body));
    }
  }

  const likedIds = new Set(liked.map((hit) => hit.id));
  const known = new Set([...recent, ...likedIds]);
  const freshSimilar = similarBySeed.flat().filter((hit) => !known.has(hit.id)).length;
  let daily: SearchHit[] = [];
  if (target.signedIn && freshSimilar < 30) {
    const body = await loopbackJson(port, "GET", "/recommend/daily").catch(() => null);
    if (isOk(body)) daily = readTideHits(body);
  }

  const list = composeTideToday(events, { similarBySeed, daily, recent, owned: likedIds, signedIn: target.signedIn, similarFailed });

  const missing = list.hits.filter(hit => !hit.cover).map(hit => hit.id);
  if (port != null && missing.length > 0) {
    const response = await loopbackJson(port, "GET", `/artwork?ids=${missing.join(",")}`).catch(() => null);
    const covers = response && typeof response === "object" ? (response as { covers?: Record<string, unknown> }).covers : null;
    if (covers && typeof covers === "object") for (const hit of list.hits) {
      const cover = normalizeArtworkUrl(covers[hit.id]);
      if (!hit.cover && cover) hit.cover = cover;
    }
  }
  return { ok: true, hits: list.hits, message: list.message };
}

async function likedTracks(port: number | null, playlistId: string): Promise<SearchHit[]> {
  if (port == null) return [];
  const body = await loopbackJson(port, "GET", `/playlist/tracks?id=${encodeURIComponent(playlistId)}`).catch(() => null);
  return readTideHits(body);
}

function isOk(body: unknown): boolean {
  return Boolean(body && typeof body === "object" && (body as { ok?: unknown }).ok === true);
}
