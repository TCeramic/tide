import { BookmarkPlus, Heart, MoreHorizontal, Play, Share2 } from "lucide";
import type { PlaylistCursor, PlaylistSummary, SearchHit } from "../shared/contract";
import { paintCover } from "./cover";
import { ICON_SIZE, iconButton, setIcon } from "./icons";
import { applyLike, isLiked } from "./liked";
import { playRecentTrack } from "./play-recent";
import { openTrackMenu } from "./track-menu";

export function songPageUrl(id: string): string {
  return `https://music.163.com/song?id=${encodeURIComponent(id)}`;
}

/** Song rows with a play shortcut and the N8 menu. */
export function fillTrackList(
  list: HTMLElement,
  hits: readonly SearchHit[],
  playlists: readonly PlaylistSummary[],
  note: (message: string, warn: boolean) => void,
  source?: PlaylistCursor,
  onRemove?: (id:string)=>void,
  // 只有搜索结果传 true：单曲按「最近播放」的方式插到当前曲目后面再播，不顶掉正在听的歌单。
  // 今日潮汐、每日推荐、本地音乐等列表仍然整列替换播放队列。
  insertOnly = false,
): void {
  list.replaceChildren();
  const playOne = (index: number, hit: SearchHit) => {
    if (source || !insertOnly) void window.tide.playHits([...hits], index, source);
    else void playRecentTrack(window.tide, hit);
  };
  const start = document.createElement("li");
  start.className = "hit-start";
  const startButton = document.createElement("button");
  startButton.type = "button";
  startButton.className = "text-button";
  startButton.textContent = "开始播放";
  startButton.addEventListener("click", async () => {
    const state=await window.tide.getPlayback();const playable=hits.map((h,i)=>h.playable?i:-1).filter(i=>i>=0);
    const index=state.shuffle?playable[Math.floor(Math.random()*playable.length)]??-1:playable[0]??-1;
    if (index < 0) {
      note("没有可播放的地址", true);
      return;
    }
    playOne(index, hits[index]!);
  });
  start.append(startButton);
  list.append(start);
  hits.forEach((hit, index) => {
    const item = document.createElement("li");
    item.className = "hit-row";

    const play = iconButton(hit.playable ? "播放" : "没有可播放的地址", "Play", Play, ICON_SIZE.row);
    play.disabled = !hit.playable;
    play.addEventListener("click", () => {
      if (!hit.playable) return;
      playOne(index, hit);
    });

    const art = document.createElement("span");
    art.className = "hit-cover";
    paintCover(art, hit.cover, { lazy: true });
    const main = document.createElement("button");
    main.type = "button";
    main.className = hit.playable ? "hit" : "hit unavailable";
    main.disabled = !hit.playable;
    const title = document.createElement("span");
    title.className = "hit-title";
    title.textContent = hit.title;
    const meta = document.createElement("span");
    meta.className = "hit-meta";
    meta.textContent = hit.playable ? hit.artist : `${hit.artist} · 没有可播放的地址`;
    main.append(title, meta);
    if (hit.playable) {
      main.addEventListener("click", () => {
        list.dataset.selected = String(index);
        list.querySelectorAll(".hit").forEach((row) => row.classList.remove("is-selected"));
        main.classList.add("is-selected");
      });
      main.addEventListener("dblclick", () => {
        playOne(index, hit);
      });
    }

    const likedNow = isLiked(hit.id, hit.liked);
    const like = iconButton(likedNow ? "取消喜欢" : "喜欢", "Heart", Heart, ICON_SIZE.row);
    like.classList.toggle("on", likedNow);
    if (likedNow) setIcon(like, "Heart", Heart, ICON_SIZE.row, true);
    like.addEventListener("click", () => {
      const wanted = !isLiked(hit.id, hit.liked);
      void window.tide.likeSong(hit.id, wanted).then((result) => {
        if (!result.ok) {
          note(result.message, true);
          return;
        }
        applyLike(hit.id, result.liked);
        note(result.message, false);
      });
    });

    const more = iconButton("更多", "MoreHorizontal", MoreHorizontal, ICON_SIZE.row);
    const menu = document.createElement("div");
    menu.className = "track-menu";
    menu.hidden = true;
    more.addEventListener("click", () => {
      openTrackMenu(menu, more);
    });
    more.setAttribute("aria-haspopup", "dialog"); more.setAttribute("aria-expanded", "false");
    item.addEventListener("contextmenu", event => { event.preventDefault(); openTrackMenu(menu, more, { x:event.clientX,y:event.clientY }); });

    const playItem = menuButton("播放", () => {
      if (!hit.playable) {
        note("没有可播放的地址", true);
        return;
      }
      playOne(index, hit);
    });
    playItem.disabled = !hit.playable;
    const nextItem = menuButton("下一首播放", () => {
      void window.tide.playNext(hit).then(() => note("已插到下一首", false));
    });
    const likeItem = menuButton("喜欢", () => like.click());
    const shareItem = menuButton("分享链接", () => {
      const url = songPageUrl(hit.id);
      void navigator.clipboard.writeText(url).then(
        () => note("链接已复制", false),
        () => note(`复制失败：${url}`, true),
      );
    });

    // 收藏控件在「更多」菜单和收藏快捷按钮里各有一份，但快捷按钮只弹收藏菜单。
    const collectControls = () => {
      const collect = document.createElement("label");
      collect.className = "collect";
      collect.textContent = "收藏到…";
      const picker = document.createElement("select");
      picker.setAttribute("aria-label", "收藏到歌单");
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = playlists.length === 0 ? "请先登录" : "选择歌单";
      picker.append(empty);
      for (const playlist of playlists) {
        const option = document.createElement("option");
        option.value = playlist.id;
        option.textContent = playlist.name;
        picker.append(option);
      }
      const save = menuButton("收藏", () => {
        if (picker.value.length === 0) {
          note(playlists.length === 0 ? "请先登录后再收藏" : "先选一个歌单", true);
          return;
        }
        void (picker.value.startsWith("tide-list-")?window.tide.addToTidePlaylist(picker.value,hit):window.tide.collectSong(picker.value, hit.id)).then((result) => {
          note(result.message??(result.ok?"已收藏":"收藏失败"), !result.ok);
        });
      });
      collect.append(picker, save);
      return { element: collect, picker };
    };
    const inlineCollect = collectControls();
    menu.append(playItem, nextItem, likeItem, inlineCollect.element, shareItem);
    if(onRemove)menu.append(menuButton("从此歌单移除",()=>onRemove(hit.id)));

    const quickMenu = document.createElement("div");
    quickMenu.className = "track-menu track-collect-menu";
    quickMenu.hidden = true;
    const quickCollect = collectControls();
    quickMenu.append(quickCollect.element);
    item.append(quickMenu);

    const collectShortcut = iconButton("收藏到歌单", "BookmarkPlus", BookmarkPlus, ICON_SIZE.row);
    collectShortcut.classList.add("track-quick-collect");
    collectShortcut.setAttribute("aria-haspopup", "dialog"); collectShortcut.setAttribute("aria-expanded", "false");
    collectShortcut.onclick = () => { openTrackMenu(quickMenu, collectShortcut); quickCollect.picker.focus({ preventScroll: true }); };
    const shareShortcut = iconButton("分享歌曲链接", "Share2", Share2, ICON_SIZE.row);
    shareShortcut.classList.add("track-quick-share");
    shareShortcut.onclick = () => { void navigator.clipboard.writeText(songPageUrl(hit.id)).then(() => note("链接已复制", false), () => note("复制失败，请重试", true)); };

    // Album and length columns; the desktop layout shows them, narrow layouts hide them.
    const album = document.createElement("span");
    album.className = "hit-album";
    album.textContent = hit.albumTitle ?? "";
    const length = document.createElement("span");
    length.className = "hit-time";
    if (hit.durationMs > 0) {
      const total = Math.round(hit.durationMs / 1000);
      length.textContent = `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
    }
    // 夜航期刊 row: number, cover (turns into the play button on hover), title, album, length;
    // like / collect / more appear on hover. Share stays in the 更多 menu.
    const number = document.createElement("span");
    number.className = "hit-index";
    number.textContent = String(index + 1).padStart(2, "0");
    play.classList.add("hit-cover-play");
    const artWrap = document.createElement("span");
    artWrap.className = "hit-art";
    artWrap.append(art, play);
    void shareShortcut;
    item.append(number, artWrap, main, album, length, like, collectShortcut, more);
    list.append(item);
  });
}

function menuButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "text-button";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}
