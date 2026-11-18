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
  // Session (cached server-side) and the liked id list load together; the liked songs only
  // serve as seeds and as "already yours", so their ids are enough.
  const [session, likedBody] = port == null ? [null, null] : await Promise.all([
    loopbackJson(port, "GET", "/session"),
    loopbackJson(port, "GET", "/liked").catch(() => null),
  ]);
  const target = likedTargetFromSession(session);
  const likedList = likedBody && typeof likedBody === "object" && Array.isArray((likedBody as { ids?: unknown }).ids)
    ? ((likedBody as { ids: unknown[] }).ids.filter((id): id is string => typeof id === "string" && /^\d{1,20}$/.test(id)))
    : [];
  const seeds = pickTideSeeds(events, likedList);

  const similarBySeed: SearchHit[][] = [];
  let similarFailed = false;
  if (target.signedIn) {
    const bodies = await Promise.all(seeds.map((id) => loopbackJson(port, "GET", `/similar?id=${encodeURIComponent(id)}`).catch(() => null)));
    for (const body of bodies) {
      if (!isOk(body)) similarFailed = true;
      similarBySeed.push(readTideHits(body));
    }
  }

  const likedIds = new Set(likedList);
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

function isOk(body: unknown): boolean {
  return Boolean(body && typeof body === "object" && (body as { ok?: unknown }).ok === true);
}
