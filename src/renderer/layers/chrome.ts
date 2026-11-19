import type { HealthStatus, PlaybackSnapshot } from "../../shared/contract";
import {
  Captions,
  Compass,
  Heart,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide";
import { ICON_SIZE, iconButton, setIcon } from "../icons";
import { applyLike, isLiked, onLiked } from "../liked";
import { paintCover } from "../cover";
import { toggleNowPlaying, onShellView } from "../view";
import { mountMarquee } from "../marquee";

const STATUS_LABEL: Record<PlaybackSnapshot["status"], string> = {
  idle: "空闲",
  loading: "载入",
  playing: "播放中",
  paused: "已暂停",
  error: "出错",
};

const ERROR_LABEL: Record<NonNullable<PlaybackSnapshot["error"]>, string> = {
  empty_queue: "队列为空",
  track_missing: "曲目不存在",
  no_url: "没有可播放的地址",
  signed_out: "请先登录",
};

const PLAY_MODES = [
  { repeat: "all", shuffle: false, explore: false, label: "列表循环" },
  { repeat: "one", shuffle: false, explore: false, label: "单曲循环" },
  { repeat: "off", shuffle: false, explore: true, label: "顺序" },
  { repeat: "off", shuffle: true, explore: true, label: "随机" },
] as const;

export function mountChrome(root: HTMLElement): {
  setPlayback: (snapshot: PlaybackSnapshot) => void;
  setHealth: (status: HealthStatus) => void;
  setLattice: (on: boolean) => void;
  destroy: () => void;
} {
  root.replaceChildren();

  let latest: PlaybackSnapshot | null = null;

  const titlebar = document.createElement("header");
  titlebar.className = "tide-titlebar";
  titlebar.textContent = "潮汐";
  document.body.append(titlebar);

  const transport = document.createElement("footer");
  transport.className = "transport";

  const prev = iconButton("上一首", "SkipBack", SkipBack, ICON_SIZE.control);
  prev.addEventListener("click", () => {
    void window.tide.previous();
  });
  const play = iconButton("播放", "Play", Play, ICON_SIZE.play);
  play.classList.add("play");
  play.addEventListener("click", () => {
    if (latest?.status === "playing") void window.tide.pause();
    else {
      void window.tide.play();
    }
  });
  const next = iconButton("下一首", "SkipForward", SkipForward, ICON_SIZE.control);
  next.addEventListener("click", () => {
    void window.tide.next();
  });
  const mode = iconButton("列表循环", "Repeat", Repeat, ICON_SIZE.control);
  mode.addEventListener("click", () => {
    const index = modeIndex(latest);
    const next = PLAY_MODES[(index + 1) % PLAY_MODES.length] ?? PLAY_MODES[0];
    void window.tide.setMode({ repeat: next.repeat, shuffle: next.shuffle, explore: next.explore });
  });

  const cover = document.createElement("button");
  cover.type = "button";
  cover.className = "dock-cover";
  const syncCoverAction = () => {
    const label = document.documentElement.dataset.view === "playing" ? "返回上一页" : "打开歌词页";
    cover.setAttribute("aria-label", label); cover.title = label;
  };
  cover.addEventListener("click", toggleNowPlaying);
  const stopView = onShellView(syncCoverAction); syncCoverAction();
  paintCover(cover, undefined);
  const meta = document.createElement("div");
  meta.className = "meta";
  const titleRow = document.createElement("div");
  titleRow.className = "title-row";
  const like = iconButton("喜欢", "Heart", Heart, ICON_SIZE.control);
  like.addEventListener("click", () => {
    const track = latest && latest.index >= 0 ? latest.queue[latest.index] : undefined;
    if (!track) return;
    const wanted = !isLiked(track.id);
    void window.tide.likeSong(track.id, wanted).then((result) => {
      if (!result.ok) return;
      applyLike(track.id, result.liked);
    });
  });
  like.classList.add("like");
  const title = document.createElement("span");
  title.className = "track-title";
  const marquee = mountMarquee(title);
  titleRow.append(title);
  const detail = document.createElement("span");
  detail.className = "track-detail";
  meta.append(titleRow, detail);

  const seek = document.createElement("input");
  seek.type = "range";
  seek.min = "0";
  seek.max = "0";
  seek.value = "0";
  seek.step = "100";
  seek.setAttribute("aria-label", "进度");
  const seekPreview = document.createElement("output");
  seekPreview.className = "seek-preview";
  seekPreview.hidden = true;
  const previewSeek = () => {
    const duration = Number(seek.max);
    seekPreview.textContent = `${formatTime(Number(seek.value))} / ${formatTime(duration)}`;
    seek.setAttribute("aria-valuetext", seekPreview.textContent);
    seekPreview.style.setProperty("--seek-at", `${duration > 0 ? Number(seek.value) / duration * 100 : 0}%`);
  };
  let seeking = false;
  seek.addEventListener("pointerdown", () => {
    seeking = true;
    seekPreview.hidden = false;
    previewSeek();
  });
  seek.addEventListener("pointerup", () => {
    seeking = false;
    seekPreview.hidden = true;
  });
  seek.addEventListener("input", () => { seeking = true; seekPreview.hidden = false; previewSeek(); });
  seek.addEventListener("pointercancel", () => { seeking = false; seekPreview.hidden = true; });
  seek.addEventListener("blur", () => { seeking = false; seekPreview.hidden = true; });
  seek.addEventListener("keyup", () => { seeking = false; seekPreview.hidden = true; });
  seek.addEventListener("change", () => {
    seeking = false;
    seekPreview.hidden = true;
    void window.tide.seek(Number(seek.value));
  });

  const volume = document.createElement("input");
  volume.type = "range";
  volume.min = "0";
  volume.max = "100";
  volume.value = "80";
  volume.step = "1";
  volume.setAttribute("aria-label", "音量");
  let adjustingVolume = false;
  volume.addEventListener("pointerdown", () => {
    adjustingVolume = true;
  });
  volume.addEventListener("pointerup", () => {
    adjustingVolume = false;
  });
  volume.addEventListener("input", () => {
    volume.style.setProperty("--vol", `${volume.value}%`);
    void window.tide.setVolume(Number(volume.value) / 100);
  });

  const volumeIcon = document.createElement("span");
  volumeIcon.className = "volume-icon";
  volumeIcon.setAttribute("aria-hidden", "true");
  setIcon(volumeIcon, "Volume2", Volume2, ICON_SIZE.control);
  const volumeWrap = document.createElement("div");
  volumeWrap.className = "volume";
  volumeWrap.append(volumeIcon, volume);

  // 夜航期刊 dock: one slim row — song, three controls, an inline dot progress, tools.
  const timeNow = document.createElement("span");
  timeNow.className = "dock-time dock-time-now";
  const timeTotal = document.createElement("span");
  timeTotal.className = "dock-time dock-time-total";
  const seekTrack = document.createElement("div");
  seekTrack.className = "dock-seek-track";
  const seekDots = document.createElement("span");
  seekDots.className = "dock-seek-dots";
  seekDots.setAttribute("aria-hidden", "true");
  const seekFill = document.createElement("span");
  seekFill.className = "dock-seek-fill";
  seekFill.setAttribute("aria-hidden", "true");
  const seekHead = document.createElement("span");
  seekHead.className = "dock-seek-head";
  seekHead.setAttribute("aria-hidden", "true");
  seekTrack.append(seekDots, seekFill, seekHead, seek);
  const paintSeek = () => {
    const total = Number(seek.max);
    seekTrack.style.setProperty("--seek-p", `${total > 0 ? Math.min(100, Number(seek.value) / total * 100) : 0}%`);
    timeNow.textContent = formatTime(Number(seek.value));
    timeTotal.textContent = formatTime(total);
  };
  seek.addEventListener("input", paintSeek);
  const seekRow = document.createElement("div");
  seekRow.className = "dock-seek";
  seekRow.append(timeNow, seekTrack, timeTotal);
  seekRow.append(seekPreview);
  // Pill dock: a large play disc, the title centred over the progress, like and play mode.
  // Previous / next, volume, lyrics and queue live in a small tools pill above it.
  const center = document.createElement("div");
  center.className = "dock-center";
  center.append(meta, seekRow);
  const side = document.createElement("div");
  side.className = "dock-side";
  side.append(like, mode);
  const dockMain = document.createElement("div");
  dockMain.className = "dock-main";
  dockMain.append(cover, play, center, side);
  transport.append(dockMain);
  const lyricsButton = iconButton("歌词", "Captions", Captions, ICON_SIZE.control);
  lyricsButton.classList.add("dock-lyrics");
  lyricsButton.addEventListener("click", toggleNowPlaying);
  const queueButton = iconButton("播放队列", "ListMusic", ListMusic, ICON_SIZE.control);
  queueButton.addEventListener("click", () => document.querySelector<HTMLButtonElement>(".corner-queue")?.click());
  const pillDivider = document.createElement("span");
  pillDivider.className = "dock-pill-divider";
  pillDivider.setAttribute("aria-hidden", "true");
  const pill = document.createElement("div");
  pill.className = "dock-pill";
  pill.setAttribute("role", "toolbar");
  pill.setAttribute("aria-label", "播放工具");
  pill.append(prev, next, pillDivider, volumeWrap, lyricsButton, queueButton);
  const dock=document.createElement("div");dock.className="dock-shell";dock.append(transport);
  const zone=document.createElement("div");zone.className="dock-trigger";zone.setAttribute("aria-label","显示播放栏");root.append(dock,pill,zone);
  const abort=new AbortController();let hideTimer=0;
  const html=document.documentElement;
  // Browsing pages keep the dock pinned; the now-playing view is immersive and hides it.
  const immersive=()=>html.dataset.view==="playing";
  const conceal=()=>{html.dataset.dockVisible=immersive()?"false":"true";};
  const showDock=()=>{clearTimeout(hideTimer);html.dataset.dockVisible="true";};
  const hideDock=()=>{clearTimeout(hideTimer);hideTimer=window.setTimeout(()=>{if(!dock.matches(":hover")&&!zone.matches(":hover")&&!pill.matches(":hover")&&!dock.querySelector(":focus-visible")&&!pill.querySelector(":focus-visible"))conceal();},260);};
  for(const el of [zone,dock,pill]){el.addEventListener("pointerenter",showDock,{signal:abort.signal});el.addEventListener("pointerleave",hideDock,{signal:abort.signal});}for(const el of [dock,pill]){el.addEventListener("focusin",showDock,{signal:abort.signal});el.addEventListener("focusout",hideDock,{signal:abort.signal});}
  window.addEventListener("blur",conceal,{signal:abort.signal});
  document.addEventListener("pointerdown",e=>{if(e.target instanceof Node&&!dock.contains(e.target)&&!zone.contains(e.target)&&!pill.contains(e.target))conceal();},{signal:abort.signal});
  const viewWatch=new MutationObserver(conceal);viewWatch.observe(html,{attributes:true,attributeFilter:["data-view"]});abort.signal.addEventListener("abort",()=>viewWatch.disconnect());
  conceal();const dockResize=new ResizeObserver(()=>dock.style.setProperty("--dock-shell-h",`${transport.getBoundingClientRect().height}px`));dockResize.observe(transport);


  const setPlayback = (snapshot: PlaybackSnapshot) => {
    latest = snapshot;
    const track = snapshot.index >= 0 ? snapshot.queue[snapshot.index] : undefined;
    marquee.set(track?.title ?? "没有曲目");
    if (cover.dataset.cover !== (track?.cover ?? "")) {
      cover.dataset.cover = track?.cover ?? "";
      paintCover(cover, track?.cover);
    }
    const status = STATUS_LABEL[snapshot.status];
    const error = snapshot.error ? ERROR_LABEL[snapshot.error] : "";
    const position = formatTime(snapshot.positionMs);
    const duration = formatTime(track?.durationMs ?? 0);
    void position; void duration;
    const detailText = error ? `${status} · ${error}` : snapshot.status === "loading" ? `${track?.artist ?? "潮汐"} · ${status}` : (track?.artist ?? "潮汐");
    if (detail.textContent !== detailText) detail.textContent = detailText;

    like.hidden = !track;
    const liked = track ? isLiked(track.id) : false;
    like.classList.toggle("on", liked);
    like.setAttribute("aria-label", liked ? "取消喜欢" : "喜欢");
    setIcon(like, "Heart", Heart, ICON_SIZE.control, liked);

    const playing = snapshot.status === "playing";
    play.classList.toggle("is-playing", playing);
    play.setAttribute("aria-label", playing ? "暂停" : "播放");
    setIcon(play, playing ? "Pause" : "Play", playing ? Pause : Play, ICON_SIZE.play);
    const hasQueue = snapshot.queue.length > 0 && snapshot.index >= 0;
    const atStart = snapshot.index <= 0;
    const atEnd = snapshot.index < 0 || snapshot.index >= snapshot.queue.length - 1;
    prev.disabled = !hasQueue || (atStart && snapshot.repeat !== "all");
    next.disabled = !hasQueue || (atEnd && snapshot.repeat !== "all" && !(snapshot.shuffle && snapshot.queue.length > 1) && !snapshot.explore);

    const modeNow = PLAY_MODES[modeIndex(snapshot)] ?? PLAY_MODES[0];
    mode.setAttribute("aria-label", modeNow.label);
    mode.removeAttribute("aria-pressed"); // a cycle button, not a toggle
    const modeIcon = modeNow.label === "单曲循环" ? Repeat1 : modeNow.label === "随机" ? Shuffle : modeNow.label === "顺序" ? Compass : Repeat;
    const modeName = modeNow.label === "单曲循环" ? "Repeat1" : modeNow.label === "随机" ? "Shuffle" : modeNow.label === "顺序" ? "Compass" : "Repeat";
    setIcon(mode, modeName, modeIcon, ICON_SIZE.control);
    const volumeIconName = snapshot.volume <= 0 ? "VolumeX" : snapshot.volume < 0.5 ? "Volume1" : "Volume2";
    const volumeNode = snapshot.volume <= 0 ? VolumeX : snapshot.volume < 0.5 ? Volume1 : Volume2;
    setIcon(volumeIcon, volumeIconName, volumeNode, ICON_SIZE.control);

    const durationMs = track?.durationMs ?? 0;
    cover.disabled = !track;
    seek.max = String(durationMs);
    seek.disabled = !track;
    if (!seeking) seek.value = String(Math.min(snapshot.positionMs, durationMs));
    seek.dataset.playing = String(snapshot.status === "playing");
    seekTrack.dataset.playing = String(snapshot.status === "playing" && !seeking);
    paintSeek();
    seek.dispatchEvent(new Event("tide:progress"));
    if (!adjustingVolume) volume.value = String(Math.round(snapshot.volume * 100));
    volume.style.setProperty("--vol", `${volume.value}%`);
  };

  const setHealth = (status: HealthStatus) => {
    root.dataset.api = status.ok ? "ready" : "down";
  };

  const stopLiked = onLiked(() => {
    if (latest) setPlayback(latest);
  });

  return {
    setPlayback,
    setHealth,
    setLattice(on: boolean) {
      void on;
      // The lattice switch lives in Settings. The stage still follows appearance.
    },
    destroy: () => {
      abort.abort();clearTimeout(hideTimer);dockResize.disconnect();
      stopLiked();
      stopView();
      marquee.destroy();
      pill.remove();
      root.replaceChildren();
    },
  };
}

function modeIndex(snapshot: PlaybackSnapshot | null): number {
  if (!snapshot) return 0;
  const found = PLAY_MODES.findIndex((mode) =>
    mode.repeat === snapshot.repeat && mode.shuffle === snapshot.shuffle && mode.explore === snapshot.explore);
  return found >= 0 ? found : 0;
}

function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
