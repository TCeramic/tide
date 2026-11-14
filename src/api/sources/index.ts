import fs from "node:fs";
import path from "node:path";
import { CustomSource, validateManifest, type CustomManifest } from "./custom";
import { KugouSource } from "./kugou";
import { KuwoSource } from "./kuwo";
import { QqSource } from "./qq";
import type { MusicSource, SourceStatus } from "./types";

interface StoreShape {
  cookies: Record<string, string>;
  custom: CustomManifest[];
}

const EMPTY: StoreShape = { cookies: {}, custom: [] };

/** Cookie + custom-source storage. One JSON file under userData. */
export class SourceStore {
  private memory: StoreShape = { cookies: {}, custom: [] };

  constructor(private readonly filePath: string | null) {}

  read(): StoreShape {
    if (this.filePath == null) return this.memory;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as Partial<StoreShape>;
      return {
        cookies: parsed.cookies && typeof parsed.cookies === "object" ? parsed.cookies : {},
        custom: Array.isArray(parsed.custom) ? parsed.custom : [],
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { cookies: {}, custom: [] };
      return { cookies: {}, custom: [] };
    }
  }

  write(next: StoreShape): void {
    this.memory = next;
    if (this.filePath == null) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(next, null, 2), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(temporary, this.filePath);
    try {
      fs.chmodSync(this.filePath, 0o600);
    } catch {
      // Windows ignores POSIX modes; the file still stays under userData.
    }
  }
}

/** Built-in providers plus whatever manifests the user imported. */
export class SourceRegistry {
  readonly qq: QqSource;
  readonly kuwo: KuwoSource;
  readonly kugou: KugouSource;
  private customs: CustomSource[] = [];

  constructor(private readonly store: SourceStore) {
    this.qq = new QqSource("tx", "QQ 音乐");
    this.kuwo = new KuwoSource("kw", "酷我音乐");
    this.kugou = new KugouSource("kg", "酷狗音乐");
    const saved = store.read();
    void this.qq.saveCookie(saved.cookies.tx ?? "");
    void this.kuwo.saveCookie(saved.cookies.kw ?? "");
    void this.kugou.saveCookie(saved.cookies.kg ?? "");
    this.customs = saved.custom
      .map((manifest) => {
        try {
          return new CustomSource(validateManifest(manifest), saved.cookies[`custom-${manifest.id}`] ?? "");
        } catch {
          return null;
        }
      })
      .filter((source): source is CustomSource => source !== null);
  }

  /** NetEase keeps its existing session path; it is listed so the picker is complete. */
  list(neteaseLoggedIn: boolean): SourceStatus[] {
    const netease: SourceStatus = {
      id: "netease",
      name: "网易云音乐",
      kind: "builtin",
      requiresLogin: true,
      loggedIn: neteaseLoggedIn,
      hint: "已内置：扫码 / Cookie / 手机号",
    };
    return [netease, this.qq.status(), this.kuwo.status(), this.kugou.status(), ...this.customs.map((source) => source.status())];
  }

  get(id: string): MusicSource | undefined {
    if (id === "tx") return this.qq;
    if (id === "kw") return this.kuwo;
    if (id === "kg") return this.kugou;
    if (id.startsWith("custom-")) return this.customs.find((source) => source.id === id);
    return undefined;
  }

  async saveCookie(id: string, cookie: string): Promise<SourceStatus | null> {
    const source = this.get(id);
    if (!source) return null;
    const status = await source.saveCookie(cookie);
    const saved = this.store.read();
    saved.cookies[id] = cookie;
    this.store.write(saved);
    return status;
  }

  logout(id: string): SourceStatus | null {
    const source = this.get(id);
    if (!source) return null;
    source.logout();
    const saved = this.store.read();
    delete saved.cookies[id];
    this.store.write(saved);
    return source.status();
  }

  customManifests(): CustomManifest[] {
    return this.customs.map((source) => source.nativeManifest);
  }

  addCustom(input: unknown): CustomManifest {
    const manifest = validateManifest(input);
    const saved = this.store.read();
    saved.custom = [...saved.custom.filter((entry) => entry.id !== manifest.id), manifest];
    this.store.write(saved);
    this.customs = this.customs.filter((source) => source.nativeManifest.id !== manifest.id);
    this.customs.push(new CustomSource(manifest, saved.cookies[`custom-${manifest.id}`] ?? ""));
    return manifest;
  }

  removeCustom(id: string): boolean {
    const manifestId = id.startsWith("custom-") ? id.slice(7) : id;
    const saved = this.store.read();
    const before = saved.custom.length;
    saved.custom = saved.custom.filter((entry) => entry.id !== manifestId);
    delete saved.cookies[`custom-${manifestId}`];
    this.store.write(saved);
    this.customs = this.customs.filter((source) => source.nativeManifest.id !== manifestId);
    return saved.custom.length !== before;
  }
}

export { EMPTY as EMPTY_SOURCE_STORE };
