export type SourceKind = "builtin" | "custom";

export interface SourceTrack {
  /** Prefixed id: `tx:0039MnYb0qxYhV`, `kw:440614`, `kg:<hash>`. */
  id: string;
  title: string;
  artist: string;
  durationMs: number;
  cover?: string;
  album?: string;
  playable: boolean;
}

export interface SourcePage {
  tracks: SourceTrack[];
  nextOffset: number;
  hasMore: boolean;
}

export interface SourceLyricResult {
  lrc: string;
  translation?: string;
}

export interface SourceMedia {
  url: string | null;
  /** Level actually granted, not the one asked for. */
  level: string;
  signedOut: boolean;
}

export interface SourceStatus {
  id: string;
  name: string;
  kind: SourceKind;
  requiresLogin: boolean;
  loggedIn: boolean;
  nickname?: string;
  /** One line the settings panel can show as-is. */
  hint?: string;
}

export interface MusicSource {
  id: string;
  name: string;
  kind: SourceKind;
  requiresLogin: boolean;
  status(): SourceStatus;
  search(keywords: string, offset: number, limit: number): Promise<SourcePage>;
  lyric(nativeId: string): Promise<SourceLyricResult>;
  media(nativeId: string, level: string): Promise<SourceMedia>;
  saveCookie(cookie: string): Promise<SourceStatus>;
  logout(): void;
}

/** `tx:abc` → `{ source: "tx", nativeId: "abc" }`. Bare digits mean NetEase. */
export function parseTrackId(id: string): { source: string; nativeId: string } {
  const splitAt = id.indexOf(":");
  if (splitAt <= 0) return { source: "netease", nativeId: id };
  return { source: id.slice(0, splitAt), nativeId: id.slice(splitAt + 1) };
}

export function sourceOf(id: string): string {
  return parseTrackId(id).source;
}

export function prefixed(source: string, nativeId: string): string {
  return `${source}:${nativeId}`;
}

/** Playback quality from Tide settings mapped to a source-specific request. */
export function qualityOf(level: string | null | undefined): "standard" | "higher" | "exhigh" | "lossless" {
  if (level === "lossless" || level === "hires") return "lossless";
  if (level === "exhigh") return "exhigh";
  if (level === "higher") return "higher";
  return "standard";
}
