import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { TodayStore } from "./today-store";
const list = (...ids: string[]) => ({ ok: true as const, hits: ids.map((id) => ({ id, title: "Song", artist: "Artist", durationMs: 1000, playable: true })), message: null });
const withFile = (run: (file: string) => void) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tide-today-"));
  try { run(path.join(dir, "today.json")); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

it("refresh replaces the persisted daily snapshot and survives recreation", () => withFile((file) => {
  const day = new Date(2026, 9, 16, 12);
  const store = new TodayStore(file); store.replace(list("1"), day); store.replace(list("2"), day);
  assert.deepEqual(store.read(day)?.hits.map(h => h.id), ["2"]);
  const restored = new TodayStore(file); assert.deepEqual(restored.read(day)?.hits.map(h => h.id), ["2"]);
  assert.equal(restored.read(new Date(2026, 9, 17, 7)), null);
  const returned = store.read(day)!; returned.hits[0]!.id = "99"; assert.equal(store.read(day)?.hits[0]?.id, "2");
  store.replace({ ok: true, hits: [], message: null }, day); assert.equal(store.read(day)?.hits[0]?.id, "2");
}));

it("the tide day turns over at 06:00 local time, not midnight", () => withFile((file) => {
  const store = new TodayStore(file);
  store.replace(list("1"), new Date(2026, 9, 16, 22));
  assert.deepEqual(store.read(new Date(2026, 9, 17, 2))?.hits.map(h => h.id), ["1"]);
  assert.deepEqual(store.read(new Date(2026, 9, 17, 5, 59))?.hits.map(h => h.id), ["1"]);
  assert.equal(store.read(new Date(2026, 9, 17, 6, 0)), null);
}));

it("remembers a week of handed-out ids across restarts and forgets older days", () => withFile((file) => {
  const store = new TodayStore(file);
  for (let d = 1; d <= 9; d++) store.replace(list(String(d), String(100 + d)), new Date(2026, 9, d, 12));
  store.replace(list("200"), new Date(2026, 9, 9, 13));
  const recent = new TodayStore(file).recent();
  assert.ok(recent.has("9") && recent.has("200"), "today's earlier and current lists are both remembered");
  assert.ok(recent.has("3") && !recent.has("2") && !recent.has("1"), "only the last seven tide days are kept");
}));

it("treats a version 1 midnight snapshot as stale but still avoids its songs", () => withFile((file) => {
  fs.writeFileSync(file, JSON.stringify({ day: "2026-10-16", hits: list("7").hits, message: null }));
  const store = new TodayStore(file);
  assert.equal(store.read(new Date(2026, 9, 16, 12)), null);
  assert.ok(store.recent().has("7"));
}));
