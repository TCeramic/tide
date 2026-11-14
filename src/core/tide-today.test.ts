import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SearchHit } from "../shared/contract";
import { SIMILAR_API, buildTideToday, composeTideToday, countsAsSkip, isThin, likedTargetFromSession, nextTideBoundary, pickLikedPlaylistId, pickTideSeeds, tideDayKey, type ListenEvent } from "./tide-today";

function play(id: string, at: number, kind: ListenEvent["kind"] = "play"): ListenEvent {
  return { id, title: id, artist: "潮汐", durationMs: 1000, at, kind };
}

function hit(id: string, playable = true): SearchHit {
  return { id, title: id, artist: "喜欢", durationMs: 1000, playable };
}

describe("tide today", () => {
  it("explains an empty log before any similar songs exist", () => {
    const list = buildTideToday([], {});
    assert.deepEqual(list.hits, []);
    assert.match(list.message ?? "", /今日潮汐 · 探索/);
    assert.equal(isThin([]), true);
  });

  it("does not ask a logged-in user to log in when nothing similar comes back", () => {
    const list = buildTideToday([], { signedIn: true });
    assert.deepEqual(list.hits, []);
    assert.equal(list.message, "还没有收听记录，相似歌曲也没有找到。");
    assert.doesNotMatch(list.message ?? "", /登录/);
  });

  it("matches the classic name, a nickname liked list, and rejects lookalikes", () => {
    assert.equal(pickLikedPlaylistId([
      { id: "1", name: "华语" },
      { id: "2", name: "我喜欢的音乐" },
    ]), "2");
    assert.equal(pickLikedPlaylistId([
      { id: "3", name: "旅行" },
      { id: "4", name: "神音天2333喜欢的音乐" },
    ], "神音天2333"), "4");
    assert.equal(pickLikedPlaylistId([
      { id: "5", name: "喜欢的音乐合集" },
      { id: "6", name: "私人雷达" },
    ]), null);
    assert.equal(pickLikedPlaylistId([
      { id: "7", name: "别人喜欢的音乐", specialType: 0 },
      { id: "8", name: "红心", specialType: 5 },
    ]), "8");
  });

  it("reads a logged-in session and ignores a signed-out one", () => {
    assert.deepEqual(likedTargetFromSession({
      ok: true,
      state: "logged_in",
      user: { nickname: "神音天2333" },
      playlists: [
        { id: "11", name: "喜欢的音乐合集" },
        { id: "12", name: "神音天2333喜欢的音乐", specialType: 5 },
      ],
    }), { signedIn: true, playlistId: "12" });
    assert.deepEqual(likedTargetFromSession({
      ok: true,
      state: "logged_in",
      user: { nickname: "神音天2333" },
      playlists: [{ id: "13", name: "日推" }],
    }), { signedIn: true, playlistId: null });
    assert.deepEqual(likedTargetFromSession({
      ok: true,
      state: "signed_out",
      playlists: [{ id: "2", name: "我喜欢的音乐" }],
    }), { signedIn: false, playlistId: null });
  });

  it("keeps heard ids and adds unheard ids from similar songs, not a daily split", () => {
    const events = [
      play("1", 1),
      play("1", 2),
      play("2", 3),
      play("2", 4, "skip"),
      play("3", 5),
      play("4", 6),
      play("5", 7),
    ];
    assert.equal(isThin(events), false);
    assert.equal(SIMILAR_API, "simi_song");
    const list = buildTideToday(events, {
      signedIn: true,
      similar: Array.from({ length: 20 }, (_, i) => hit(String(100 + i))),
      daily: [hit("30"), hit("31")],
    });
    const ids = list.hits.map((item) => item.id);
    assert.ok(ids.includes("1"));
    assert.ok(ids.includes("100"));
    assert.equal(ids.length, 20);
    assert.equal(ids.includes("30"), false);
    assert.equal(list.hits.every((item) => item.playable), true);
  });

  it("uses daily recommend only when similar songs are scarce, and says so when they fail", () => {
    const scarce = buildTideToday([play("1", 1)], {
      signedIn: true,
      similar: [hit("1"), hit("2", false), hit("3")],
      daily: [hit("30")],
    });
    assert.deepEqual(scarce.hits.map((item) => item.id), ["1", "2", "3", "30"]);
    const failed = buildTideToday([play("1", 1)], { signedIn: true, similarFailed: true });
    assert.match(failed.message ?? "", /相似歌曲暂时没有拉到/);
  });

  it("counts an early exit while the track is still starting, and not a finished listen", () => {
    assert.equal(countsAsSkip("playing", 29_999), true);
    assert.equal(countsAsSkip("loading", 0), true);
    assert.equal(countsAsSkip("playing", 30_000), false);
    assert.equal(countsAsSkip("paused", 0), false);
  });
});

describe("tide today · daily explore", () => {
  const song = (id: string, artist = `A${id}`): SearchHit => ({ id, title: `Song ${id}`, artist, durationMs: 200_000, playable: true });
  const at = (id: string, ms: number, kind: "play" | "skip" = "play"): ListenEvent => ({ id, title: "t", artist: "a", durationMs: 1, at: ms, kind });

  it("keys the day by local 06:00 and finds the next boundary", () => {
    assert.equal(tideDayKey(new Date(2026, 10, 14, 5, 59)), "2026-11-13");
    assert.equal(tideDayKey(new Date(2026, 10, 14, 6, 0)), "2026-11-14");
    assert.equal(tideDayKey(new Date(2026, 0, 1, 1)), "2025-12-31");
    assert.deepEqual(nextTideBoundary(new Date(2026, 10, 14, 5)), new Date(2026, 10, 14, 6));
    assert.deepEqual(nextTideBoundary(new Date(2026, 10, 14, 6)), new Date(2026, 10, 15, 6));
  });

  it("seeds from liked, recent, unskipped listens and never from skipped ones", () => {
    const now = 100 * 86_400_000;
    const events = [at("1", now - 1000), at("1", now - 2000), at("2", now - 3000), at("2", now - 2500, "skip"), at("3", now - 90 * 86_400_000)];
    const seeds = pickTideSeeds(events, ["50", "51", "52"], () => 0.5, now, 4);
    assert.ok(seeds.includes("1"));
    assert.ok(!seeds.includes("2"), "a skipped track outweighs one play");
    assert.ok(!seeds.includes("3"), "listens older than the window are ignored");
    assert.equal(seeds.length, 4);
    assert.equal(seeds.filter((id) => id.startsWith("5")).length, 3, "liked tracks fill the remaining seats");
  });

  it("offers only unheard, unowned songs, rotates seeds and caps each artist at two", () => {
    const list = composeTideToday([at("1", 1)], {
      similarBySeed: [
        [song("1"), song("10", "X"), song("11", "X"), song("12", "X"), song("13")],
        [song("20"), song("21"), song("90")],
      ],
      owned: new Set(["90"]),
      signedIn: true,
    });
    assert.deepEqual(list.hits.map((hit) => hit.id), ["10", "20", "11", "21", "13"]);
    assert.equal(list.message, null);
  });

  it("avoids songs handed out recently unless the pool runs dry, and says so", () => {
    const pool = [song("10"), song("11"), song("12")];
    const fresh = composeTideToday([], { similarBySeed: [pool], recent: new Set(["11"]), signedIn: true });
    assert.deepEqual(fresh.hits.map((hit) => hit.id), ["10", "12", "11"]);
    assert.match(fresh.message ?? "", /最近推过/);
  });

  it("falls back to recent favourites when nothing similar comes back", () => {
    const events: ListenEvent[] = [{ id: "5", title: "Fav", artist: "Me", durationMs: 1, at: 1, kind: "play" }];
    const list = composeTideToday(events, { similarBySeed: [], signedIn: false });
    assert.deepEqual(list.hits.map((hit) => hit.id), ["5"]);
  });
});
