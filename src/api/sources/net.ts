const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

export interface RequestOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface RawResponse {
  status: number;
  text: string;
  cookies: string[];
}

/** One bounded request. Every provider goes through here so timeouts stay uniform. */
export async function requestText(url: string, options: RequestOptions = {}): Promise<RawResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12_000);
  try {
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers: { "User-Agent": DESKTOP_UA, Accept: "*/*", ...options.headers },
      body: options.body,
      signal: controller.signal,
      redirect: "follow",
    });
    const text = await response.text();
    const cookies =
      typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
    return { status: response.status, text, cookies };
  } finally {
    clearTimeout(timer);
  }
}

export async function requestJson<T>(url: string, options: RequestOptions = {}): Promise<T> {
  const raw = await requestText(url, options);
  const parsed = parseJsonish<T>(raw.text);
  if (parsed == null) throw new Error(`bad_json:${raw.status}`);
  return parsed;
}

/** Strips a JSONP callback wrapper and decodes the body. */
export function parseJsonish<T>(text: string): T | null {
  const trimmed = text.trim().replace(/^callback\(/, "").replace(/\);?$/, "");
  const start = trimmed.search(/[[{]/);
  if (start === -1) return null;
  const end = Math.max(trimmed.lastIndexOf("}"), trimmed.lastIndexOf("]"));
  if (end <= start) return null;
  const body = trimmed.slice(start, end + 1);
  try {
    return JSON.parse(body) as T;
  } catch {
    const relaxed = singleQuoteJson(body);
    try {
      return JSON.parse(relaxed) as T;
    } catch {
      return null;
    }
  }
}

/**
 * Kuwo answers with a JavaScript object literal (single-quoted keys and values).
 * Rewrites it into strict JSON without touching escaped quotes inside values.
 */
export function singleQuoteJson(text: string): string {
  const out: string[] = [];
  let i = 0;
  let quote = "";
  while (i < text.length) {
    const char = text[i];
    if (quote.length > 0) {
      if (char === "\\") {
        out.push(char, text[i + 1] ?? "");
        i += 2;
        continue;
      }
      if (char === quote) {
        out.push('"');
        quote = "";
        i += 1;
        continue;
      }
      if (char === '"') {
        out.push('\\"');
        i += 1;
        continue;
      }
      out.push(char);
      i += 1;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      out.push('"');
      i += 1;
      continue;
    }
    out.push(char);
    i += 1;
  }
  return out.join("");
}

const ENTITIES: Record<string, string> = { "&#58;": ":", "&#10;": "\n", "&#13;": "", "&#39;": "'", "&#34;": '"', "&amp;": "&", "&apos;": "'", "&quot;": '"', "&lt;": "<", "&gt;": ">" };

export function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&[a-z]+;|&#\d+;/gi, (match) => ENTITIES[match] ?? match);
}

export function seconds(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(String(value ?? ""));
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 1000) : 0;
}

export function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
}
