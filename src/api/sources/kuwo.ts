import { decodeEntities, parseJsonish, requestText, seconds, text } from "./net";
import { prefixed, qualityOf, type MusicSource, type SourceLyricResult, type SourceMedia, type SourcePage, type SourceStatus, type SourceTrack } from "./types";

interface KuwoRow {
  ARTIST?: string;
  DURATION?: string;
  MUSICRID?: string;
  NAME?: string;
  ALBUM?: string;
  web_albumpic_short?: string;
  ALBUMID?: string;
}

const LEVEL_BR: Record<string, string> = { standard: "128kmp3", higher: "192kmp3", exhigh: "320kmp3", lossless: "flac" };

/**
 * Kuwo. Legacy endpoints only: the www API needs a CSRF token that a cookie
 * paste cannot supply, while these accept a plain request.
 */
export class KuwoSource implements MusicSource {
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
      hint: "免登录可用；Cookie 可提高部分版权曲的可播率",
    };
  }

  async saveCookie(cookie: string): Promise<SourceStatus> {
    this.cookie = cookie.replace(/[\r\n]+/g, "").trim();
    return this.status();
  }

  logout(): void {
    this.cookie = "";
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = {
      Referer: "https://www.kuwo.cn/",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    };
    if (this.cookie.length > 0) headers.Cookie = this.cookie;
    return headers;
  }

  async search(keywords: string, offset: number, limit: number): Promise<SourcePage> {
    const page = Math.floor(Math.max(0, offset) / Math.max(1, limit)) + 1;
    const url =
      "https://search.kuwo.cn/r.s?all=" +
      encodeURIComponent(keywords) +
      `&ft=music&itemset=web_2013&client=kt&pn=${page - 1}&rn=${limit}&rformat=json&encoding=utf8&mobi=1&vipver=1&ver=kwplayer_ar_9.2.2.1`;
    const raw = await requestText(url, { headers: this.headers() });
    const body = parseJsonish<{ abslist?: KuwoRow[]; TOTAL?: string }>(raw.text);
    const rows = Array.isArray(body?.abslist) ? body.abslist : [];
    const tracks: SourceTrack[] = [];
    for (const row of rows) {
      const rid = text(row.MUSICRID).replace(/^MUSIC_/, "") || text(row.ALBUMID);
      const title = text(row.NAME);
      if (!rid || !title) continue;
      tracks.push({
        id: prefixed(this.id, rid),
        title,
        artist: text(row.ARTIST) || "未知歌手",
        durationMs: seconds(row.DURATION),
        cover: row.web_albumpic_short ? `https://img2.kuwo.cn/star/albumcover/${row.web_albumpic_short}` : undefined,
        album: text(row.ALBUM) || undefined,
        playable: true,
      });
    }
    const total = Number(body?.TOTAL ?? 0);
    const nextOffset = offset + tracks.length;
    return { tracks, nextOffset, hasMore: tracks.length >= limit && (total === 0 || nextOffset < total) };
  }

  async lyric(nativeId: string): Promise<SourceLyricResult> {
    const url = `https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(nativeId)}&httpsStatus=1`;
    // Kuwo throttles this endpoint: a single miss usually turns into a hit ~400ms later.
    let rows: { time?: string; lineLyric?: string }[] = [];
    for (let attempt = 0; attempt < 2 && rows.length === 0; attempt += 1) {
      if (attempt > 0) await new Promise((done) => setTimeout(done, 400));
      const raw = await requestText(url, { headers: { ...this.headers(), Referer: "https://m.kuwo.cn/" } });
      const body = parseJsonish<{ data?: { lrclist?: { time?: string; lineLyric?: string }[] } }>(raw.text);
      if (Array.isArray(body?.data?.lrclist)) rows = body.data.lrclist;
    }
    const lines: string[] = [];
    for (const row of rows) {
      const secondsText = text(row.time);
      const line = decodeEntities(text(row.lineLyric));
      if (secondsText.length === 0) continue;
      lines.push(`[${stamp(Number(secondsText))}]${line}`);
    }
    return { lrc: lines.join("\n").replace(/\r/g, "") };
  }

  async media(nativeId: string, level: string): Promise<SourceMedia> {
    const wanted = qualityOf(level);
    for (const candidate of [wanted, "exhigh", "higher", "standard"]) {
      const br = LEVEL_BR[candidate] ?? "128kmp3";
      const url =
        "https://antiserver.kuwo.cn/anti.s?type=convert_url&format=mp3&response=url&rid=" +
        encodeURIComponent(`MUSIC_${nativeId}`) +
        `&br=${br}`;
      try {
        const raw = await requestText(url, { headers: this.headers() });
        const body = raw.text.trim();
        if (body.startsWith("http") && !body.includes("antiserver")) {
          return { url: body, level: candidate, signedOut: false };
        }
      } catch {
        // Try the next quality.
      }
    }
    return { url: null, level: "standard", signedOut: false };
  }
}

function stamp(value: number): string {
  const safe = Number.isFinite(value) && value > 0 ? value : 0;
  const minutes = Math.floor(safe / 60);
  const rest = (safe % 60).toFixed(2);
  return `${String(minutes).padStart(2, "0")}:${rest.padStart(5, "0")}`;
}
