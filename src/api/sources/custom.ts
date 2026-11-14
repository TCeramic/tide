import { parseJsonish, requestText, seconds, text } from "./net";
import { prefixed, type MusicSource, type SourceLyricResult, type SourceMedia, type SourcePage, type SourceStatus, type SourceTrack } from "./types";

export interface CustomEndpoint {
  method?: "GET" | "POST";
  url: string;
  headers?: Record<string, string>;
  /** Values may use $keyword, $page, $limit, $offset, $id. */
  params?: Record<string, string>;
  body?: string;
  /** Dotted paths into the payload: list/id/name/artist/duration/cover/url/lrc. */
  parse?: Record<string, string>;
}

export interface CustomManifest {
  id: string;
  name: string;
  version?: string;
  apiVersion?: number;
  /** `meting` speaks the Meting /api convention; `http` uses the endpoint blocks below. */
  transport?: "meting" | "http";
  endpoint?: string;
  server?: string;
  token?: string;
  headers?: Record<string, string>;
  cookie?: string;
  search?: CustomEndpoint;
  media?: CustomEndpoint;
  lyric?: CustomEndpoint;
}

const ID_RULE = /^[a-z0-9][a-z0-9_-]{1,30}$/;
const RESERVED = new Set(["netease", "tx", "kw", "kg", "local", "custom"]);

export function validateManifest(input: unknown): CustomManifest {
  const record = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const id = text(record.id).toLowerCase();
  if (!ID_RULE.test(id)) throw new Error("bad_id");
  if (RESERVED.has(id)) throw new Error("reserved_id");
  const name = text(record.name);
  if (name.length === 0 || name.length > 40) throw new Error("bad_name");
  const transport = record.transport === "meting" ? "meting" : "http";
  const endpoint = text(record.endpoint);
  if (endpoint.length === 0 || !/^https?:\/\//.test(endpoint)) throw new Error("bad_endpoint");
  const manifest: CustomManifest = {
    id,
    name,
    version: text(record.version) || "1.0.0",
    apiVersion: 1,
    transport,
    endpoint,
  };
  if (typeof record.server === "string") manifest.server = record.server;
  if (typeof record.token === "string") manifest.token = record.token;
  if (typeof record.cookie === "string") manifest.cookie = record.cookie;
  if (record.headers && typeof record.headers === "object") {
    manifest.headers = Object.fromEntries(
      Object.entries(record.headers as Record<string, unknown>)
        .filter(([, value]) => typeof value === "string")
        .slice(0, 16),
    ) as Record<string, string>;
  }
  if (transport === "http") {
    for (const key of ["search", "media", "lyric"] as const) {
      const block = record[key];
      if (!block || typeof block !== "object") continue;
      const endpointBlock = block as Record<string, unknown>;
      const url = text(endpointBlock.url);
      if (url.length === 0) continue;
      const parsed: CustomEndpoint = { url, method: endpointBlock.method === "POST" ? "POST" : "GET" };
      if (endpointBlock.params && typeof endpointBlock.params === "object") {
        parsed.params = Object.fromEntries(
          Object.entries(endpointBlock.params as Record<string, unknown>)
            .filter(([, value]) => typeof value === "string")
            .slice(0, 24),
        ) as Record<string, string>;
      }
      if (endpointBlock.parse && typeof endpointBlock.parse === "object") {
        parsed.parse = Object.fromEntries(
          Object.entries(endpointBlock.parse as Record<string, unknown>)
            .filter(([, value]) => typeof value === "string")
            .slice(0, 16),
        ) as Record<string, string>;
      }
      if (typeof endpointBlock.body === "string") parsed.body = endpointBlock.body;
      manifest[key] = parsed;
    }
    if (!manifest.search) throw new Error("missing_search");
  }
  return manifest;
}

export class CustomSource implements MusicSource {
  readonly kind = "custom" as const;
  readonly requiresLogin = false;

  constructor(private readonly manifest: CustomManifest, private cookie = "") {
    this.cookie = cookie || manifest.cookie || "";
  }

  get id(): string {
    return `custom-${this.manifest.id}`;
  }

  get name(): string {
    return this.manifest.name;
  }

  get nativeManifest(): CustomManifest {
    return this.manifest;
  }

  status(): SourceStatus {
    return {
      id: this.id,
      name: this.name,
      kind: this.kind,
      requiresLogin: false,
      loggedIn: true,
      hint: this.manifest.transport === "meting" ? `Meting · ${this.manifest.server ?? "netease"}` : "自定义 HTTP",
    };
  }

  async saveCookie(cookie: string): Promise<SourceStatus> {
    this.cookie = cookie;
    return this.status();
  }

  logout(): void {
    this.cookie = "";
  }

  private headers(): Record<string, string> {
    const headers = { ...(this.manifest.headers ?? {}) };
    if (this.cookie.length > 0) headers.Cookie = this.cookie;
    return headers;
  }

  private fill(template: string, vars: Record<string, string>): string {
    return template.replace(/\$(keyword|page|limit|offset|id)/g, (_match, key: string) => encodeURIComponent(vars[key] ?? ""));
  }

  private async call(block: CustomEndpoint, vars: Record<string, string>): Promise<unknown> {
    const base = this.manifest.endpoint ?? "";
    const filledUrl = this.fill(block.url.replace(/^\//, ""), vars);
    const url = new URL(/^https?:/.test(block.url) ? this.fill(block.url, vars) : `${base}/${filledUrl}`);
    for (const [key, value] of Object.entries(block.params ?? {})) url.searchParams.set(key, this.fill(value, vars));
    const method = block.method ?? "GET";
    const body = method === "POST" && block.body ? this.fill(block.body, vars) : undefined;
    const raw = await requestText(url.toString(), { method, headers: this.headers(), body });
    return parseJsonish<unknown>(raw.text) ?? raw.text;
  }

  async search(keywords: string, offset: number, limit: number): Promise<SourcePage> {
    if (this.manifest.transport === "meting") return this.metingSearch(keywords, offset, limit);
    const block = this.manifest.search;
    if (!block) throw new Error("no_search");
    const page = Math.floor(Math.max(0, offset) / Math.max(1, limit)) + 1;
    const payload = await this.call(block, { keyword: keywords, page: String(page), limit: String(limit), offset: String(offset) });
    const parse = block.parse ?? {};
    const rows = pick(payload, parse.list ?? "$.data");
    const list = Array.isArray(rows) ? rows : [];
    const tracks: SourceTrack[] = [];
    for (const row of list.slice(0, limit)) {
      const nativeId = text(pick(row, parse.id ?? "$.id"));
      const title = text(pick(row, parse.name ?? "$.name"));
      if (!nativeId || !title) continue;
      const durationRaw = pick(row, parse.duration ?? "$.duration");
      tracks.push({
        id: prefixed(this.id, nativeId),
        title,
        artist: text(pick(row, parse.artist ?? "$.artist")) || "未知歌手",
        durationMs: seconds(durationRaw) || (Number(durationRaw) > 0 ? Number(durationRaw) : 0),
        cover: text(pick(row, parse.cover ?? "$.cover")) || undefined,
        playable: true,
      });
    }
    const nextOffset = offset + tracks.length;
    return { tracks, nextOffset, hasMore: list.length >= limit };
  }

  private async metingSearch(keywords: string, offset: number, limit: number): Promise<SourcePage> {
    const url = new URL(this.manifest.endpoint ?? "");
    url.searchParams.set("server", this.manifest.server ?? "netease");
    url.searchParams.set("type", "search");
    url.searchParams.set("id", keywords);
    if (this.manifest.token) url.searchParams.set("token", this.manifest.token);
    const raw = await requestText(url.toString(), { headers: this.headers() });
    const payload = parseJsonish<unknown>(raw.text);
    const list = Array.isArray(payload) ? payload.slice(offset, offset + limit) : [];
    const tracks: SourceTrack[] = [];
    for (const row of list) {
      const record = row as Record<string, unknown>;
      const nativeId = text(record.id) || idFromUrl(text(record.url));
      const title = text(record.title) || text(record.name);
      if (!nativeId || !title) continue;
      tracks.push({
        id: prefixed(this.id, nativeId),
        title,
        artist: text(record.author) || text(record.artist) || "未知歌手",
        durationMs: seconds(record.duration),
        cover: text(record.pic) || undefined,
        playable: true,
      });
    }
    return { tracks, nextOffset: offset + tracks.length, hasMore: Array.isArray(payload) && payload.length > offset + limit };
  }

  async lyric(nativeId: string): Promise<SourceLyricResult> {
    if (this.manifest.transport === "meting") {
      const url = new URL(this.manifest.endpoint ?? "");
      url.searchParams.set("server", this.manifest.server ?? "netease");
      url.searchParams.set("type", "lrc");
      url.searchParams.set("id", nativeId);
      if (this.manifest.token) url.searchParams.set("token", this.manifest.token);
      const body = parseJsonish<{ lyric?: string }>((await requestText(url.toString(), { headers: this.headers() })).text);
      return { lrc: typeof body?.lyric === "string" ? body.lyric : "" };
    }
    const block = this.manifest.lyric;
    if (!block) return { lrc: "" };
    const payload = await this.call(block, { id: nativeId });
    const value = pick(payload, block.parse?.lrc ?? "$.lrc");
    return { lrc: typeof value === "string" ? value : "" };
  }

  async media(nativeId: string, level: string): Promise<SourceMedia> {
    if (this.manifest.transport === "meting") {
      const url = new URL(this.manifest.endpoint ?? "");
      url.searchParams.set("server", this.manifest.server ?? "netease");
      url.searchParams.set("type", "url");
      url.searchParams.set("id", nativeId);
      if (this.manifest.token) url.searchParams.set("token", this.manifest.token);
      const raw = await requestText(url.toString(), { headers: this.headers() });
      const body = parseJsonish<{ url?: string }>(raw.text);
      const value = typeof body?.url === "string" ? body.url : raw.text.trim();
      return value.startsWith("http") ? { url: value, level: "standard", signedOut: false } : { url: null, level: "standard", signedOut: false };
    }
    const block = this.manifest.media;
    if (!block) return { url: null, level: "standard", signedOut: false };
    const payload = await this.call(block, { id: nativeId, level });
    const value = pick(payload, block.parse?.url ?? "$.url");
    const found = typeof value === "string" ? value : "";
    return found.startsWith("http") ? { url: found, level, signedOut: false } : { url: null, level: "standard", signedOut: false };
  }
}

function idFromUrl(value: string): string {
  try {
    return new URL(value).searchParams.get("id") ?? "";
  } catch {
    return "";
  }
}

/** `$.data.list[0].name` style lookup. Empty string when nothing is there. */
export function pick(payload: unknown, path: string): unknown {
  if (path.length === 0 || path === "$") return payload;
  const parts = path.replace(/^\$?\.?/, "").split(".").flatMap((part) => {
    const matches = part.match(/^([^[]*)((?:\[\d+\])*)$/);
    if (!matches) return [part];
    const head = matches[1];
    const indexes = [...matches[2].matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1]));
    return [head, ...indexes.map(String)];
  });
  let cursor: unknown = payload;
  for (const part of parts) {
    if (part.length === 0) continue;
    if (Array.isArray(cursor)) {
      const index = Number(part);
      if (!Number.isInteger(index)) return undefined;
      cursor = cursor[index];
      continue;
    }
    if (!cursor || typeof cursor !== "object") return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}
