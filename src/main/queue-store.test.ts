import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import { PlaybackMachine } from "../core/playback/machine";
import { QueueStore, parseSavedQueue } from "./queue-store";

const track = (id: string, durationMs = 200_000) => ({ id, title: `Song ${id}`, artist: "Artist", durationMs, cover: "https://p1.music.126.net/a.jpg" });

it("saves the queue, position and modes and restores them paused after a restart", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tide-queue-"));
  try {
    const file = path.join(dir, "playback-queue.json");
    const before = new PlaybackMachine();
    before.setQueue([track("1"), track("2"), track("3")], 1);
    before.setRepeat("one");
    before.seek(83_000);
    new QueueStore(file).flush(before.getState());

    const after = new PlaybackMachine();
    const restored = after.restore(new QueueStore(file).read()!);
    assert.equal(restored.status, "paused");
    assert.deepEqual(restored.queue.map((row) => row.id), ["1", "2", "3"]);
    assert.equal(restored.index, 1);
    assert.equal(restored.positionMs, 83_000);
    assert.equal(restored.repeat, "one");
    assert.equal(restored.queue[0]!.cover, "https://p1.music.126.net/a.jpg");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it("rejects damaged files and clamps a position past the end of the song", () => {
  assert.equal(parseSavedQueue({ queue: "nope" }), null);
  assert.equal(parseSavedQueue({ queue: [{ id: 3 }] }), null);
  const saved = parseSavedQueue({ queue: [track("9", 60_000)], index: 7, positionMs: 999_999, repeat: "loop" })!;
  assert.equal(saved.index, 0);
  assert.equal(saved.repeat, "all");
  assert.equal(new PlaybackMachine().restore(saved).positionMs, 59_000);
});
