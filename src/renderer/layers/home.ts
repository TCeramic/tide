import type { PlaybackSnapshot, SearchHit, SessionSnapshot } from "../../shared/contract";
import type { Track } from "../../core/playback/types";
import type { SessionHistoryEntry } from "../session-history";
import { paintCover } from "../cover";
import { installCoverHalftones } from "../cover-halftone";

export interface HomeHooks {
  onPlaylists: (playlistId?: string) => void;
  onDaily: () => void;
  onTide: () => void;
  /** Start 今日潮汐 from its first song without opening the list. */
  onPlayTide: () => void;
  onLocal: () => void;
  onProof: () => void;
  onFootprint: () => void;
  onPlayTrack: (track: Track) => void;
}

/** Home content is composed only from the current playback/session/library state. */
export function mountHome(root: HTMLElement, hooks: HomeHooks): {
  element: HTMLElement;
  setQueue: (snapshot: PlaybackSnapshot) => void;
  setSession: (session: SessionSnapshot | null, playlists?: SessionSnapshot["playlists"]) => void;
  setDiscover: (count: number, note: string, first?: SearchHit) => void;
  setLocal: (hits: SearchHit[]) => void;
  setHistory: (rows: SessionHistoryEntry[]) => void;
  destroy: () => void;
} {
  const grid = document.createElement("section");
  grid.className = "home-grid home-layout desktop-scroll-surface";
  grid.setAttribute("aria-label", "主页");

  // 今日潮汐 is the issue cover of the home page: date line, headline, a short note and one
  // action, with the first song's cover beside it. Everything below is plain typography.
  const masthead = document.createElement("header");
  masthead.className = "nt-page-heading nt-issue";
  const issueText = document.createElement("div");
  issueText.className = "nt-issue-text";
  const kicker = document.createElement("p");
  kicker.className = "nt-issue-kicker";
  kicker.textContent = issueLine(new Date());
  const headline = document.createElement("h1");
  headline.className = "nt-issue-title";
  headline.textContent = "今日潮汐";
  const issueNote = document.createElement("p");
  issueNote.className = "nt-issue-note";
  issueNote.textContent = "按你最近常听的歌，每天早上 6 点换一批还没听过的新歌。";
  const issueActions = document.createElement("div");
  issueActions.className = "nt-issue-actions";
  const playTide = document.createElement("button");
  playTide.type = "button";
  playTide.className = "nt-issue-play";
  playTide.textContent = "播放今日潮汐";
  playTide.addEventListener("click", (event) => { event.stopPropagation(); hooks.onPlayTide(); });
  issueActions.append(playTide);
  // Layout slot for the shell's live TIDE mark (Lattice dot set / Lens liquid metal).
  const wordmark = document.createElement("span");
  wordmark.className = "home-wordmark";
  wordmark.setAttribute("aria-hidden", "true");
  issueText.append(wordmark, kicker, headline, issueNote, issueActions);

  const discover = document.createElement("figure");
  discover.className = "nt-discover nt-issue-cover";
  discover.dataset.homeSection = "discover";
  const discoverArt = document.createElement("span");
  discoverArt.className = "nt-discover-art cover-slot";
  paintCover(discoverArt, undefined);
  const discoverMeta = document.createElement("figcaption");
  discoverMeta.className = "nt-discover-meta";
  const discoverTitle = document.createElement("span");
  discoverTitle.className = "nt-discover-title";
  discoverTitle.textContent = "今日潮汐";
  const discoverNote = document.createElement("span");
  discoverNote.className = "nt-section-note";
  discoverMeta.append(discoverTitle, discoverNote);
  discover.append(discoverArt, discoverMeta);
  clickable(discover, hooks.onTide, "打开今日潮汐列表");
  masthead.append(issueText, discover);

  const recent = section("nt-recent", "继续聆听");
  const recentAll = document.createElement("button");
  recentAll.type = "button";
  recentAll.className = "nt-section-link";
  recentAll.textContent = "全部足迹";
  recentAll.addEventListener("click", () => hooks.onFootprint());
  recent.querySelector(".nt-section-head")!.append(recentAll);
  const recentList = document.createElement("ol");
  recentList.className = "nt-recent-list";
  const recentEmpty = empty("听过的歌曲会保留在这里，下次打开也能继续。");
  recent.append(recentList, recentEmpty);

  const library = section("nt-library", "你的歌单");
  const libraryAll = document.createElement("button");
  libraryAll.type = "button";
  libraryAll.className = "nt-section-link";
  libraryAll.textContent = "音乐库";
  libraryAll.addEventListener("click", () => hooks.onPlaylists());
  library.querySelector(".nt-section-head")!.append(libraryAll);
  const libraryStrip = document.createElement("div");
  libraryStrip.className = "nt-playlist-strip";
  const libraryEmpty = empty("登录后显示云端歌单；本地音乐可直接添加。");
  library.append(libraryStrip, libraryEmpty);

  const columns = document.createElement("div");
  columns.className = "nt-columns";
  columns.append(recent, library);

  grid.append(masthead, columns);
  root.append(grid);
  const stopHalftones = installCoverHalftones(grid, ".nt-discover-art, .nt-recent-art, .nt-playlist-art");
  // The date line follows the 06:00 rollover without a reload.
  const kickerTimer = window.setInterval(() => { kicker.textContent = issueLine(new Date()); }, 60_000);

  let currentId = "";
  return {
    element: grid,
    setQueue(snapshot) {
      // Now playing lives in the dock; the home page only marks the row that is playing.
      const track = snapshot.index >= 0 ? snapshot.queue[snapshot.index] : undefined;
      currentId = track?.id ?? "";
      for (const row of Array.from(recentList.querySelectorAll<HTMLElement>(".nt-recent-item"))) {
        row.classList.toggle("is-current", row.dataset.trackId === currentId);
      }
    },
    setSession(session, availablePlaylists = session?.playlists ?? []) {
      const signedIn = session?.state === "logged_in";
      const lists = availablePlaylists;
      libraryStrip.replaceChildren();
      for (const playlist of lists.slice(0, 8)) {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "nt-playlist-item";
        item.setAttribute("aria-label", `打开歌单 ${playlist.name}`);
        const art = document.createElement("span");
        art.className = "nt-playlist-art cover-slot";
        paintCover(art, playlist.cover, { lazy: true });
        const title = document.createElement("span");
        title.className = "nt-playlist-title";
        title.textContent = playlist.name;
        const count = document.createElement("span");
        count.className = "nt-playlist-count";
        count.textContent = `${playlist.trackCount} 首`;
        item.append(art, title, count);
        item.addEventListener("click", (event) => { event.stopPropagation(); hooks.onPlaylists(playlist.id); });
        libraryStrip.append(item);
      }
      libraryEmpty.textContent = lists.length
        ? ""
        : signedIn ? "当前账号暂时没有云端歌单。" : "登录后显示云端歌单；本地音乐可直接添加。";
      libraryEmpty.hidden = lists.length > 0;
    },
    setDiscover(count, note, first) {
      discoverTitle.textContent = first ? `${first.title} · ${first.artist}` : "今日潮汐";
      discoverNote.textContent = count > 0 ? `01 / ${String(count).padStart(2, "0")}` : "";
      issueNote.textContent = count > 0 && first
        ? `按你最近常听的歌，找了 ${count} 首你还没听过的。第一首是 ${first.artist} 的《${first.title}》。`
        : note || "打开今日潮汐，发现下一首喜欢的歌。";
      playTide.disabled = count === 0;
      if (discoverArt.dataset.cover !== (first?.cover ?? "")) {
        discoverArt.dataset.cover = first?.cover ?? "";
        paintCover(discoverArt, first?.cover);
      }
    },
    setLocal(hits) {
      library.setAttribute("aria-label", hits.length ? `打开音乐库，含 ${hits.length} 首本地歌曲` : "打开音乐库");
    },
    setHistory(rows) {
      recentList.replaceChildren();
      recentEmpty.hidden = rows.length > 0;
      rows.slice(0, 5).forEach((row, index) => {
        const item = document.createElement("li");
        item.className = "nt-recent-item";
        item.dataset.trackId = row.id;
        item.classList.toggle("is-current", row.id === currentId);
        const play = document.createElement("button");
        play.type = "button";
        play.className = "nt-recent-play";
        const number = document.createElement("span");
        number.className = "nt-recent-index";
        number.textContent = String(index + 1).padStart(2, "0");
        const art = document.createElement("span");
        art.className = "nt-recent-art cover-slot";
        paintCover(art, row.cover, { lazy: true });
        const meta = document.createElement("span");
        meta.className = "nt-recent-meta";
        const title = document.createElement("span");
        title.className = "nt-recent-title";
        title.textContent = row.title;
        const artist = document.createElement("span");
        artist.className = "nt-recent-artist";
        artist.textContent = row.artist;
        meta.append(title, artist);
        const album = document.createElement("span");
        album.className = "nt-recent-album";
        album.textContent = row.albumTitle ?? "";
        const time = document.createElement("span");
        time.className = "nt-recent-time";
        time.textContent = row.durationMs ? duration(row.durationMs) : "";
        play.title = "双击播放，或按 Enter / 空格播放";
        play.setAttribute("aria-label", `双击播放 ${row.title} · ${row.artist}，键盘可按 Enter 或空格`);
        play.append(number, art, meta, album, time);
        play.addEventListener("dblclick", () => hooks.onPlayTrack(row));
        play.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault(); hooks.onPlayTrack(row);
        });
        item.append(play);
        recentList.append(item);
      });
    },
    destroy() {
      window.clearInterval(kickerTimer);
      stopHalftones();
      grid.remove();
    },
  };
}

function section(name: string, title: string): HTMLElement {
  const element = document.createElement("section");
  element.className = `nt-section ${name}`;
  element.dataset.homeSection = name.replace("nt-", "");
  const head = document.createElement("div");
  head.className = "nt-section-head";
  const heading = document.createElement("h2");
  heading.className = "nt-section-title";
  heading.textContent = title;
  head.append(heading);
  element.append(head);
  return element;
}

function empty(message: string): HTMLParagraphElement {
  const element = document.createElement("p");
  element.className = "nt-section-empty";
  element.textContent = message;
  return element;
}

function clickable(element: HTMLElement, activate: () => void, label: string): void {
  element.tabIndex = 0;
  element.setAttribute("role", "button");
  element.setAttribute("aria-label", label);
  element.classList.add("nt-module-link");
  element.addEventListener("click", (event) => {
    if (event.target instanceof Element && event.target.closest("button")) return;
    activate();
  });
  element.addEventListener("keydown", (event) => {
    if (event.target !== element || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    activate();
  });
}

/** 「NO.318 · 2026.11.14 FRI」: the issue number counts tide days since 2026-01-01 and rolls at 06:00. */
function issueLine(now: Date): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() - 6);
  const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const issue = Math.max(1, Math.round((midnight.getTime() - new Date(2026, 0, 1).getTime()) / 86_400_000) + 1);
  const pad = (value: number) => String(value).padStart(2, "0");
  const week = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"][day.getDay()];
  return `NO.${String(issue).padStart(3, "0")} · ${day.getFullYear()}.${pad(day.getMonth() + 1)}.${pad(day.getDate())} ${week}`;
}

function duration(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
