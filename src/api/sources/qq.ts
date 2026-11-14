import { decodeEntities, parseJsonish, requestText, seconds, text } from "./net";
import { prefixed, qualityOf, type MusicSource, type SourceLyricResult, type SourceMedia, type SourcePage, type SourceStatus, type SourceTrack } from "./types";

interface QqSong {
  songmid?: string;
  mid?: string;
  name?: string;
  title?: string;
  songname?: string;
  singer?: { name?: string }[];
  albummid?: string;
  album?: { name?: string; mid?: string };
  interval?: number;
}

/** `M500` = 128k mp3, `M800` = 320k, `F000` = flac, `C400` = m4a. */
const LEVEL_PREFIX: Record<string, { prefix: string; suffix: string }> = {
  standard: { prefix: "M500", suffix: ".mp3" },
  higher: { prefix: "M500", suffix: ".mp3" },
  exhigh: { prefix: "M800", suffix: ".mp3" },
  lossless: { prefix: "F000", suffix: ".flac" },
};

const REFERER = "https://y.qq.com/";

/**
 * QQ Music. Search and lyrics need only a Referer; the play address needs a
 * logged-in cookie, so `media` reports signedOut instead of guessing.
 */
export class QqSource implements MusicSource {
  readonly kind = "builtin" as const;
  readonly requiresLogin = true;
  private cookie = "";
  private nickname = "";
  private readonly mediaMids = new Map<string, string>();

  constructor(readonly id: string, readonly name: string) {}

  status(): SourceStatus {
    const uin = this.cookieValue("uin") || this.cookieValue("wxuin");
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      requiresLogin: true,
      loggedIn: this.cookie.length > 0 && this.key().length > 0,
      nickname: this.nickname || (uin ? `uin ${uin}` : undefined),
      hint: "搜索与歌词免登录；播放地址需要登录 Cookie（qm_keyst）",
    };
  }

  async saveCookie(cookie: string): Promise<SourceStatus> {
    this.cookie = cookie.replace(/[\r\n]+/g, "").trim();
    this.nickname = "";
    return this.status();
  }

  logout(): void {
    this.cookie = "";
    this.nickname = "";
  }

  private cookieValue(name: string): string {
    for (const part of this.cookie.split(";")) {
      const trimmed = part.trim();
      const at = trimmed.indexOf("=");
      if (at > 0 && trimmed.slice(0, at) === name) return trimmed.slice(at + 1);
    }
    return "";
  }

  private key(): string {
    return this.cookieValue("qm_keyst") || this.cookieValue("qqmusic_key") || this.cookieValue("music_key");
  }

  private headers(): Record<string, string> {
    const headers: Record<string, string> = { Referer: REFERER };
    if (this.cookie.length > 0) headers.Cookie = this.cookie;
    return headers;
  }

  async search(keywords: string, offset: number, limit: number): Promise<SourcePage> {
    const page = Math.floor(Math.max(0, offset) / Math.max(1, limit)) + 1;
    const url =
      "https://c.y.qq.com/soso/fcgi-bin/client_search_cp?format=json&cr=1&new_json=1&t=0&g_tk=5381&inCharset=utf8&outCharset=utf-8&w=" +
      encodeURIComponent(keywords) +
      `&p=${page}&n=${limit}`;
    const raw = await requestText(url, { headers: this.headers() });
    const body = parseJsonish<{ data?: { song?: { list?: QqSong[]; totalnum?: number } } }>(raw.text);
    const rows = Array.isArray(body?.data?.song?.list) ? body.data.song.list : [];
    const tracks: SourceTrack[] = [];
    for (const row of rows) {
      const mid = text(row.songmid) || text(row.mid);
      const title = text(row.name) || text(row.title) || text(row.songname);
      if (!mid || !title) continue;
      const albumMid = text(row.albummid) || text(row.album?.mid);
      tracks.push({
        id: prefixed(this.id, mid),
        title,
        artist: (row.singer ?? []).map((singer) => text(singer.name)).filter(Boolean).join(" / ") || "未知歌手",
        durationMs: seconds(row.interval),
        cover: albumMid ? `https://y.qq.com/music/photo_new/T002R300x300M000${albumMid}.jpg` : undefined,
        album: text(row.album?.name) || undefined,
        playable: true,
      });
    }
    const total = Number(body?.data?.song?.totalnum ?? 0);
    const nextOffset = offset + tracks.length;
    return { tracks, nextOffset, hasMore: tracks.length >= limit && (total === 0 || nextOffset < total) };
  }

  async lyric(nativeId: string): Promise<SourceLyricResult> {
    const url =
      "https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?format=json&nobase64=1&g_tk=5381&loginUin=0&hostUin=0&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0&songmid=" +
      encodeURIComponent(nativeId);
    const raw = await requestText(url, { headers: this.headers() });
    const body = parseJsonish<{ lyric?: string; trans?: string; retcode?: number }>(raw.text);
    if (!body || typeof body.lyric !== "string") return { lrc: "" };
    const decode = (value: string) =>
      value.startsWith("k") || /^[A-Za-z0-9+/=]+$/.test(value.slice(0, 24))
        ? Buffer.from(value, "base64").toString("utf8")
        : value;
    const lrc = decodeEntities(decode(body.lyric));
    const translation = body.trans ? decodeEntities(decode(body.trans)) : undefined;
    const clean = lrc.replace(/\r/g, "");
    return translation && translation.trim().length > 0
      ? { lrc: clean, translation: translation.replace(/\r/g, "") }
      : { lrc: clean };
  }

  async media(nativeId: string, level: string): Promise<SourceMedia> {
    const wanted = qualityOf(level);
    if (this.key().length === 0) return { url: null, level: "standard", signedOut: true };
    const mediaMid = await this.mediaMid(nativeId);
    const uin = this.cookieValue("uin") || this.cookieValue("wxuin") || "0";
    for (const candidate of [wanted, "exhigh", "standard"]) {
      const form = LEVEL_PREFIX[candidate] ?? LEVEL_PREFIX.standard;
      const filename = `${form.prefix}${nativeId}${mediaMid}${form.suffix}`;
      const payload = {
        req_0: {
          module: "vkey.GetVkeyServer",
          method: "CgiGetVkey",
          param: {
            guid: "10000",
            songmid: [nativeId],
            songtype: [0],
            uin,
            loginflag: 1,
            platform: "20",
            filename: [filename],
          },
        },
        comm: { uin, format: "json", ct: 24, cv: 0, authst: this.key() },
      };
      const url =
        "https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=" + encodeURIComponent(JSON.stringify(payload));
      try {
        const body = parseJsonish<{
          req_0?: { data?: { sip?: string[]; midurlinfo?: { purl?: string; result?: number }[] } };
        }>((await requestText(url, { headers: this.headers() })).text);
        const data = body?.req_0?.data;
        const purl = text(data?.midurlinfo?.[0]?.purl);
        const sip = text(data?.sip?.[0]);
        if (purl.length > 0) {
          const host = sip.length > 0 ? sip : "https://dl.stream.qqmusic.qq.com/";
          return { url: `${host}${purl}`, level: candidate, signedOut: false };
        }
      } catch {
        // Try the next quality.
      }
    }
    return { url: null, level: "standard", signedOut: true };
  }

  private async mediaMid(mid: string): Promise<string> {
    const cached = this.mediaMids.get(mid);
    if (cached !== undefined) return cached;
    let value = "";
    try {
      const payload = {
        songinfo: {
          module: "music.pf_song_detail_svr",
          method: "get_song_detail_yqq",
          param: { song_mid: mid },
        },
      };
      const url =
        "https://u.y.qq.com/cgi-bin/musicu.fcg?format=json&data=" + encodeURIComponent(JSON.stringify(payload));
      const body = parseJsonish<{ songinfo?: { data?: { track_info?: { file?: { media_mid?: string } } } } }>(
        (await requestText(url, { headers: this.headers() })).text,
      );
      value = text(body?.songinfo?.data?.track_info?.file?.media_mid);
    } catch {
      value = "";
    }
    if (this.mediaMids.size > 200) this.mediaMids.clear();
    this.mediaMids.set(mid, value);
    return value;
  }

  /** Experimental: QQ scan login. Falls back to a cookie paste when it fails. */
  async scanStart(): Promise<{ key: string; image: string }> {
    const url =
      "https://ssl.ptlogin2.qq.com/ptqrshow?appid=716027609&e=2&l=M&s=3&d=72&v=4&t=" +
      Math.random() +
      "&daid=383&pt_3rd_aid=100497308";
    const response = await fetch(url, { headers: { Referer: "https://xui.ptlogin2.qq.com/" } });
    const buffer = Buffer.from(await response.arrayBuffer());
    const cookies = response.headers.getSetCookie?.() ?? [];
    const qrsig = /qrsig=([^;]+)/.exec(cookies.join(";"))?.[1] ?? "";
    if (!qrsig) throw new Error("no_qrsig");
    return { key: qrsig, image: `data:image/png;base64,${buffer.toString("base64")}` };
  }

  async scanCheck(qrsig: string): Promise<{ state: string; status?: SourceStatus }> {
    const url =
      "https://ssl.ptlogin2.qq.com/ptqrlogin?ptqrtoken=" +
      hash33(qrsig) +
      "&u1=" +
      encodeURIComponent("https://y.qq.com/") +
      "&ptredirect=0&h=1&t=1&g=1&from_ui=1&ptlang=2052&action=0-0-" +
      Date.now() +
      "&js_ver=20102616&js_type=1&login_sig=&pt_uistyle=40&aid=716027609&daid=383&pt_3rd_aid=100497308";
    const raw = await requestText(url, { headers: { Referer: "https://xui.ptlogin2.qq.com/", Cookie: `qrsig=${qrsig}` } });
    const match = /ptuiCB\('(\d+)','[^']*','([^']*)','[^']*','([^']*)'/.exec(raw.text);
    const code = match?.[1] ?? "66";
    if (code !== "0") {
      const state = code === "67" ? "scanned" : code === "65" ? "expired" : "waiting";
      return { state };
    }
    const jump = match?.[2] ?? "";
    const jar = new Map<string, string>();
    jar.set("qrsig", qrsig);
    await followWithCookies(jump, jar, 5);
    const cookie = [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
    this.cookie = cookie;
    const nickname = match?.[3] ?? "";
    this.nickname = nickname;
    return { state: "ok", status: this.status() };
  }

  /** Exposed so the server can persist whatever the scan produced. */
  currentCookie(): string {
    return this.cookie;
  }
}

function hash33(text_: string): number {
  let hash = 0;
  for (const char of text_) hash += (hash << 5) + char.charCodeAt(0);
  return hash & 0x7fffffff;
}

async function followWithCookies(url: string, jar: Map<string, string>, hops: number): Promise<void> {
  if (hops <= 0 || url.length === 0) return;
  const cookie = [...jar.entries()].map(([name, value]) => `${name}=${value}`).join("; ");
  const response = await fetch(url, {
    headers: { Referer: REFERER, Cookie: cookie },
    redirect: "manual",
  });
  for (const line of response.headers.getSetCookie?.() ?? []) {
    const pair = line.split(";")[0];
    const at = pair.indexOf("=");
    if (at > 0) jar.set(pair.slice(0, at).trim(), pair.slice(at + 1).trim());
  }
  await response.arrayBuffer();
  const location = response.headers.get("location");
  if (location) {
    const next = new URL(location, url).toString();
    await followWithCookies(next, jar, hops - 1);
  }
}
