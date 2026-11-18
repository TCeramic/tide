import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outdir = path.join(root, "dist-test");
const entryPoints = [
  "src/main/update-feed.test.ts",
  "src/core/custom-palette.test.ts",
  "src/renderer/view.test.ts",
  "src/renderer/session-history.test.ts",
  "src/renderer/play-recent.test.ts",
  "src/renderer/point-formations.test.ts",
  "src/renderer/lyric-stage/lines.test.ts",
  "src/renderer/lyric-stage/index.test.ts",
  "src/renderer/audio-clock.test.ts",
  "src/core/ttml.test.ts",
  "src/core/ai-assist.test.ts",
  "src/main/tide-today.test.ts",
  "src/main/today-store.test.ts",
  "src/main/queue-store.test.ts",
  "src/core/artwork.test.ts",
  "src/core/playback/machine.test.ts",
  "src/core/playback/order.test.ts",
  "src/core/playback/queue-edit.test.ts",
  "src/core/audio-level.test.ts",
  "src/core/media-keys.test.ts",
  "src/core/playback/hits.test.ts",
  "src/core/playlist-pages.test.ts",
  "src/core/explore-queue.test.ts",
  "src/core/lyrics.test.ts",
  "src/core/desk-lyrics.test.ts",
  "src/core/performance.test.ts",
  "src/core/titlebar.test.ts",
  "src/core/proof-catalog.test.ts",
  "src/core/local-library.test.ts",
  "src/api/cookie.test.ts",
  "src/api/netease.test.ts",
  "src/api/server.test.ts",
  "src/api/session.test.ts",
  "src/main/settings.test.ts",
  "src/main/tide-playlists.test.ts",
  "src/core/tide-today.test.ts",
  "src/main/listen-log.test.ts",
  "src/core/command-bus.test.ts",
  "src/main/bus-files.test.ts",
  "src/main/command-server.test.ts",
  "src/renderer/shell.test.ts",
  "src/renderer/contrast.test.ts",
];

await mkdir(outdir, { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints,
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  outdir,
  outbase: "src",
  sourcemap: true,
  external: ["node:test", "node:assert/strict", "NeteaseCloudMusicApi"],
  logLevel: "info",
});

const tests = entryPoints.map((entry) =>
  path.join(outdir, entry.slice("src/".length).replace(/\.ts$/, ".js")),
);

const result = spawnSync(process.execPath, ["--test", ...tests], {
  cwd: root,
  stdio: "inherit",
});

process.exit(result.status ?? 1);
