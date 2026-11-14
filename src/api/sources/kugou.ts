import { createHash } from "node:crypto";
import { parseJsonish, requestText, seconds, text } from "./net";
import { prefixed, qualityOf, type MusicSource, type SourceLyricResult, type SourceMedia, type SourcePage, type SourceStatus, type SourceTrack } from "./types";

interface KugouRow {
  FileHash?: string;
  SongName?: string;
  SingerName?: string;
  Duration?: number;
  AlbumName?: string;
  AlbumID?: string;
  Audioid?: number;
  Image?: string;
  trans_param?: { union_cover?: string };
}

const LEVEL_BR: Record<string, string> = { standard: "hq", higher: "hq", exhigh: "320k", lossless: "sq" };

/**
 * Kugou. The signed gateway needs an md5 over every parameter; these legacy
 * hosts still answer unsigned, which keeps the client free of a signature key.
 */
export class KugouSource implements MusicSource {
  readonly kind = "builtin" as const;
  readonly requiresLogin = false;
  private cookie = "";

  constructor(readonly id: string, readonly name: string) {}

  status(): SourceStatus {
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      requiresLogin: this.requiresLogin,
      loggedIn: this.cookie.length > 0,
      nickname: this.cookie.length > 0 ? "已带 Cookie" : undefined,
      hint: "免登录可用 128k；会员 Cookie 可解锁更高音质",
    };
  }

  async saveCookie(cookie: string): Promise<SourceStatus> {
    this.cookie = cookie.replace(/[\r\n]+/g, "").trim();
    return this.status();
  }

  logout(): void {
    this.cookie = "";
  }

  private headers(referer = "https://www.kugou.com/"): Record<string, string> {
    const headers: Record<string, string> = { Referer: referer };
    if (this.cookie.length > 0) headers.Cookie = this.cookie;
    return headers;
  }

  async search(keywords: string, offset: number, limit: number): Promise<SourcePage> {
    const page = Math.floor(Math.max(0, offset) / Math.max(1, limit)) + 1;
    const url =
      "https://songsearch.kugou.com/song_search_v2?keyword=" +
      encodeURIComponent(keywords) +
      `&page=${page}&pagesize=${limit}&platform=WebFilter&userid=-1&clientver=&iscorrection=1&privilege_filter=0&filter=10&area_code=1`;
    const raw = await requestText(url, { headers: this.headers("https://www.kugou.com/") });
    const body = parseJsonish<{ data?: { lists?: KugouRow[]; total?: number } }>(raw.text);
    const rows = Array.isArray(body?.data?.lists) ? body.data.lists : [];
    const tracks: SourceTrack[] = [];
    for (const row of rows) {
      const hash = text(row.FileHash).toLowerCase();
      const title = text(row.SongName);
      if (!hash || !title) continue;
      const cover = text(row.trans_param?.union_cover) || text(row.Image);
      tracks.push({
        id: prefixed(this.id, hash),
        title,
        artist: text(row.SingerName) || "未知歌手",
        durationMs: seconds(row.Duration),
        cover: cover.startsWith("http") ? cover.replace("{size}", "400") : undefined,
        album: text(row.AlbumName) || undefined,
        playable: true,
      });
    }
    const total = Number(body?.data?.total ?? 0);
    const nextOffset = offset + tracks.length;
    return { tracks, nextOffset, hasMore: tracks.length >= limit && (total === 0 || nextOffset < total) };
  }

  async lyric(nativeId: string): Promise<SourceLyricResult> {
    const searchUrl = `https://krcs.kugou.com/search?ver=1&man=yes&client=mobi&hash=${encodeURIComponent(nativeId)}`;
    const found = parseJsonish<{ candidates?: { id?: string; accesskey?: string }[] }>(
      (await requestText(searchUrl, { headers: this.headers() })).text,
    );
    const candidate = Array.isArray(found?.candidates) ? found.candidates[0] : undefined;
    if (!candidate?.id || !candidate.accesskey) return { lrc: "" };
    const downloadUrl =
      "https://lyrics.kugou.com/download?ver=1&client=pc&fmt=lrc&charset=utf8&id=" +
      encodeURIComponent(candidate.id) +
      "&accesskey=" +
      encodeURIComponent(candidate.accesskey);
    const body = parseJsonish<{ content?: string }>((await requestText(downloadUrl, { headers: this.headers() })).text);
    if (!body?.content) return { lrc: "" };
    return { lrc: Buffer.from(body.content, "base64").toString("utf8").replace(/\r/g, "") };
  }

  async media(nativeId: string, level: string): Promise<SourceMedia> {
    const wanted = qualityOf(level);
    const key = createHash("md5").update(`${nativeId}kgcloudv2`).digest("hex");
    const order = [wanted, "exhigh", "standard"];
    for (const candidate of order) {
      const br = LEVEL_BR[candidate] ?? "hq";
      const url =
        "https://trackercdn.kugou.com/i/v2/?key=" +
        key +
        `&hash=${encodeURIComponent(nativeId)}&br=${br}&appid=1005&pid=2&cmd=25&behavior=play`;
      try {
        const body = parseJsonish<{ url?: string[]; status?: number }>((await requestText(url, { headers: this.headers() })).text);
        const first = Array.isArray(body?.url) ? body.url[0] : undefined;
        if (typeof first === "string" && first.startsWith("http")) {
          return { url: first, level: candidate, signedOut: false };
        }
      } catch {
        // Try the next quality.
      }
    }
    return { url: null, level: "standard", signedOut: false };
  }
}
