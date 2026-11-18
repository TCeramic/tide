import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CookieStore } from "./cookie";
import { createNeteaseClient, type NeteaseClient } from "./netease";
import { parseLrc, parseYrc } from "../core/lyrics";
import { isLocalId } from "../core/local-library";
import { LocalLibrary } from "./local-library";
import { asFailure, SessionError, SessionService } from "./session";
import { API_READY_PREFIX, DEFAULT_API_PORT, TIDE_VERSION, type SearchHit } from "../shared/contract";
import { createCommunityLyrics } from "./community-lyrics";
import { SourceRegistry, SourceStore } from "./sources/index";
import { parseTrackId, type SourceTrack } from "./sources/types";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/** Third-party CDNs often check the referer; the relay sends the one their web player uses. */
const RELAY_REFERER: Record<string, string | undefined> = {
  tx: "https://y.qq.com/",
  kw: "https://www.kuwo.cn/",
  kg: "https://www.kugou.com/",
};

interface RelayedStream {
  url: string;
  referer?: string;
}

/** Shown in the settings panel as a starting point for a custom source. */
const SAMPLE_MANIFEST = {
  id: "my-meting",
  name: "我的 Meting 音源",
  version: 1,
  apiVersion: 1,
  transport: "meting",
  endpoint: "https://api.example.com/meting/api",
  server: "netease",
};

export interface TideApiOptions {
  /** `undefined` reads TIDE_COOKIE_FILE. `null` keeps the cookie in memory. */
  cookieFile?: string | null;
  netease?: NeteaseClient;
  /** Start the first session (and the NetEase signing bootstrap) as soon as the server exists. */
  prewarm?: boolean;
}

/**
 * Loopback API for 潮汐 Tide.
 * NeteaseCloudMusicApi is called from these routes only. The process stays
 * on 127.0.0.1 and does not publish that package's full route list.
 */
export function createTideApiServer(options: TideApiOptions = {}): http.Server {
  const cookieFile = options.cookieFile === undefined ? (process.env.TIDE_COOKIE_FILE ?? null) : options.cookieFile;
  let netease = options.netease ?? null;
  const session = new SessionService(new CookieStore(cookieFile), {
    qrKey: () => client().qrKey(),
    qrImage: (key) => client().qrImage(key),
    qrCheck: (key) => client().qrCheck(key),
    loginStatus: (cookie) => client().loginStatus(cookie),
    playlists: (cookie, uid) => client().playlists(cookie, uid),
    search: (keywords, cookie) => client().search(keywords, cookie),
    songUrl: (id, cookie, level) => client().songUrl(id, cookie, level),
    playlistTracks: (id, cookie, offset) => client().playlistTracks(id, cookie, offset),
    dailySongs: (cookie) => client().dailySongs(cookie),
    radarId: (cookie) => client().radarId(cookie),
    recommendedPlaylists: (cookie, limit) => client().recommendedPlaylists(cookie, limit),
    similarSongs: (id, cookie) => client().similarSongs(id, cookie),
    searchKind: (keywords, type, cookie, offset) => client().searchKind(keywords, type, cookie, offset),
    artistSongs: (id, cookie, offset) => client().artistSongs(id, cookie, offset),
    artistPage: (id, cookie) => client().artistPage!(id, cookie),
    artistAlbums: (id, cookie, offset) => client().artistAlbums!(id, cookie, offset),
    albumTracks: (id, cookie) => client().albumTracks(id, cookie),
    lyric: (id, cookie) => client().lyric(id, cookie),
    lyricNew: (id, cookie) => client().lyricNew(id, cookie),
    personalFm: (cookie) => client().personalFm(cookie),
    fmTrash: (id, cookie) => client().fmTrash(id, cookie),
    refreshLogin: (cookie) => client().refreshLogin(cookie),
    likeSong: (id, like, cookie) => client().likeSong(id, like, cookie),
    likedIds: (uid, cookie) => client().likedIds(uid, cookie),
    collectSong: (playlistId, trackId, cookie) => client().collectSong(playlistId, trackId, cookie),
    songArtwork: (ids, cookie) => client().songArtwork?.(ids, cookie) ?? Promise.resolve({}),
    createCloudPlaylist: (name, cookie) => {
      const create = client().createCloudPlaylist;
      if (!create) throw new Error("云端歌单创建暂不可用");
      return create(name, cookie);
    },
    syncCloudPlaylist: (input, cookie) => {
      const sync = client().syncCloudPlaylist;
      if (!sync) throw new Error("云端歌单同步暂不可用");
      return sync(input, cookie);
    },
  }, options.netease ? undefined : createCommunityLyrics());

  function client(): NeteaseClient {
    if (!netease) netease = createNeteaseClient();
    return netease;
  }
  const library = new LocalLibrary(process.env.TIDE_LIBRARY_FILE ?? "");
  // Only URLs resolved by the music service can enter this bounded relay.
  const streams = new Map<string, RelayedStream>();
  const sources = new SourceRegistry(new SourceStore(process.env.TIDE_SOURCES_FILE ?? null));

  if (options.prewarm) setTimeout(() => { void session.snapshot().catch(() => undefined); }, 0);
  return http.createServer((req, res) => {
    void route(req, res, session, library, streams, sources).catch((error: unknown) => {
      if (res.headersSent) return;
      if (error instanceof SessionError) {
        writeJson(res, error.status, asFailure(error));
        return;
      }
      if (error instanceof Error && (error.message === "bad_json" || error.message === "body_too_large")) {
        writeJson(res, 400, { ok: false, error: error.message, message: "请求格式不正确" });
        return;
      }
      writeJson(res, 502, { ok: false, error: "upstream", message: "网易云接口暂不可用，请稍后再试" });
    });
  });
}

async function route(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  session: SessionService,
  library: LocalLibrary,
  streams: Map<string, RelayedStream>,
  sources: SourceRegistry,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const pathname = url.pathname;
  if(pathname==='/local/audio'||pathname.startsWith('/media/'))res.setHeader('Access-Control-Allow-Origin','*');
  if(req.method==='GET'&&pathname.startsWith('/media/')){
    const entry=streams.get(pathname.slice(7));
    if(!entry){writeJson(res,404,{ok:false,error:'missing'});return;}
    const abort=new AbortController(),timeout=setTimeout(()=>abort.abort(),30000);
    const cancel=()=>abort.abort();res.on('close',cancel);
    try{
      const upstreamHeaders: Record<string,string> = { "User-Agent": BROWSER_UA };
      if (req.headers.range) upstreamHeaders.Range = req.headers.range;
      if (entry.referer) upstreamHeaders.Referer = entry.referer;
      const upstream=await fetch(entry.url,{headers:upstreamHeaders,signal:abort.signal});
      clearTimeout(timeout);
      if(!upstream.ok||!upstream.body){writeJson(res,502,{ok:false,error:'upstream'});return;}
      res.statusCode=upstream.status;
      for(const key of ['content-type','content-length','content-range','accept-ranges']){const value=upstream.headers.get(key);if(value)res.setHeader(key,value);}
      res.setHeader('Cache-Control','no-store');
      await pipeline(Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream),res);
    }finally{clearTimeout(timeout);res.off('close',cancel);}
    return;
  }

  if (req.method === "GET" && pathname === "/health") {
    writeJson(res, 200, { ok: true, service: "tide", version: TIDE_VERSION });
    return;
  }
  if (req.method === "GET" && pathname === "/session") {
    writeJson(res, 200, await session.snapshot(url.searchParams.get("fresh") === "1"));
    return;
  }
  if (req.method === "POST" && pathname === "/session/logout") {
    writeJson(res, 200, session.logout());
    return;
  }
  if (req.method === "POST" && pathname === "/session/cookie") {
    const body = await readJson(req);
    const cookie = body && typeof body === "object" ? (body as { cookie?: unknown }).cookie : undefined;
    if (typeof cookie !== "string") {
      writeJson(res, 400, { ok: false, error: "missing_music_u", message: "Cookie 里需要有 MUSIC_U" });
      return;
    }
    writeJson(res, 200, await session.saveCookie(cookie));
    return;
  }
  if (req.method === "POST" && pathname === "/session/qr/start") {
    writeJson(res, 200, await session.startQr());
    return;
  }
  if (req.method === "GET" && pathname === "/session/qr/check") {
    writeJson(res, 200, await session.checkQr(url.searchParams.get("key") ?? ""));
    return;
  }
  if (pathname === "/sources" || pathname.startsWith("/sources/")) {
    await handleSources(req, res, url, sources, session);
    return;
  }
  if (req.method === "GET" && pathname === "/local/tracks") {
    writeJson(res, 200, { ok: true, hits: library.list() });
    return;
  }
  if (req.method === "GET" && pathname === "/local/audio") {
    const track = library.find(url.searchParams.get("id") ?? "");
    if (!track) {
      writeJson(res, 404, { ok: false, error: "missing", message: "本地曲目不在库里" });
      return;
    }
    streamFile(req, res, track.file);
    return;
  }
  if(req.method==="POST"&&pathname==="/tide-playlist/link"){const id=await session.linkTidePlaylist(await readJson(req));writeJson(res,200,{ok:true,id});return;}
  if(req.method==="POST"&&pathname==="/tide-playlist/sync"){const message=await session.syncTidePlaylist(await readJson(req,2_000_000));writeJson(res,200,{ok:true,message});return;}
  if (req.method === "GET" && pathname === "/search") {
    const type = Number(url.searchParams.get("type") ?? "1");
    const keywords = url.searchParams.get("keywords") ?? "";
    const rawOffset=Number(url.searchParams.get("offset")??0);
    const offset=Number.isFinite(rawOffset)?Math.max(0,Math.trunc(rawOffset)):0;
    const wanted = url.searchParams.get("source") ?? "netease";
    if (wanted !== "netease") {
      const provider = sources.get(wanted);
      if (!provider) {
        writeJson(res, 404, { ok: false, error: "unknown_source", message: "没有这个音源" });
        return;
      }
      const empty = { ok: true, kind: "songs", source: wanted, hits: [], artists: [], albums: [], offset, nextOffset: offset, hasMore: false, cloud: true };
      if (type !== 1 || keywords.trim().length === 0) {
        writeJson(res, 200, empty);
        return;
      }
      try {
        const page = await provider.search(keywords, offset, 30);
        writeJson(res, 200, {
          ok: true,
          kind: "songs",
          source: wanted,
          hits: page.tracks.map(toSearchHit),
          artists: [],
          albums: [],
          offset,
          nextOffset: page.nextOffset,
          hasMore: page.hasMore,
          cloud: true,
        });
      } catch (error) {
        writeJson(res, 200, { ...empty, cloud: false, message: error instanceof Error ? error.message : "音源请求失败" });
      }
      return;
    }
    const local = type === 1 && offset===0 ? library.search(keywords) : [];
    try {
      const page = await session.searchCatalog(keywords, type,offset);
      const hits = type === 1 ? [...local, ...page.hits] : page.hits;
      writeJson(res, 200, { ok: true, ...page, hits, cloud: true });
    } catch (error) {
      if (error instanceof SessionError && (error.error === "signed_out" || error.error === "upstream")) {
        writeJson(res, 200, {
          ok: true,
          kind: "songs",
          hits: local,
          artists: [],
          albums: [],
          cloud: false,offset,nextOffset:offset,hasMore:false,
        });
        return;
      }
      throw error;
    }
    return;
  }
  if (req.method === "GET" && pathname === "/similar") {
    const hits = await session.similarSongs(url.searchParams.get("id") ?? "");
    writeJson(res, 200, { ok: true, hits, source: "simi_song" });
    return;
  }
  if (req.method === "GET" && pathname === "/artist/songs") {
    const id = url.searchParams.get("id") ?? "";
    const rawOffset = Number(url.searchParams.get("offset") ?? 0);
    const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? Math.min(rawOffset, 5000) : 0;
    const hits = await session.artistSongs(id, offset);
    writeJson(res, 200, { ok: true, kind: "songs", hits, artists: [], albums: [], offset, nextOffset: offset + hits.length, hasMore: hits.length === 100 });
    return;
  }
  if (req.method === "GET" && pathname === "/artist/page") {
    writeJson(res, 200, { ok: true, ...(await session.artistPage(url.searchParams.get("id") ?? "")) });
    return;
  }
  if (req.method === "GET" && pathname === "/artist/albums") {
    const rawOffset = Number(url.searchParams.get("offset") ?? 0);
    const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? Math.min(rawOffset, 2000) : 0;
    writeJson(res, 200, { ok: true, ...(await session.artistAlbums(url.searchParams.get("id") ?? "", offset)) });
    return;
  }
  if (req.method === "GET" && pathname === "/album/tracks") {
    const hits = await session.albumTracks(url.searchParams.get("id") ?? "");
    writeJson(res, 200, { ok: true, kind: "songs", hits, artists: [], albums: [] });
    return;
  }
  if (req.method === "GET" && pathname === "/lyric") {
    const trackId = url.searchParams.get("id") ?? "";
    const parsed = parseTrackId(trackId);
    if (parsed.source !== "netease") {
      const provider = sources.get(parsed.source);
      if (!provider) {
        writeJson(res, 404, { ok: false, error: "unknown_source", message: "没有这个音源" });
        return;
      }
      const result = await provider.lyric(parsed.nativeId);
      writeJson(res, 200, {
        ok: true,
        trackId,
        source: parsed.source,
        credits: [],
        lines: parseLrc(result.lrc),
        translation: result.translation ? parseLrc(result.translation) : [],
        romaji: [],
        yrc: [],
      });
      return;
    }
    const bundle = await session.lyric(trackId);
    const ytlrc = parseYrc(bundle.ytlrc);
    writeJson(res, 200, {
      ok: true,
      trackId,
      source: bundle.source ?? "netease",
      credits: bundle.credits ?? [],
      lines: parseLrc(bundle.lyric),
      translation: ytlrc.length > 0
        ? ytlrc.map((row) => ({ timeMs: row.timeMs, text: row.text }))
        : parseLrc(bundle.translation),
      romaji: parseLrc(bundle.romaji),
      yrc: parseYrc(bundle.yrc),
    });
    return;
  }
  if (req.method === "GET" && pathname === "/artwork") {
    const covers = await session.songArtwork((url.searchParams.get("ids") ?? "").split(","));
    writeJson(res, 200, { ok: true, covers });
    return;
  }
  if (req.method === "GET" && pathname === "/personal/fm") {
    const hits = await session.personalFm();
    writeJson(res, 200, { ok: true, kind: "songs", hits, artists: [], albums: [] });
    return;
  }
  if (req.method === "POST" && pathname === "/fm/trash") {
    const body = await readJson(req);
    const record = body && typeof body === "object" ? body as { id?: unknown } : {};
    const message = await session.fmTrash(typeof record.id === "string" ? record.id : "");
    writeJson(res, 200, { ok: true, message });
    return;
  }
  if (req.method === "POST" && pathname === "/song/like") {
    const body = await readJson(req);
    const record = body && typeof body === "object" ? body as { id?: unknown; like?: unknown } : {};
    const outcome = await session.likeSong(
      typeof record.id === "string" ? record.id : "",
      record.like !== false,
    );
    writeJson(res, 200, { ok: true, message: outcome.message, liked: outcome.liked });
    return;
  }
  if (req.method === "GET" && pathname === "/liked") {
    const liked = await session.likedSnapshot();
    writeJson(res, 200, { ok: true, ...liked });
    return;
  }
  if (req.method === "POST" && pathname === "/song/collect") {
    const body = await readJson(req);
    const record = body && typeof body === "object" ? body as { playlistId?: unknown; trackId?: unknown } : {};
    const message = await session.collectSong(
      typeof record.playlistId === "string" ? record.playlistId : "",
      typeof record.trackId === "string" ? record.trackId : "",
    );
    writeJson(res, 200, { ok: true, message });
    return;
  }
  if (req.method === "GET" && pathname === "/song/url") {
    const songId = url.searchParams.get("id") ?? "";
    if (isLocalId(songId)) {
      const track = library.find(songId);
      const port = req.socket.localPort;
      writeJson(res, track ? 200 : 404, track ? {
        ok: true,
        url: `http://127.0.0.1:${port}/local/audio?id=${encodeURIComponent(songId)}`,
        signedOut: false,
        level: "standard",
        requested: "standard",
      } : { ok: false, error: "missing", message: "本地曲目不在库里" });
      return;
    }
    const requestedLevel = url.searchParams.get("level");
    const parsed = parseTrackId(songId);
    if (parsed.source !== "netease") {
      const provider = sources.get(parsed.source);
      if (!provider) {
        writeJson(res, 404, { ok: false, error: "unknown_source", message: "没有这个音源" });
        return;
      }
      const media = await provider.media(parsed.nativeId, requestedLevel ?? "exhigh");
      let thirdUrl = media.url;
      if (thirdUrl) {
        const token = randomUUID();
        streams.set(token, { url: thirdUrl, referer: RELAY_REFERER[parsed.source] });
        while (streams.size > 128) streams.delete(streams.keys().next().value!);
        thirdUrl = `http://127.0.0.1:${req.socket.localPort}/media/${token}`;
      }
      writeJson(res, 200, {
        ok: true,
        url: thirdUrl,
        signedOut: media.signedOut,
        level: media.level,
        requested: requestedLevel ?? "exhigh",
        source: parsed.source,
        message: media.signedOut
          ? `${provider.name}需要登录后才能播放，去设置里的音源页登录。`
          : thirdUrl
            ? undefined
            : `${provider.name}没有返回播放地址，这首可能没有版权，换一首或换个音源试试。`,
      });
      return;
    }
    const media = await session.mediaUrl(songId, requestedLevel);
    let mediaUrl=media.url;
    if(mediaUrl){const token=randomUUID();streams.set(token,{url:mediaUrl});while(streams.size>128)streams.delete(streams.keys().next().value!);mediaUrl=`http://127.0.0.1:${req.socket.localPort}/media/${token}`;}
    writeJson(res, 200, {
      ok: true,
      url: mediaUrl,
      signedOut: media.signedOut,
      level: media.level,
      requested: media.requested,
    });
    return;
  }
  if (req.method === "GET" && pathname === "/playlist/tracks") {
    const id = url.searchParams.get("id") ?? "";
    const rawOffset = Number(url.searchParams.get("offset") ?? 0);
    const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
    const hits = (await session.playlistTracks(id, offset)).slice(0, 100);
    writeJson(res, 200, { ok: true, kind: "songs", hits, artists: [], albums: [], loaded: hits.length, source: { playlistId: id, offset: offset + hits.length, hasMore: hits.length === 100 } });
    return;
  }
  if (req.method === "GET" && pathname === "/recommend/daily") {
    const hits = await session.dailySongs();
    writeJson(res, 200, { ok: true, kind: "songs", hits, artists: [], albums: [] });
    return;
  }
  if (req.method === "GET" && pathname === "/recommend/playlists") {
    const requested = Number(url.searchParams.get("limit") ?? 8);
    const limit = Number.isSafeInteger(requested) && requested > 0 && requested <= 30 ? requested : 8;
    writeJson(res, 200, { ok: true, playlists: await session.recommendedPlaylists(limit) });
    return;
  }
  if (req.method === "GET" && pathname === "/recommend/radar") {
    const hits = await session.radarSongs();
    writeJson(res, 200, { ok: true, kind: "songs", hits, artists: [], albums: [] });
    return;
  }
  if (pathname === "/session" || pathname.startsWith("/session/")) {
    writeJson(res, 405, { ok: false, error: "method", message: "请求方法不对" });
    return;
  }
  writeJson(res, 404, { ok: false, error: "not_found", message: "没有这个接口" });
}

function readJson(req: http.IncomingMessage,max=32_768): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > max) {
        reject(new Error("body_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("bad_json"));
      }
    });
    req.on("error", () => reject(new Error("bad_json")));
  });
}

function streamFile(req: http.IncomingMessage, res: http.ServerResponse, filePath: string): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch {
    writeJson(res, 404, { ok: false, error: "missing", message: "本地文件找不到了" });
    return;
  }
  const mime = filePath.toLowerCase().endsWith(".flac")
    ? "audio/flac"
    : filePath.toLowerCase().endsWith(".wav")
      ? "audio/wav"
      : filePath.toLowerCase().endsWith(".ogg")
        ? "audio/ogg"
        : filePath.toLowerCase().endsWith(".m4a") || filePath.toLowerCase().endsWith(".aac")
          ? "audio/mp4"
          : "audio/mpeg";
  const size = stat.size;
  const range = req.headers.range;
  if (range && /^bytes=\d+-\d*$/.test(range)) {
    const [startText, endText] = range.replace("bytes=", "").split("-");
    const start = Number(startText);
    const end = endText ? Number(endText) : size - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end >= size || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      "Content-Type": mime,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    "Content-Type": mime,
    "Content-Length": size,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
  });
  fs.createReadStream(filePath).pipe(res);
}

function toSearchHit(track: SourceTrack): SearchHit {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    durationMs: track.durationMs,
    playable: track.playable,
    albumTitle: track.album,
    cover: track.cover,
  };
}

interface Scannable {
  scanStart?: () => Promise<{ key: string; image: string }>;
  scanCheck?: (key: string) => Promise<{ state: string; status?: unknown }>;
  currentCookie?: () => string;
}

/** /sources*: the picker, cookie import, QQ scan login and custom manifests. */
async function handleSources(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  sources: SourceRegistry,
  session: SessionService,
): Promise<void> {
  const pathname = url.pathname;

  if (req.method === "GET" && pathname === "/sources") {
    const snapshot = await session.snapshot();
    writeJson(res, 200, { ok: true, sources: sources.list(snapshot.state === "logged_in") });
    return;
  }
  if (req.method === "GET" && pathname === "/sources/template") {
    writeJson(res, 200, { ok: true, manifest: SAMPLE_MANIFEST });
    return;
  }
  if (req.method === "GET" && pathname === "/sources/custom") {
    writeJson(res, 200, { ok: true, manifests: sources.customManifests() });
    return;
  }
  if (req.method === "POST" && pathname === "/sources/custom") {
    const body = await readJson(req);
    const candidate = body && typeof body === "object" && "manifest" in body
      ? (body as { manifest?: unknown }).manifest
      : body;
    try {
      const saved = sources.addCustom(candidate);
      writeJson(res, 200, { ok: true, manifest: saved });
    } catch (error) {
      writeJson(res, 400, { ok: false, error: "invalid_manifest", message: error instanceof Error ? error.message : "清单格式不正确" });
    }
    return;
  }
  if (req.method === "POST" && pathname === "/sources/custom/delete") {
    const body = await readJson(req);
    const id = body && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
    if (typeof id !== "string" || !sources.removeCustom(id)) {
      writeJson(res, 404, { ok: false, error: "missing", message: "没有这个自定义音源" });
      return;
    }
    writeJson(res, 200, { ok: true });
    return;
  }
  if (req.method === "POST" && pathname === "/sources/cookie") {
    const body = await readJson(req);
    const record = body && typeof body === "object" ? body as { id?: unknown; cookie?: unknown } : {};
    const cookie = typeof record.cookie === "string" ? record.cookie.trim() : "";
    if (typeof record.id !== "string" || cookie.length === 0) {
      writeJson(res, 400, { ok: false, error: "missing_cookie", message: "把浏览器里复制的 Cookie 整段粘进来" });
      return;
    }
    const status = await sources.saveCookie(record.id, cookie);
    if (!status) {
      writeJson(res, 404, { ok: false, error: "unknown_source", message: "没有这个音源" });
      return;
    }
    writeJson(res, 200, { ok: true, status });
    return;
  }
  if (req.method === "POST" && pathname === "/sources/logout") {
    const body = await readJson(req);
    const id = body && typeof body === "object" ? (body as { id?: unknown }).id : undefined;
    const status = typeof id === "string" ? sources.logout(id) : null;
    writeJson(res, status ? 200 : 404, status ? { ok: true, status } : { ok: false, error: "unknown_source", message: "没有这个音源" });
    return;
  }
  if (req.method === "GET" && pathname === "/sources/qr/start") {
    const id = url.searchParams.get("source") ?? "tx";
    const scanner = sources.get(id) as unknown as Scannable | undefined;
    if (!scanner?.scanStart) {
      writeJson(res, 400, { ok: false, error: "unsupported", message: "这个音源不支持扫码，请用 Cookie 导入" });
      return;
    }
    try {
      const ticket = await scanner.scanStart();
      writeJson(res, 200, { ok: true, source: id, key: ticket.key, image: ticket.image });
    } catch (error) {
      writeJson(res, 502, { ok: false, error: "qr_failed", message: error instanceof Error ? error.message : "二维码获取失败" });
    }
    return;
  }
  if (req.method === "GET" && pathname === "/sources/qr/check") {
    const id = url.searchParams.get("source") ?? "tx";
    const key = url.searchParams.get("key") ?? "";
    const scanner = sources.get(id) as unknown as Scannable | undefined;
    if (!scanner?.scanCheck || key.length === 0) {
      writeJson(res, 400, { ok: false, error: "unsupported", message: "扫码参数不完整" });
      return;
    }
    const result = await scanner.scanCheck(key);
    if (result.state === "ok" && scanner.currentCookie) {
      const cookie = scanner.currentCookie();
      if (cookie) await sources.saveCookie(id, cookie);
    }
    writeJson(res, 200, { ok: true, source: id, state: result.state, status: result.status ?? null });
    return;
  }
  writeJson(res, 404, { ok: false, error: "missing", message: "没有这个接口" });
}

function writeJson(res: http.ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function listenFromEnv(): void {
  const port = Number(process.env.TIDE_API_PORT ?? DEFAULT_API_PORT);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    process.stderr.write("tide-api invalid port\n");
    process.exit(1);
  }

  const server = createTideApiServer({ prewarm: true });
  server.on("error", (error: NodeJS.ErrnoException) => {
    process.stderr.write(`tide-api ${error.message}\n`);
    process.exit(1);
  });
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    const bound = typeof address === "object" && address ? address.port : port;
    process.stdout.write(`${API_READY_PREFIX}${bound}\n`);
  });
}

const entry = process.argv[1] ? path.basename(process.argv[1]) : "";
if (entry === "server.js" || entry === "server.ts") {
  // A rejected upstream request must not take every route down with it; Node exits on an
  // unhandled rejection by default. Truly broken state still exits so the host restarts us.
  process.on("unhandledRejection", (reason) => {
    process.stderr.write(`tide-api unhandled rejection ${reason instanceof Error ? reason.message : String(reason)}
`);
  });
  process.on("uncaughtException", (error) => {
    process.stderr.write(`tide-api uncaught ${error.message}
`);
    process.exit(70);
  });
  listenFromEnv();
}
