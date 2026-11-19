import type { PlaybackSnapshot, SearchHit, SessionSnapshot } from "../../shared/contract";
import type { Track } from "../../core/playback/types";
import type { SessionHistoryEntry } from "../session-history";
import { paintCover } from "../cover";
import { installCoverHalftones } from "../cover-halftone";

export interface HomeHooks {
  onPlaylists: (playlistId?: string) => void;
  onDaily: () => void;
  /** Open the full 今日潮汐 list. */
  onTide: () => void;
  /** Play 今日潮汐 from a song (the first one by default). */
  onPlayTide: (startId?: string) => void;
  /** 换一批: rebuild 今日潮汐 in place. Resolves when the new list has arrived. */
  onRefreshTide: () => Promise<void>;
  onLocal: () => void;
  onProof: () => void;
  onFootprint: () => void;
  onPlayTrack: (track: Track) => void;
}

const TODAY_ROWS = 8;
const RECENT_CARDS = 6;
const PLAYLIST_CARDS = 6;

/**
 * 夜航期刊 home: a masthead line (issue, date, refresh), then 今日潮汐 as the lead story with
 * its songs listed on the first screen, then 继续聆听 and the playlists as cover grids.
 */
export function mountHome(root: HTMLElement, hooks: HomeHooks): {
  element: HTMLElement;
  setQueue: (snapshot: PlaybackSnapshot) => void;
  setSession: (session: SessionSnapshot | null, playlists?: SessionSnapshot["playlists"]) => void;
  setDiscover: (count: number, note: string, first?: SearchHit, rows?: readonly SearchHit[]) => void;
  setLocal: (hits: SearchHit[]) => void;
  setHistory: (rows: SessionHistoryEntry[]) => void;
  destroy: () => void;
} {
  const grid = document.createElement("section");
  grid.className = "home-grid home-layout ni-home desktop-scroll-surface";
  grid.setAttribute("aria-label", "主页");

  // Masthead: issue number, date, when it refreshes, and 换一批.
  const masthead = document.createElement("header");
  masthead.className = "ni-masthead";
  const issueNo = document.createElement("span");
  issueNo.className = "ni-issue-no";
  const issueDate = document.createElement("span");
  issueDate.className = "ni-issue-date";
  const spacer = document.createElement("span");
  spacer.className = "ni-spacer";
  const schedule = document.createElement("span");
  schedule.className = "ni-issue-schedule";
  schedule.textContent = "每天 06:00 更新";
  const refresh = document.createElement("button");
  refresh.type = "button";
  refresh.className = "ni-chip-button ni-refresh";
  refresh.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>换一批</span>';
  refresh.addEventListener("click", () => {
    refresh.disabled = true;
    refresh.classList.add("is-busy");
    void hooks.onRefreshTide().finally(() => { refresh.disabled = false; refresh.classList.remove("is-busy"); });
  });
  masthead.append(issueNo, issueDate, spacer, schedule, refresh);
  const paintIssue = () => {
    const issue = issueParts(new Date());
    issueNo.textContent = issue.no;
    issueDate.textContent = issue.date;
  };
  paintIssue();

  // Lead story.
  const hero = document.createElement("section");
  hero.className = "ni-hero";
  hero.dataset.homeSection = "discover";
  const lead = document.createElement("div");
  lead.className = "ni-lead";
  const headline = document.createElement("h1");
  headline.className = "ni-title";
  headline.textContent = "今日潮汐";
  const issueNote = document.createElement("p");
  issueNote.className = "ni-note";
  issueNote.textContent = "按你最近常听的歌，每天早上 6 点换一批还没听过的新歌。";
  const actions = document.createElement("div");
  actions.className = "ni-actions";
  const playTide = document.createElement("button");
  playTide.type = "button";
  playTide.className = "ni-primary nt-issue-play";
  playTide.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5v14l12-7z" fill="currentColor"/></svg><span>播放全部</span>';
  playTide.addEventListener("click", () => hooks.onPlayTide());
  const openList = document.createElement("button");
  openList.type = "button";
  openList.className = "ni-secondary";
  openList.textContent = "打开列表";
  openList.addEventListener("click", () => hooks.onTide());
  actions.append(playTide, openList);

  const first = document.createElement("button");
  first.type = "button";
  first.className = "ni-first";
  first.hidden = true;
  const firstArt = document.createElement("span");
  firstArt.className = "ni-first-art cover-slot";
  paintCover(firstArt, undefined);
  const firstMeta = document.createElement("span");
  firstMeta.className = "ni-first-meta";
  const firstKicker = document.createElement("span");
  firstKicker.className = "ni-kicker";
  firstKicker.textContent = "今日第一首";
  const firstTitle = document.createElement("span");
  firstTitle.className = "ni-first-title";
  const firstArtist = document.createElement("span");
  firstArtist.className = "ni-first-artist";
  firstMeta.append(firstKicker, firstTitle, firstArtist);
  first.append(firstArt, firstMeta);
  let firstId = "";
  first.addEventListener("click", () => hooks.onPlayTide(firstId || undefined));
  lead.append(headline, issueNote, actions, first);

  const todayPanel = document.createElement("div");
  todayPanel.className = "ni-panel ni-today";
  const todayList = document.createElement("ol");
  todayList.className = "ni-track-list";
  todayList.setAttribute("aria-label", "今日潮汐歌曲");
  const todayEmpty = empty("正在整理今日潮汐…");
  todayPanel.append(todayList, todayEmpty);
  hero.append(lead, todayPanel);

  const recent = section("ni-recent nt-recent", "继续聆听", "全部足迹 →", () => hooks.onFootprint());
  const recentGrid = document.createElement("div");
  recentGrid.className = "ni-card-grid";
  const recentEmpty = empty("听过的歌会保留在这里，下次打开也能继续。");
  recent.append(recentGrid, recentEmpty);

  const library = section("ni-library nt-library", "你的歌单", "音乐库 →", () => hooks.onPlaylists());
  const libraryGrid = document.createElement("div");
  libraryGrid.className = "ni-card-grid";
  const libraryEmpty = empty("登录后显示云端歌单；本地音乐可直接添加。");
  library.append(libraryGrid, libraryEmpty);

  grid.append(masthead, hero, recent, library);
  root.append(grid);
  // Pixel covers stay available as an opt-in (设置 › 像素封面); off by default.
  const stopHalftones = installCoverHalftones(grid, ".ni-first-art, .ni-row-art, .ni-card-art");
  const issueTimer = window.setInterval(paintIssue, 60_000);

  let currentId = "";
  const markCurrent = () => {
    for (const row of Array.from(grid.querySelectorAll<HTMLElement>("[data-track-id]"))) {
      row.classList.toggle("is-current", row.dataset.trackId === currentId);
    }
  };

  return {
    element: grid,
    setQueue(snapshot) {
      const track = snapshot.index >= 0 ? snapshot.queue[snapshot.index] : undefined;
      currentId = track?.id ?? "";
      markCurrent();
    },
    setSession(session, availablePlaylists = session?.playlists ?? []) {
      const signedIn = session?.state === "logged_in";
      libraryGrid.replaceChildren();
      for (const playlist of availablePlaylists.slice(0, PLAYLIST_CARDS)) {
        const card = coverCard(playlist.name, `${playlist.trackCount} 首`, playlist.cover, `打开歌单 ${playlist.name}`);
        card.addEventListener("click", () => hooks.onPlaylists(playlist.id));
        libraryGrid.append(card);
      }
      libraryEmpty.textContent = signedIn ? "当前账号暂时没有云端歌单。" : "登录后显示云端歌单；本地音乐可直接添加。";
      libraryEmpty.hidden = availablePlaylists.length > 0;
    },
    setDiscover(count, note, lead, rows = lead ? [lead] : []) {
      issueNote.textContent = count > 0 && lead
        ? `从你最近常听的歌出发，找了 ${count} 首你还没听过的，风格不会偏太远。`
        : note || "打开今日潮汐，发现下一首喜欢的歌。";
      playTide.disabled = count === 0;
      first.hidden = !lead;
      firstId = lead?.id ?? "";
      if (lead) {
        firstTitle.textContent = lead.title;
        firstArtist.textContent = [lead.artist, lead.albumTitle].filter(Boolean).join(" · ");
        first.setAttribute("aria-label", `播放今日第一首 ${lead.title} · ${lead.artist}`);
        if (firstArt.dataset.cover !== (lead.cover ?? "")) {
          firstArt.dataset.cover = lead.cover ?? "";
          paintCover(firstArt, lead.cover);
        }
      }
      todayList.replaceChildren();
      rows.slice(0, TODAY_ROWS).forEach((hit, index) => {
        const item = document.createElement("li");
        const row = document.createElement("button");
        row.type = "button";
        row.className = hit.playable ? "ni-row" : "ni-row unavailable";
        row.dataset.trackId = hit.id;
        row.disabled = !hit.playable;
        row.setAttribute("aria-label", `播放 ${hit.title} · ${hit.artist}`);
        const number = document.createElement("span");
        number.className = "ni-row-no";
        number.textContent = String(index + 1).padStart(2, "0");
        const art = document.createElement("span");
        art.className = "ni-row-art cover-slot";
        paintCover(art, hit.cover, { lazy: true });
        const meta = document.createElement("span");
        meta.className = "ni-row-meta";
        const title = document.createElement("span");
        title.className = "ni-row-title";
        title.textContent = hit.title;
        const artist = document.createElement("span");
        artist.className = "ni-row-artist";
        artist.textContent = hit.artist;
        meta.append(title, artist);
        const album = document.createElement("span");
        album.className = "ni-row-album";
        album.textContent = hit.albumTitle ?? "";
        const time = document.createElement("span");
        time.className = "ni-row-time";
        time.textContent = hit.durationMs ? duration(hit.durationMs) : "";
        row.append(number, art, meta, album, time);
        row.addEventListener("click", () => hooks.onPlayTide(hit.id));
        item.append(row);
        todayList.append(item);
      });
      todayEmpty.textContent = note || "今日潮汐暂时没有可用歌曲。";
      todayEmpty.hidden = rows.length > 0;
      markCurrent();
    },
    setLocal(hits) {
      library.setAttribute("aria-label", hits.length ? `你的歌单，另有 ${hits.length} 首本地歌曲` : "你的歌单");
    },
    setHistory(rows) {
      recentGrid.replaceChildren();
      recentEmpty.hidden = rows.length > 0;
      for (const row of rows.slice(0, RECENT_CARDS)) {
        const card = coverCard(row.title, row.artist, row.cover, `播放 ${row.title} · ${row.artist}`);
        card.dataset.trackId = row.id;
        card.addEventListener("click", () => hooks.onPlayTrack(row));
        recentGrid.append(card);
      }
      markCurrent();
    },
    destroy() {
      window.clearInterval(issueTimer);
      stopHalftones();
      grid.remove();
    },
  };
}

function section(name: string, title: string, linkLabel: string, onLink: () => void): HTMLElement {
  const element = document.createElement("section");
  element.className = `ni-section ${name}`;
  element.dataset.homeSection = name.split(" ")[0]!.replace("ni-", "");
  const head = document.createElement("div");
  head.className = "ni-section-head";
  const heading = document.createElement("h2");
  heading.className = "ni-section-title";
  heading.textContent = title;
  const link = document.createElement("button");
  link.type = "button";
  link.className = "ni-section-link";
  link.textContent = linkLabel;
  link.addEventListener("click", onLink);
  head.append(heading, link);
  element.append(head);
  return element;
}

function coverCard(title: string, detail: string, cover: string | undefined, label: string): HTMLButtonElement {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "ni-card";
  card.setAttribute("aria-label", label);
  const art = document.createElement("span");
  art.className = "ni-card-art cover-slot";
  paintCover(art, cover, { lazy: true });
  const name = document.createElement("span");
  name.className = "ni-card-title";
  name.textContent = title;
  const meta = document.createElement("span");
  meta.className = "ni-card-meta";
  meta.textContent = detail;
  card.append(art, name, meta);
  return card;
}

function empty(message: string): HTMLParagraphElement {
  const element = document.createElement("p");
  element.className = "ni-empty";
  element.textContent = message;
  return element;
}

/** 「NO.323」「2026 年 11 月 19 日 · 星期四」: the issue counts tide days since 2026-01-01 and rolls at 06:00. */
export function issueParts(now: Date): { no: string; date: string } {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() - 6);
  const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate());
  const issue = Math.max(1, Math.round((midnight.getTime() - new Date(2026, 0, 1).getTime()) / 86_400_000) + 1);
  const week = ["日", "一", "二", "三", "四", "五", "六"][day.getDay()];
  return {
    no: `NO.${String(issue).padStart(3, "0")}`,
    date: `${day.getFullYear()} 年 ${day.getMonth() + 1} 月 ${day.getDate()} 日 · 星期${week}`,
  };
}

function duration(ms: number): string {
  const total = Math.round(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
