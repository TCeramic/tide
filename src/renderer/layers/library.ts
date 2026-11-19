import { mountAbout } from "./about";
import { mountSourcesForm } from "./sources-form";
import { editTidePlaylist } from "./playlist-editor";
import { AUDIO_LEVELS, AUDIO_LEVEL_LABEL, type AudioLevel } from "../../core/audio-level";
import { MEDIA_ACTION_LABEL, MEDIA_CUSTOM_ACTIONS, type MediaShortcutMap } from "../../core/media-keys";
import type { TidePlaylist, ApiFailure, Appearance, PlaybackSnapshot, PlaylistSummary, SearchHit, SearchResult, SessionSnapshot } from "../../shared/contract";
import { SessionHistory, type SessionHistoryEntry } from "../session-history";
import { playRecentTrack } from "../play-recent";
import { isCoverStyleEnabled, setCoverStyleEnabled } from "../cover-halftone";
import {
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  Compass,
  Heart,
  House,
  Keyboard,
  List,
  ListMusic,
  LogIn,
  Radio,
  Search,
  Settings,
  Waypoints,
  X,
} from "lucide";
import type { IconNode } from "../icons";
import { ICON_SIZE, iconButton, prependIcon, setIcon } from "../icons";
import { setShellPage, shellPage, showHome, type ShellPage } from "../view";
import { createNativeSearch } from "../native-shell.js";
import { mountDeskForm } from "./desk-form";
import { mountHome } from "./home";
import { mountPresetForm } from "./preset-form";
import { mountPaletteMenu } from "./palette-menu";
import { applyLike, isLiked, onLiked, setLikedIds } from "../liked";
import { fillTrackList } from "../track-row";
import { mountProof } from "./proof-view";
import { paintCover } from "../cover";

const RISK_ACK = "tide.risk.ack";

/** Search, login, and playlist list inside #chrome. */
export function mountLibrary(root: HTMLElement): {
  setApiReady: (ready: boolean) => void;
  setBusPort: (port: number | undefined) => void;
  setPlayback: (status: string) => void;
  observePlayback: (snapshot: PlaybackSnapshot) => void;
  setQueue: (snapshot: PlaybackSnapshot) => void;
  notify: (message: string) => void;
  setLattice: (on: boolean) => void;
  setAppearance: (appearance: Appearance) => void;
  showHome: () => void;
  destroy: () => void;
} {
  const panel = document.createElement("aside");
  panel.className = "library";
  panel.setAttribute("aria-label", "网易云歌单");

  const searchHeading = heading("搜索", "Search", Search);

  const searchForm = document.createElement("form");
  searchForm.className = "search";
  const searchControl = createNativeSearch();
  const searchInput = searchControl.input as HTMLInputElement;
  searchInput.className = "search-input";
  searchInput.placeholder = "搜索音乐、歌手或专辑";
  searchInput.maxLength = 80;
  searchInput.setAttribute("aria-label", "搜索");
  const searchButton = iconButton("搜索", "Search", Search, ICON_SIZE.control);
  searchButton.type = "submit";
  searchButton.disabled = true;
  searchInput.disabled = true;
  const tabs = document.createElement("div");
  tabs.className = "search-tabs";
  tabs.id = "search-categories";
  tabs.hidden = true;
  tabs.setAttribute("role", "group");
  tabs.setAttribute("aria-label", "搜索分类");
  searchInput.setAttribute("aria-controls", tabs.id);
  searchInput.setAttribute("aria-expanded", "false");
  const tabSong = button("单曲");
  const tabArtist = button("歌手");
  const tabAlbum = button("专辑");
  const tabLyric = button("歌词");
  const SOURCE_KEY = "tide.search.source";
  const sourceSelect = document.createElement("select");
  sourceSelect.className = "source-select";
  sourceSelect.setAttribute("aria-label", "音源");
  const sourceNames = new Map<string, string>([["netease", "网易云"]]);
  const sourceName = (id: string) => sourceNames.get(id) ?? id;
  const readSource = (): string => {
    try { return localStorage.getItem(SOURCE_KEY) ?? "netease"; } catch { return "netease"; }
  };
  const writeSource = (id: string) => {
    try { localStorage.setItem(SOURCE_KEY, id); } catch { /* 存储不可用时只在本次会话生效 */ }
  };
  const paintSources = (rows: readonly { id: string; name: string; requiresLogin: boolean; loggedIn: boolean }[]) => {
    sourceNames.clear();
    sourceNames.set("netease", "网易云");
    for (const row of rows) {
      if (row.id === "netease") continue;
      sourceNames.set(row.id, row.requiresLogin && !row.loggedIn ? `${row.name}（需登录）` : row.name);
    }
    const wanted = sourceSelect.value || readSource();
    const options = [...sourceNames].map(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      return option;
    });
    sourceSelect.replaceChildren(...options);
    sourceSelect.value = sourceNames.has(wanted) ? wanted : "netease";
  };
  paintSources([]);
  const refreshSources = () => {
    void window.tide.sources().then(reply => { if (!disposed && reply.ok) paintSources(reply.sources); }).catch(() => {});
  };
  const sourcesChanged = () => refreshSources();
  window.addEventListener("tide:sources-changed", sourcesChanged);
  sourceSelect.addEventListener("change", () => {
    writeSource(sourceSelect.value);
    syncSourceTabs();
    if (!searchPage.hidden && searchInput.value.trim()) searchForm.requestSubmit();
  });
  tabs.append(tabSong, tabArtist, tabAlbum, tabLyric);
  const sourceChip = document.createElement("label");
  sourceChip.className = "source-chip";
  sourceChip.title = "搜索音源";
  const sourceDot = document.createElement("span");
  sourceDot.className = "source-chip-dot";
  sourceDot.setAttribute("aria-hidden", "true");
  sourceChip.append(sourceDot, sourceSelect);
  // Categories and the source chip share one row inside the field, so they never overlap.
  const searchTools = document.createElement("div");
  searchTools.className = "search-tools";
  searchTools.append(tabs, sourceChip);
  searchForm.append(searchControl.element, searchTools, searchButton);
  const expandSearch = (open: boolean) => {
    tabs.hidden = !open;
    searchForm.classList.toggle("search-active", open);
    searchInput.setAttribute("aria-expanded", String(open));
  };
  searchForm.addEventListener("focusin", () => expandSearch(true));
  searchForm.addEventListener("focusout", () => window.setTimeout(() => {
    if (!searchForm.contains(document.activeElement)) expandSearch(false);
  }));
  searchForm.addEventListener("keydown", event => {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); searchInput.blur(); expandSearch(false); }
  });

  const searchNote = document.createElement("p");
  searchNote.className = "library-note";
  searchNote.hidden = true;

  const hits = document.createElement("ul");
  hits.className = "hits";

  const viewBar = document.createElement("div");
  viewBar.className = "view-bar";
  viewBar.hidden = true;
  const back = button("返回");
  prependIcon(back, "ChevronLeft", ChevronLeft, ICON_SIZE.row);
  const viewTitle = document.createElement("span");
  prependIcon(viewBar, "List", List, ICON_SIZE.row);
  viewBar.append(back, viewTitle);

  const tideHeading = heading("今日潮汐 · 探索", "Compass", Compass);
  const tideButton = button("查看探索");
  const tideRefresh = button("刷新今日潮汐");
  let todayRows: SearchHit[] = [];
  const tideActions = document.createElement("div");
  tideActions.className = "library-actions";
  tideActions.append(tideButton);
  tideRefresh.hidden = true; viewBar.append(tideRefresh);

  const recommendHeading = heading("推荐", "Radio", Radio);
  recommendHeading.hidden = true;
  const dailyButton = button("每日推荐");
  const radarButton = button("私人雷达");
  const fmButton = button("私人 FM");
  const recommend = document.createElement("div");
  recommend.className = "library-actions";
  recommend.hidden = true;
  recommend.append(dailyButton, radarButton, fmButton);

  const queueDetails = document.createElement("section");
  queueDetails.className = "queue-panel";
  const queueSummary = document.createElement("h2");
  const queueLabel = document.createElement("span");
  queueLabel.textContent = "播放队列";
  prependIcon(queueSummary, "ListMusic", ListMusic, ICON_SIZE.row);
  queueSummary.append(queueLabel);
  const queuePosition = document.createElement("p");
  queuePosition.className = "queue-position library-note";
  queuePosition.setAttribute("aria-label", "当前歌曲播放位置");
  const queueTools = document.createElement("div");
  queueTools.className = "library-actions";
  const clearQueue = button("清空");
  const dislike = button("不喜欢");
  queueTools.append(clearQueue, dislike);
  const qualityLabel = document.createElement("label");
  qualityLabel.className = "quality";
  qualityLabel.append("音质");
  const quality = document.createElement("select");
  quality.setAttribute("aria-label", "音质");
  for (const level of AUDIO_LEVELS) {
    const option = document.createElement("option");
    option.value = level;
    option.textContent = AUDIO_LEVEL_LABEL[level];
    quality.append(option);
  }
  qualityLabel.append(quality);
  const queueList = document.createElement("ul");
  queueList.className = "queue-list";
  queueDetails.append(queueSummary, queuePosition, queueTools, queueList);

  const keyPanel = document.createElement("details");
  keyPanel.className = "key-panel";
  const keySummary = document.createElement("summary");
  keySummary.textContent = "热键";
  prependIcon(keySummary, "Keyboard", Keyboard, ICON_SIZE.row);
  const captureRow = document.createElement("label");
  captureRow.className = "key-capture";
  const captureBox = document.createElement("input");
  captureBox.type = "checkbox";
  captureBox.checked = true;
  captureBox.setAttribute("aria-label", "接管系统媒体键");
  const captureText = document.createElement("span");
  captureText.textContent = "接管系统媒体键";
  captureRow.append(captureBox, captureText);
  const keyForm = document.createElement("div");
  keyForm.className = "library-form";
  const keyInputs = {} as Record<(typeof MEDIA_CUSTOM_ACTIONS)[number], HTMLInputElement>;
  for (const action of MEDIA_CUSTOM_ACTIONS) {
    const field = document.createElement("label");
    field.className = "key-row";
    field.append(MEDIA_ACTION_LABEL[action]);
    const input = document.createElement("input");
    input.type = "text";
    input.className = "key-input";
    input.maxLength = 64;
    input.spellcheck = false;
    input.placeholder = "";
    input.setAttribute("aria-label", MEDIA_ACTION_LABEL[action]);
    keyInputs[action] = input;
    field.append(input);
    keyForm.append(field);
  }
  const keySave = button("保存按键");
  const keyNote = document.createElement("p");
  keyNote.className = "library-note";
  keyNote.hidden = true;
  keyForm.append(keySave);
  keyPanel.append(keySummary, captureRow, keyForm, keyNote);

  const showKeyResult = (shortcuts: MediaShortcutMap, messages: string[]) => {
    for (const action of MEDIA_CUSTOM_ACTIONS) keyInputs[action].value = shortcuts[action];
    keyNote.hidden = messages.length === 0;
    keyNote.textContent = messages.join(" ");
    keyNote.classList.toggle("warn", messages.length > 0);
  };

  const loginHeading = document.createElement("h2");
  loginHeading.className = "with-icon";
  const loginLabel = document.createElement("span");
  loginLabel.textContent = "登录网易云";
  prependIcon(loginHeading, "LogIn", LogIn, ICON_SIZE.row);
  loginHeading.append(loginLabel);

  const note = document.createElement("p");
  note.className = "library-note";
  note.textContent = "正在连接本地 API…";

  const list = document.createElement("ul");
  list.className = "playlist playlists";

  const actions = document.createElement("div");
  actions.className = "library-actions";

  const refresh = button("刷新");
  const qrButton = button("显示二维码");
  const logout = button("退出登录");
  logout.hidden = true;
  actions.append(refresh, logout);

  const qr = document.createElement("img");
  qr.className = "qr";
  qr.alt = "登录二维码";
  qr.hidden = true;

  const qrNote = document.createElement("p");
  qrNote.className = "library-note";
  qrNote.hidden = true;

  const cookieInput = document.createElement("textarea");
  cookieInput.className = "cookie-input";
  cookieInput.placeholder = "或粘贴 Cookie，需要包含 MUSIC_U";
  cookieInput.spellcheck = false;
  cookieInput.autocomplete = "off";
  cookieInput.setAttribute("aria-label", "Cookie");

  const save = button("保存 Cookie");

  const form = document.createElement("div");
  form.className = "library-form";
  form.append(qrButton, qr, qrNote, cookieInput, save);

  const bus = document.createElement("details");
  bus.className = "bus-panel";
  const busSummary = document.createElement("summary");
  busSummary.textContent = "指令总线";
  prependIcon(busSummary, "Waypoints", Waypoints, ICON_SIZE.row);
  const busBody = document.createElement("p");
  busBody.className = "library-note";
  busBody.textContent = "本机 127.0.0.1 。令牌在 userData/bus-token 。示例：POST /command {\"command\":\"playback.pause\"}";
  const busPlay = button("播放");
  const busPause = button("暂停");
  const busStatus = document.createElement("p");
  busStatus.className = "library-note";
  busStatus.textContent = "状态：空闲";
  bus.append(busSummary, busBody, busPlay, busPause, busStatus);

  const settingsPanel = document.createElement("section");
  settingsPanel.className = "settings-panel";
  const settingsSummary = document.createElement("h2");
  settingsSummary.textContent = "设置";
  prependIcon(settingsSummary, "Settings", Settings, ICON_SIZE.row);
  const latticeRow = document.createElement("label");
  latticeRow.className = "key-capture";
  const latticeBox = document.createElement("input");
  latticeBox.type = "checkbox";
  latticeBox.checked = false;
  latticeBox.setAttribute("aria-label", "点阵");
  const latticeText = document.createElement("span");
  latticeText.textContent = "点阵";
  latticeRow.append(latticeBox, latticeText);
  latticeBox.addEventListener("change", () => {
    void window.tide.setAppearance({ lattice: latticeBox.checked });
  });
  const deskForm = mountDeskForm();
  const presets = mountPresetForm();
  const paletteMenu = mountPaletteMenu();
  const about=mountAbout();
  const sourcesForm=mountSourcesForm();
  const miniOpen=button("打开小窗播放器");miniOpen.onclick=()=>void window.tide.setMiniPlayer({open:true});
  const navigation=document.createElement("nav");navigation.className="settings-tabs";navigation.setAttribute("aria-label","设置分类");
  const appearance=document.createElement("section");appearance.append(presets.element,paletteMenu.button);
  if (document.documentElement.dataset.mobile !== "true") {
    const label = document.createElement("label"); label.className = "pixel-cover-setting";
    const toggle = document.createElement("input"); toggle.type = "checkbox"; toggle.checked = isCoverStyleEnabled();
    toggle.addEventListener("change", () => setCoverStyleEnabled(toggle.checked));
    label.append(toggle, " 点阵复古像素封面"); appearance.append(label);
  }
  const playback=document.createElement("section");playback.append(qualityLabel,miniOpen);
  const shortcuts=document.createElement("section");keyPanel.open=true;shortcuts.append(keyPanel);
  const desktop=document.createElement("section");if(deskForm.element instanceof HTMLDetailsElement)deskForm.element.open=true;desktop.append(deskForm.element);
  about.element.append(riskNotice());
  const categories=[["外观",appearance],["播放",playback],["音源",sourcesForm.element],["快捷键",shortcuts],["桌面歌词",desktop],["关于",about.element]] as const;
  for(const [index,[label,panel]]of categories.entries()){panel.classList.add("settings-category");panel.hidden=index!==0;const tab=button(label);tab.setAttribute("role","tab");tab.setAttribute("aria-selected",String(index===0));tab.onclick=()=>{for(const other of Array.from(navigation.children))other.setAttribute("aria-selected",String(other===tab));for(const [,other]of categories)other.hidden=other!==panel;};navigation.append(tab);}
  navigation.setAttribute("role","tablist");settingsPanel.append(settingsSummary,navigation,...categories.map(([,panel])=>panel));

  const topbar = document.createElement("div");
  topbar.className = "topbar";
  const homeButton = iconButton("主页", "House", House, ICON_SIZE.control);
  homeButton.classList.add("home-mark");
  const primaryNav = document.createElement("nav");
  primaryNav.className = "tide-nav";
  primaryNav.id = "tide-primary-nav";
  primaryNav.dataset.expanded = "false";
  primaryNav.setAttribute("aria-label", "主导航");
  const navToggle = button("");
  navToggle.className = "tide-nav-toggle";
  navToggle.title = "展开主导航";
  navToggle.setAttribute("aria-label", "展开主导航");
  navToggle.setAttribute("aria-controls", primaryNav.id);
  navToggle.setAttribute("aria-expanded", "false");
  prependIcon(navToggle, "ChevronRight", ChevronRight, ICON_SIZE.row);
  const setNavExpanded = (expanded: boolean) => {
    primaryNav.dataset.expanded = String(expanded);
    navToggle.setAttribute("aria-expanded", String(expanded));
    navToggle.setAttribute("aria-label", expanded ? "收起主导航" : "展开主导航");
    navToggle.title = expanded ? "收起主导航" : "展开主导航";
    setIcon(navToggle, expanded ? "ChevronLeft" : "ChevronRight", expanded ? ChevronLeft : ChevronRight, ICON_SIZE.row);
  };
  navToggle.addEventListener("click", () => setNavExpanded(primaryNav.dataset.expanded !== "true"));
  // 夜航期刊: the island always shows its labels; the collapse toggle is retired.
  setNavExpanded(true);
  navToggle.hidden = true;
  const brand = document.createElement("button");
  brand.type = "button";
  brand.className = "tide-brand";
  brand.setAttribute("aria-label", "Tide 首页");
  brand.append(tideMark(), Object.assign(document.createElement("span"), { className: "tide-brand-word", textContent: "TIDE" }));
  brand.addEventListener("click", () => navigate("home"));
  primaryNav.append(brand, navToggle);
  const pageButtons = new Map<ShellPage, HTMLButtonElement>();
  const pageSpecs = [
    ["home", "首页", "House", House],
    ["explore", "探索", "Compass", Compass],
    ["library", "歌单", "ListMusic", ListMusic],
    ["proof", "脉络", "Waypoints", Waypoints],
    ["footprint", "足迹", "Radio", Radio],
  ] as const;
  for (const [page, label, iconName, icon] of pageSpecs) {
    const item = button("");
    item.className = "tide-nav-item";
    item.dataset.page = page;
    item.setAttribute("aria-label", label);
    item.title = label;
    item.setAttribute("aria-current", page === "home" ? "page" : "false");
    item.addEventListener("click", () => navigate(page));
    prependIcon(item, iconName, icon, ICON_SIZE.row);
    const labelText = document.createElement("span");
    labelText.className = "tide-nav-label";
    labelText.textContent = label;
    item.append(labelText);
    pageButtons.set(page, item);
    primaryNav.append(item);
  }
  primaryNav.addEventListener("keydown", event => {
    if (!(event instanceof KeyboardEvent) || !["ArrowLeft", "ArrowRight", "Home", "End", "Escape"].includes(event.key)) return;
    if (event.key === "Escape") {
      if (primaryNav.dataset.expanded === "true") {
        event.preventDefault();
        setNavExpanded(false);
        navToggle.focus();
      }
      return;
    }
    const items = [...pageButtons.values()];
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    const index = event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
        : (current + (event.key === "ArrowRight" ? 1 : -1) + items.length) % items.length;
    items[index]?.focus();
  });
  if (document.documentElement.dataset.mobile === "true") topbar.append(homeButton);
  topbar.append(primaryNav, searchForm);

  const queueCol = document.createElement("aside");
  queueCol.className = "queue-col corner-panel glass";
  queueCol.hidden = true;
  queueCol.setAttribute("aria-label", "播放队列");
  queueCol.append(queueDetails);
  const queuePeek = document.createElement("div");
  queuePeek.className = "peek peek-queue";
  queuePeek.tabIndex = 0;
  queuePeek.setAttribute("aria-label", "显示播放队列");
  const queueButton = iconButton("播放队列", "ListMusic", ListMusic, ICON_SIZE.control);
  queueButton.classList.add("corner-btn", "corner-queue");
  queueButton.setAttribute("aria-expanded", "false");
  queuePeek.append(queueButton);
  queuePeek.tabIndex=0;queuePeek.setAttribute("aria-label","显示播放队列");
  let queueTimer: ReturnType<typeof setTimeout> | undefined;
  const showQueue = (show: boolean) => {
    clearTimeout(queueTimer);
    queueCol.hidden = !show;
    queueButton.dataset.open = String(show);
    queueButton.setAttribute("aria-expanded", String(show));
  };
  const delayQueue = () => { queueTimer = setTimeout(() => {
    if (!queueCol.matches(":hover, :focus-within") && !queuePeek.matches(":hover, :focus-within")) showQueue(false);
  }, 240); };
  queuePeek.addEventListener("pointerenter", () => showQueue(true));
  queuePeek.addEventListener("focusin", () => showQueue(true));
  queuePeek.addEventListener("pointerleave", delayQueue);
  queuePeek.addEventListener("focusout", delayQueue);
  queueCol.addEventListener("pointerenter", () => clearTimeout(queueTimer));
  queueCol.addEventListener("pointerleave", delayQueue);
  queueCol.addEventListener("focusout", delayQueue);
  queueButton.addEventListener("click", () => {showQueue(queueCol.hidden);queueButton.blur();});

  const sheet = document.createElement("section");
  sheet.className = "browse-sheet glass";
  sheet.hidden = true;
  const searchPage=document.createElement("section");searchPage.className="browse-sheet glass search-page";searchPage.hidden=true;searchPage.setAttribute("aria-label","搜索结果");
  const searchHeader=document.createElement("header");searchHeader.className="search-page-header";
  const searchBack=button("返回主页"),searchTitle=document.createElement("h2");searchBack.addEventListener("click",()=>showHomeCards());searchHeader.append(searchBack,searchTitle);
  const searchMore=button("加载更多"),searchEnd=document.createElement("p");searchMore.className="text-button search-more";searchEnd.className="library-note";
  searchPage.append(searchHeader,searchMore,searchEnd);
  const footprintPage = document.createElement("section");
  footprintPage.className = "browse-sheet glass session-footprint desktop-scroll-surface";
  footprintPage.hidden = true;
  const footprintHeader = document.createElement("header");
  const footprintTitle = document.createElement("h2");
  footprintTitle.textContent = "音乐足迹";
  const footprintList = document.createElement("ol");
  footprintList.className = "session-history-list desktop-scroll-surface";
  const footprintEmpty = document.createElement("p");
  footprintEmpty.className = "session-history-empty";
  footprintEmpty.textContent = "还没有播放记录，听过的歌曲会出现在这里。";
  footprintHeader.append(footprintTitle);
  footprintPage.append(footprintHeader, footprintList, footprintEmpty);
  const playlistHero=document.createElement("div");playlistHero.className="playlist-hero";playlistHero.hidden=true;sheet.append(playlistHero);
  let detailFromSearch=false;
  const libraryTabs = document.createElement("div");
  libraryTabs.className = "library-tabs";
  libraryTabs.setAttribute("role", "tablist");
  libraryTabs.setAttribute("aria-label", "音乐库类别");
  const playlistsTab = button("全部歌单");
  playlistsTab.setAttribute("role", "tab");
  playlistsTab.setAttribute("aria-selected", "true");
  const localLibraryTab = button("本地音乐");
  localLibraryTab.setAttribute("role", "tab");
  localLibraryTab.setAttribute("aria-selected", "false");
  libraryTabs.append(playlistsTab, localLibraryTab);
  const localActions = document.createElement("div");
  localActions.className = "local-actions";
  localActions.hidden = true;
  const localHeading = document.createElement("h2");
  localHeading.textContent = "本地音乐";
  const addLocal = button("添加本地音乐");
  localActions.append(localHeading, addLocal);
  const playlistPageTitle=document.createElement("h2");playlistPageTitle.className="playlist-page-title";playlistPageTitle.textContent="我的歌单";const createPlaylist=button("创建歌单");createPlaylist.className="text-button playlist-create";createPlaylist.addEventListener("click",()=>editTidePlaylist(undefined,async id=>{await refreshTideLists();showTidePlaylist(id);}));sheet.append(libraryTabs,playlistPageTitle,createPlaylist);
  sheet.append(viewBar,playlistHero, localActions, searchNote, hits, tideHeading, tideActions, recommendHeading, recommend, list);

  const loginPeek = document.createElement("div");
  loginPeek.className = "peek peek-login";
  const loginButton = iconButton("登录", "LogIn", LogIn, ICON_SIZE.control);
  loginButton.classList.add("corner-btn", "corner-login");
  loginPeek.append(loginButton);
  const settingsPeek = document.createElement("div");
  settingsPeek.className = "peek peek-settings";
  const settingsButton = iconButton("设置", "Settings", Settings, ICON_SIZE.control);
  settingsButton.classList.add("corner-btn", "corner-settings");
  settingsPeek.append(settingsButton);
  const loginPop = document.createElement("section");
  loginPop.className = "corner-panel login-panel glass";
  loginPop.hidden = true;
  loginPop.append(loginHeading, note, actions, form);
  const settingsPop = document.createElement("section");
  settingsPop.className = "corner-panel settings-pop glass";
  settingsPop.hidden = true;
  settingsPop.append(settingsPanel);

  const markPage = (page: ShellPage | "search") => {
    for (const [name, item] of pageButtons) {
      const current = name === page;
      if (current) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    }
  };
  const markLibraryTab = (mode: "playlists" | "local") => {
    playlistsTab.setAttribute("aria-selected", String(mode === "playlists"));
    localLibraryTab.setAttribute("aria-selected", String(mode === "local"));
  };
  const showSheet = (mode: "playlists" | "explore" | "local" | "detail" = "playlists") => {
    currentTideId = null;
    home.element.hidden = true;
    proofHost.hidden = true;
    searchPage.hidden = true;
    footprintPage.hidden = true;
    sheet.hidden = false;
    sheet.dataset.section = mode === "detail" ? "playlist" : mode;
    playlistHero.hidden = mode !== "detail";
    libraryTabs.hidden = mode !== "playlists" && mode !== "local";
    if (mode === "playlists" || mode === "local") markLibraryTab(mode);
    localActions.hidden = mode !== "local";
    playlistPageTitle.hidden = mode !== "playlists";
    createPlaylist.hidden = mode !== "playlists";
    list.hidden = mode !== "playlists";
    tideHeading.hidden = mode !== "explore";
    tideActions.hidden = mode !== "explore";
    recommendHeading.hidden = mode !== "explore" || currentSession?.state !== "logged_in";
    recommend.hidden = mode !== "explore" || currentSession?.state !== "logged_in";
    if (mode === "playlists" || mode === "explore" || mode === "local") {
      viewBar.hidden = true;
      if (mode !== "local") hits.replaceChildren();
      showSearchNote("", false);
    }
    sheet.insertBefore(searchNote, hits.parentElement === sheet ? hits : localActions.nextSibling);
    sheet.insertBefore(hits, tideHeading);
    showHome();
    const page: ShellPage = mode === "explore" ? "explore" : "library";
    setShellPage(page);
    markPage(page);
  };
  const showHomeCards = () => {
    if(!home.element.hidden&&document.documentElement.dataset.view==='home'&&sheet.hidden&&searchPage.hidden&&proofHost.hidden&&footprintPage.hidden)return;
    detailFromSearch=false;
    showQueue(false);
    sheet.hidden = true;searchPage.hidden=true;footprintPage.hidden=true;
    proofHost.hidden = true;
    proof.stop();
    home.element.hidden = false;
    showHome();
    markPage("home");
  };
  loginButton.addEventListener("click", () => {
    loginPop.hidden = !loginPop.hidden;
    loginButton.dataset.open = loginPop.hidden ? "false" : "true";loginButton.blur();
    settingsPop.hidden = true;
    settingsButton.dataset.open = "false";
  });
  settingsButton.addEventListener("click", () => {
    settingsPop.hidden = !settingsPop.hidden;
    settingsButton.dataset.open = settingsPop.hidden ? "false" : "true";settingsButton.blur();
    loginPop.hidden = true;
    loginButton.dataset.open = "false";
  });

  const autoHide=(peek:HTMLElement,pop:HTMLElement,control:HTMLElement)=>{
    let timer=0;const cancel=()=>{clearTimeout(timer);timer=0;};
    const leave=()=>{cancel();timer=window.setTimeout(()=>{const editing=pop.contains(document.activeElement)&&document.activeElement?.matches("input,select,textarea");if(!peek.matches(":hover")&&!pop.matches(":hover")&&!editing){pop.hidden=true;control.dataset.open="false";if(control===document.activeElement)control.blur();}},260);};
    for(const el of [peek,pop]){el.addEventListener("pointerenter",cancel);el.addEventListener("pointerleave",leave);el.addEventListener("focusout",leave);}
  };autoHide(loginPeek,loginPop,loginButton);autoHide(settingsPeek,settingsPop,settingsButton);

  const proofHost = document.createElement("section");
  proofHost.className = "proof-host";
  proofHost.hidden = true;
  const proof = mountProof(proofHost, (id, name) => {
    showSearchNote(name, false);
    const numeric = /^\d{1,20}$/.test(id);
    if (!numeric) return;
    const index = lastQueue?.queue.findIndex((track) => track.id === id) ?? -1;
    if (index >= 0) void window.tide.changeTrack(index);
  }, showHomeCards);
  const home = mountHome(root, {
    onPlaylists: (playlistId) => { void openHomePlaylist(playlistId); },
    onDaily: () => {
      showSheet("explore");
      proofHost.hidden = true;
      dailyButton.click();
    },
    onTide: () => {
      showSheet("explore");
      proofHost.hidden = true;
      tideButton.click();
    },
    onProof: () => {
      sheet.hidden = true;searchPage.hidden=true;footprintPage.hidden=true;
      home.element.hidden = true;
      proofHost.hidden = false;
      showHome();setShellPage("proof");markPage("proof");
      proof.show(playlists, (lastQueue?.queue ?? []).map(track => ({ ...track, playable: true })));
    },
    onPlayTide: (startId) => {
      const start = (rows: SearchHit[]) => {
        const playable = rows.filter((hit) => hit.playable);
        const index = startId ? Math.max(0, playable.findIndex((hit) => hit.id === startId)) : 0;
        if (playable.length) void window.tide.playHits(playable, index);
        else showSearchNote("今日潮汐暂时没有可播放的歌曲", true);
      };
      if (todayRows.length) { start(todayRows); return; }
      void window.tide.tideToday().then((result) => {
        if (disposed || !result.ok) return;
        todayRows = result.hits.slice(0, 20);
        start(todayRows);
      });
    },
    onRefreshTide: async () => {
      try {
        const result = await window.tide.tideToday(true);
        if (disposed) return;
        const rows = result.ok ? result.hits.slice(0, 20) : [];
        if (!rows.length) { showSearchNote(result.ok ? "暂时没有新的可用歌曲，已保留当前列表" : result.message, true); return; }
        const currentId = lastQueue?.queue[lastQueue.index]?.id;
        if (currentId && todayRows.some((hit) => hit.id === currentId)) await window.tide.replaceUpcoming(rows);
        todayRows = rows;
        home.setDiscover(rows.length, result.message ?? "", rows[0], rows);
      } catch { showSearchNote("刷新失败，已保留当前列表", true); }
    },
    onLocal: () => { void showLocalLibrary(); },
    onFootprint: () => showFootprint(),
    onPlayTrack: (track) => {
      void playRecentTrack(window.tide, track).catch(() => showSearchNote("播放失败，请重试", true));
    },
  });
  const showFootprint = () => {
    detailFromSearch = false;
    showQueue(false);
    sheet.hidden = true;
    searchPage.hidden = true;
    proofHost.hidden = true;
    footprintPage.hidden = false;
    home.element.hidden = true;
    proof.stop();
    showHome();
    setShellPage("footprint");
    markPage("footprint");
  };
  const navigate = (page: ShellPage) => {
    switch (page) {
      case "home": showHomeCards(); break;
      case "explore": showSheet("explore"); if (apiReady) void refreshToday(false); break;
      case "library": detailFromSearch = false; showSheet("playlists"); void refreshTideLists(); break;
      case "proof":
        sheet.hidden = true;searchPage.hidden = true;footprintPage.hidden = true;home.element.hidden = true;proofHost.hidden = false;
        showHome();setShellPage("proof");markPage("proof");
        proof.show(playlists, (lastQueue?.queue ?? []).map(track => ({ ...track, playable: true })));
        break;
      case "footprint": showFootprint(); break;
    }
  };
  homeButton.addEventListener("click", () => navigate("home"));
  addLocal.addEventListener("click", async () => {
    addLocal.disabled = true;
    try {
      const rows = await window.tide.addLocalTracks();
      if (disposed) return;
      home.setLocal(rows);
      showSheet("local");
      showSearchNote(rows.length === 0 ? "还没有本地曲目，点添加选择音乐文件" : `已载入 ${rows.length} 首本地音乐`, false);
      renderHits(rows);
    } catch {
      showSearchNote("添加失败，请重新选择音乐文件", true);
    } finally { addLocal.disabled = false; }
  });

  root.append(topbar, queuePeek, queueCol, sheet,searchPage, proofHost, footprintPage, loginPeek, settingsPeek, loginPop, settingsPop);
  void searchHeading;
  void panel;

  let pollTimer = 0;
  let apiReady = false;
  let playlists: PlaylistSummary[] = [];
  let tideLists:TidePlaylist[]=[];let currentTideId:string|null=null;let currentSession:SessionSnapshot|null=null;
  const refreshTideLists=async()=>{try{const rows=await window.tide.tidePlaylists();if(Array.isArray(rows))tideLists=rows;if(currentSession)render(currentSession);}catch{}};
  let searchType = 1;
  const tabButtons = [
    [tabSong, 1],
    [tabArtist, 100],
    [tabAlbum, 10],
    [tabLyric, 1006],
  ] as const;

  let opening = false;
  let sawReady = false;
  let disposed = false;

  const stopPoll = () => {
    if (pollTimer !== 0) window.clearTimeout(pollTimer);
    pollTimer = 0;
  };

  const showFailure = (failure: ApiFailure) => {
    note.textContent = failure.message;
    note.classList.add("warn");
  };

  const refreshLiked = () => {
    void window.tide.likedIds().then((result) => {
      if (!result.ok || disposed) return;
      setLikedIds(result.ids, result.known);
    });
  };

  // 网易云 `/personalized` 一天只给一批固定推荐，重复请求拿到的是同一组，
  // 所以一次取满一池（24 张）本地存着，「换一批」在池子里翻页，翻到底再重新拉（跨天会换新）。
  const RECOMMEND_PAGE = 8;
  const RECOMMEND_POOL = 24;
  let recommendedPlaylists: PlaylistSummary[] | null = null;
  let recommendedOffset = 0;
  let recommendedPending = false;
  /** 网易云推荐歌单 sits under the 我的歌单 list, behind a rule. */
  const renderRecommendedLists = () => {
    for (const node of Array.from(list.querySelectorAll('[data-recommended]'))) node.remove();
    const pool = recommendedPlaylists;
    if (!pool || pool.length === 0) return;
    const offset = recommendedOffset % pool.length;
    const visible = pool.slice(offset, offset + RECOMMEND_PAGE);
    const separator = document.createElement("li");
    separator.className = "playlist-separator";
    separator.dataset.recommended = "true";
    separator.setAttribute("role", "presentation");
    const label = document.createElement("span");
    label.className = "playlist-separator-label";
    label.textContent = "更多推荐";
    if (pool.length > RECOMMEND_PAGE) {
      const swap = button("换一批");
      swap.className = "playlist-separator-action";
      swap.title = "在推荐歌单里换一组（同一批推荐内轮换）";
      swap.addEventListener("click", () => {
        swap.disabled = true;
        const next = offset + RECOMMEND_PAGE;
        if (next >= pool.length) {
          // 翻到池子末尾：回到开头，同时重新拉一次池子，跨天时能换上新的推荐。
          recommendedOffset = 0;
          renderRecommendedLists();
          void loadRecommendedLists(true);
        } else {
          recommendedOffset = next;
          renderRecommendedLists();
        }
      });
      separator.append(label, swap);
    } else separator.append(label);
    list.append(separator);
    for (const playlist of visible) {
      const item = document.createElement("li");
      item.dataset.recommended = "true";
      const row = document.createElement("button");
      row.type = "button";
      row.className = "playlist-row playlist-card";
      row.setAttribute("aria-label", `打开推荐歌单 ${playlist.name}`);
      const art = document.createElement("span");
      art.className = "playlist-art";
      paintPlaylistArt(art, playlist.cover);
      const name = document.createElement("span");
      name.textContent = playlist.name;
      const count = document.createElement("span");
      count.className = "count";
      count.textContent = `${playlist.trackCount} 首`;
      row.append(art, name, count);
      row.addEventListener("click", () => { void showPlaylist(playlist.id, playlist.name, playlist.cover); });
      item.append(row);
      list.append(item);
    }
  };
  const loadRecommendedLists = (force = false): Promise<boolean> => {
    if (recommendedPending || !apiReady) return Promise.resolve(false);
    if (!force && recommendedPlaylists) return Promise.resolve(true);
    recommendedPending = true;
    return window.tide.recommendPlaylists(RECOMMEND_POOL).then((result) => {
      recommendedPending = false;
      if (disposed || !result.ok) return false;
      recommendedPlaylists = result.playlists;
      if (force) recommendedOffset = 0;
      renderRecommendedLists();
      return true;
    }).catch(() => { recommendedPending = false; return false; });
  };
  const render = (session: SessionSnapshot) => {
    currentSession=session;refreshLiked();
    loginLabel.textContent = session.user?.nickname
      ?? (session.state === "invalid" ? "需要重新登录" : "登录网易云");
    note.textContent = session.message ?? "";
    note.classList.toggle("warn", session.state === "invalid");
    playlists = [...session.playlists,...tideLists.map(p=>({id:p.id,name:p.name,trackCount:p.songs.length,cover:p.cover}))];
    list.replaceChildren();
    for (const playlist of [{id:"tide-today",name:"今日潮汐",trackCount:20,cover:"./assets/today-tide.png"},{id:"tide-daily",name:"每日推荐",trackCount:30,cover:"./assets/daily-recommend.png"},...playlists]) {
      const item = document.createElement("li");
      const row = document.createElement("button");
      row.type = "button";
      row.className = "playlist-row playlist-card";row.setAttribute("aria-label",`打开歌单 ${playlist.name}`);
      const art=document.createElement("span");art.className="playlist-art";paintPlaylistArt(art,playlist.cover);
      const name = document.createElement("span");
      name.textContent = playlist.name;
      const count = document.createElement("span");
      count.className = "count";
      count.textContent = `${playlist.trackCount} 首`;
      row.append(art,name, count);
      row.addEventListener("click", () => {
        if(playlist.id==="tide-today")void refreshToday(false);else if(playlist.id==="tide-daily")void openHits(()=>window.tide.dailyRecommend(),"每日推荐");else if(playlist.id.startsWith("tide-list-"))showTidePlaylist(playlist.id);else void showPlaylist(playlist.id, playlist.name, playlist.cover);
      });
      item.append(row);
      list.append(item);
    }
    renderRecommendedLists();
    loadRecommendedLists();
    const signedIn = session.state === "logged_in";
    loginButton.dataset.attention = signedIn ? "false" : "true";
    paintAvatar(loginButton, signedIn ? session.user?.avatar : undefined);
    home.setSession(session, playlists);
    recommendHeading.hidden = !signedIn;
    recommend.hidden = !signedIn;
    dailyButton.disabled = !apiReady;
    radarButton.disabled = !apiReady;
    fmButton.disabled = !apiReady;
    form.hidden = signedIn;
    logout.hidden = session.state === "signed_out";
    logout.textContent = session.state === "invalid" ? "清除登录" : "退出登录";
    if (signedIn) {
      stopPoll();
      qr.hidden = true;
      qrNote.hidden = true;
      cookieInput.value = "";
    }
  };

  const refreshSession = async () => {
    if (!apiReady || disposed) return;
    const result = await window.tide.getSession();
    if (disposed) return;
    if (!result.ok) {
      showFailure(result);
      return;
    }
    render(result);
  };

  const checkQr = async (key: string) => {
    const result = await window.tide.checkQr(key);
    if (disposed) return;
    if (!result.ok) {
      showFailure(result);
      return;
    }
    qrNote.hidden = false;
    qrNote.textContent = result.message;
    if (result.session) render(result.session);
    if (result.code === 800 || result.code === 803) return;
    pollTimer = window.setTimeout(() => void checkQr(key), 2000);
  };

  qrButton.addEventListener("click", () => {
    void (async () => {
      stopPoll();
      const ticket = await window.tide.startQr();
      if (!ticket.ok) {
        showFailure(ticket);
        return;
      }
      if (!ticket.qrimg.startsWith("data:image/")) {
        showFailure({ ok: false, error: "qr", message: "二维码图片无效，请重试" });
        return;
      }
      qr.hidden = true;
      qr.onload = () => {
        qr.hidden = false;
      };
      qr.onerror = () => {
        qr.hidden = true;
        showFailure({ ok: false, error: "qr", message: "二维码图片无效，请重试" });
      };
      qr.src = ticket.qrimg;
      qrNote.hidden = false;
      qrNote.textContent = "等待扫码";
      void checkQr(ticket.key);
    })();
  });

  save.addEventListener("click", () => {
    void (async () => {
      const result = await window.tide.saveCookie(cookieInput.value);
      if (!result.ok) {
        showFailure(result);
        return;
      }
      cookieInput.value = "";
      render(result);
    })();
  });

  logout.addEventListener("click", () => {
    void (async () => {
      stopPoll();
      const result = await window.tide.logout();
      if (!result.ok) {
        showFailure(result);
        return;
      }
      qr.hidden = true;
      qr.removeAttribute("src");
      render(result);
    })();
  });

  refresh.addEventListener("click", () => {
    void refreshSession();
  });

  let shownHits: SearchHit[] = [];
  let shownSource: SearchResult["source"];
  // 只有搜索结果按「插到当前曲目后面」播放，其余列表（今日潮汐、每日推荐、本地音乐……）仍然整列替换队列。
  let shownInsertOnly = false;
  const renderHits = (rows: SearchHit[], source?: SearchResult["source"], insertOnly = false) => {
    shownHits = rows; shownSource = source; shownInsertOnly = insertOnly;
    fillTrackList(hits, rows, playlists, showSearchNote, source,currentTideId?async songId=>{const id=currentTideId!;const result=await window.tide.removeTidePlaylistSong(id,songId);if(!result.ok){showSearchNote(result.message,true);return;}await refreshTideLists();showTidePlaylist(id);}:undefined,insertOnly);
  };

  const artistTabs = document.createElement("div");
  artistTabs.className = "artist-tabs";
  artistTabs.setAttribute("role", "tablist");
  artistTabs.setAttribute("aria-label", "歌手内容");
  artistTabs.hidden = true;
  let artistToken = 0;

  const showCatalog = (rows: SearchHit[], label: string, cover?:string) => {
    artistTabs.hidden = true;
    sheet.classList.remove("is-artist");
    hits.dataset.kind = "songs";
    // A blurred copy of the cover lights the page header.
    const ambient = label === "今日潮汐" ? "./assets/today-tide.png" : label === "每日推荐" ? "./assets/daily-recommend.png" : cover ?? playlists.find(p => p.name === label)?.cover;
    sheet.style.setProperty("--hero-art", ambient && /^(https:\/\/|\.\/assets\/)/.test(ambient) ? `url("${ambient.replace(/"/g, "")}")` : "none");
    const fromExplore = shellPage() === "explore";
    showSheet("detail");sheet.scrollTop=0;sheet.dataset.section="playlist";const title=document.createElement("h2");title.textContent=label;const art=document.createElement("span");art.className="playlist-detail-art";paintPlaylistArt(art,label==="今日潮汐"?"./assets/today-tide.png":label==="每日推荐"?"./assets/daily-recommend.png":cover??playlists.find(p=>p.name===label)?.cover);playlistHero.replaceChildren(art,title);
    if (detailFromSearch) { setShellPage("search"); markPage("search"); }
    else if (fromExplore) {
      setShellPage("explore"); markPage("explore");
      recommendHeading.hidden = currentSession?.state !== "logged_in";
      recommend.hidden = currentSession?.state !== "logged_in";
    }
    viewBar.hidden = false;
    viewTitle.textContent = `${label} · 已载 ${rows.length} 首`;
    tideRefresh.hidden = label !== "今日潮汐";
    showSearchNote("", false);
    renderHits(rows);
  };

  const appendMore = (result: SearchResult, name: string) => {
    if (!result.source?.hasMore) return;
    const more = document.createElement("button"); more.type = "button"; more.className = "text-button"; more.textContent = "加载更多歌曲";
    const prior = shownHits;
    more.addEventListener("click", async () => {
      more.disabled = true;
      const next = await window.tide.playlistTracks(result.source!.playlistId, result.source!.offset);
      if (disposed || shownHits !== prior) return;
      if (!next.ok) { more.disabled = false; showSearchNote(next.message, true); return; }
      const seen = new Set(prior.map(h => h.id));
      const additions = next.hits.filter(h => !seen.has(h.id));
      showCatalog([...prior, ...additions], name);
      renderHits(shownHits, next.source);
      if (additions.length) appendMore(next, name);
    });
    const row = document.createElement("li"); row.append(more); hits.append(row);
  };

  const showTidePlaylist=(id:string)=>{const row=tideLists.find(p=>p.id===id);if(!row)return;showCatalog(row.songs,row.name,row.cover);currentTideId=id;renderHits(row.songs);
    const description=document.createElement("p");description.textContent=row.description;description.className="playlist-description";
    const actions=document.createElement("div");actions.className="library-actions";const edit=button("编辑歌单");edit.onclick=()=>editTidePlaylist(row,async()=>{await refreshTideLists();showTidePlaylist(id);});
    const sync=button(row.cloudId?"同步到网易云":"创建网易云副本");sync.onclick=async()=>{sync.disabled=true;const result=await window.tide.syncTidePlaylist(id);sync.disabled=false;showSearchNote(result.message??(result.ok?"已同步":"同步失败"),!result.ok);await refreshTideLists();};
    const remove=button("删除Tide歌单");let confirming=false;remove.onclick=async()=>{if(!confirming){confirming=true;remove.textContent="再次点击确认删除";return;}const result=await window.tide.deleteTidePlaylist(id);if(!result.ok){showSearchNote(result.message??"删除失败",true);return;}await refreshTideLists();showSheet();};actions.append(edit,sync,remove);playlistHero.append(description,actions);
  };

  const showPlaylist = async (id: string, name: string, cover?: string) => {
    detailFromSearch=false;
    if (opening || !apiReady || disposed) return;
    opening = true;
    showSearchNote(`正在读取${name}…`, false);
    const result = await window.tide.playlistTracks(id);
    opening = false;
    if (disposed) return;
    if (!result.ok) {
      hits.replaceChildren();
      showSearchNote(result.message, true);
      return;
    }
    showCatalog(result.hits, name, cover);
    // 歌单详情自带刷新：重新拉这一张歌单，封面与列表一起更新。
    const refresh = button("刷新歌单");
    refresh.addEventListener("click", () => {
      refresh.disabled = true;
      void showPlaylist(id, name, cover);
    });
    playlistHero.append(refresh);
    renderHits(result.hits, result.source);
    appendMore(result, name);
  };

  let localLibraryRequest = 0;
  const showLocalLibrary = async () => {
    const request = ++localLibraryRequest;
    detailFromSearch = false;
    showSheet("local");
    try {
      const rows = await window.tide.localTracks();
      if (disposed || request !== localLibraryRequest || sheet.hidden || sheet.dataset.section !== "local") return;
      home.setLocal(rows);
      showSearchNote(rows.length === 0 ? "还没有本地曲目" : `本地音乐 · ${rows.length} 首`, rows.length === 0);
      renderHits(rows);
    } catch {
      if (disposed || request !== localLibraryRequest || sheet.dataset.section !== "local") return;
      showSearchNote("读取本地音乐失败，请重试", true);
    }
  };

  let homePlaylistRequest = 0;
  const openHomePlaylist = async (playlistId?: string) => {
    const request = ++homePlaylistRequest;
    detailFromSearch = false;
    if (!playlistId) { showSheet("playlists"); await refreshTideLists(); return; }
    if (disposed || request !== homePlaylistRequest) return;
    const tideList = tideLists.find(playlist => playlist.id === playlistId);
    if (tideList) {
      showTidePlaylist(playlistId);
      return;
    }
    const cloudList = playlists.find(playlist => playlist.id === playlistId);
    if (cloudList) await showPlaylist(cloudList.id, cloudList.name, cloudList.cover);
  };

  playlistsTab.addEventListener("click", () => {
    detailFromSearch = false;
    showSheet("playlists");
    void refreshTideLists();
  });
  localLibraryTab.addEventListener("click", () => { void showLocalLibrary(); });

  const showDetail = async (label: string, load: () => Promise<SearchResult | ApiFailure>, cover?:string) => {
    if (opening || disposed) return;
    detailFromSearch=!searchPage.hidden;
    opening = true;
    showSearchNote(`正在读取${label}…`, false);
    const result = await load();
    opening = false;
    if (disposed) return;
    if (!result.ok) {
      showSearchNote(result.message, true);
      return;
    }
    showCatalog(result.hits, label,cover);
  };

  /**
   * Artist page: portrait, name, alias, counts and bio, then 热门 (50), 全部单曲 (100 a page)
   * and 专辑 (a cover grid; each opens the album).
   */
  const showArtist = async (id: string, fallbackName: string, fallbackCover?: string) => {
    if (opening || disposed) return;
    detailFromSearch = !searchPage.hidden;
    opening = true;
    showSearchNote(`正在读取${fallbackName}…`, false);
    const page = await window.tide.artistPage(id);
    opening = false;
    if (disposed) return;
    if (!page.ok) {
      // Older API or a refused profile: the song list alone still works.
      opening = false;
      void showDetail(fallbackName, () => window.tide.artistSongs(id), fallbackCover);
      return;
    }
    const token = ++artistToken;
    const { artist } = page;
    showCatalog(page.hot, artist.name, artist.cover ?? fallbackCover);
    sheet.classList.add("is-artist");
    viewTitle.textContent = `${artist.name} · 歌手`;

    const meta = document.createElement("div");
    meta.className = "artist-meta";
    const kicker = document.createElement("p");
    kicker.className = "artist-kicker";
    kicker.textContent = "ARTIST";
    const name = document.createElement("h2");
    name.textContent = artist.name;
    const alias = document.createElement("p");
    alias.className = "artist-alias";
    alias.textContent = artist.alias.join(" · ");
    alias.hidden = artist.alias.length === 0;
    const stats = document.createElement("p");
    stats.className = "artist-stats";
    for (const [value, unit] of [[artist.songCount, "首单曲"], [artist.albumCount, "张专辑"]] as const) {
      const figure = document.createElement("span");
      const number = document.createElement("b");
      number.textContent = String(value);
      figure.append(number, ` ${unit}`);
      stats.append(figure);
    }
    const bio = document.createElement("p");
    bio.className = "artist-bio";
    bio.textContent = artist.briefDesc;
    bio.hidden = !artist.briefDesc;
    const more = document.createElement("button");
    more.type = "button";
    more.className = "artist-bio-toggle";
    more.textContent = "展开简介";
    more.hidden = artist.briefDesc.length < 90;
    more.addEventListener("click", () => {
      const open = bio.classList.toggle("is-open");
      more.textContent = open ? "收起简介" : "展开简介";
    });
    meta.append(kicker, name, alias, stats, bio, more);
    const art = playlistHero.querySelector(".playlist-detail-art");
    playlistHero.replaceChildren(...(art ? [art] : []), meta);

    const tab = (label: string, show: () => void) => {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "tab");
      button.textContent = label;
      button.addEventListener("click", () => {
        for (const other of Array.from(artistTabs.children)) other.setAttribute("aria-selected", String(other === button));
        show();
      });
      return button;
    };
    let allSongs: SearchHit[] | null = null;
    const loadSongs = async (offset: number) => {
      const result = await window.tide.artistSongs(id, offset);
      if (disposed || token !== artistToken) return;
      if (!result.ok) { showSearchNote(result.message, true); return; }
      const seen = new Set((allSongs ?? []).map((hit) => hit.id));
      allSongs = [...(allSongs ?? []), ...result.hits.filter((hit) => !seen.has(hit.id))];
      renderHits(allSongs);
      viewTitle.textContent = `${artist.name} · 已载 ${allSongs.length} / ${artist.songCount || allSongs.length} 首`;
      if (result.hasMore) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "text-button";
        button.textContent = "加载更多歌曲";
        button.addEventListener("click", () => { button.disabled = true; void loadSongs(allSongs?.length ?? 0); });
        const row = document.createElement("li");
        row.className = "hit-more";
        row.append(button);
        hits.append(row);
      }
    };
    let albums = page.albums, albumsMore = page.albumsMore;
    const renderAlbums = () => {
      hits.replaceChildren();
      const grid = document.createElement("li");
      grid.className = "artist-album-grid";
      for (const album of albums) {
        const card = document.createElement("button");
        card.type = "button";
        card.className = "artist-album";
        card.setAttribute("aria-label", `打开专辑 ${album.name}`);
        const cover = document.createElement("span");
        cover.className = "artist-album-art cover-slot";
        paintPlaylistArt(cover, album.cover);
        const title = document.createElement("span");
        title.className = "artist-album-title";
        title.textContent = album.name;
        const info = document.createElement("span");
        info.className = "artist-album-info";
        const year = album.publishTime ? new Date(album.publishTime).getFullYear() : null;
        info.textContent = [year, album.size ? `${album.size} 首` : ""].filter(Boolean).join(" · ");
        card.append(cover, title, info);
        card.addEventListener("click", () => void showDetail(album.name, () => window.tide.albumTracks(album.id), album.cover));
        grid.append(card);
      }
      hits.append(grid);
      if (!albums.length) { const empty = document.createElement("li"); empty.className = "library-note"; empty.textContent = "还没有专辑"; hits.append(empty); }
      if (albumsMore) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "text-button";
        button.textContent = "更多专辑";
        button.addEventListener("click", async () => {
          button.disabled = true;
          const next = await window.tide.artistAlbums(id, albums.length);
          if (disposed || token !== artistToken) return;
          if (!next.ok) { button.disabled = false; showSearchNote(next.message, true); return; }
          albums = [...albums, ...next.albums];
          albumsMore = next.more && next.albums.length > 0;
          renderAlbums();
        });
        const row = document.createElement("li");
        row.className = "hit-more";
        row.append(button);
        hits.append(row);
      }
      viewTitle.textContent = `${artist.name} · ${albums.length} / ${artist.albumCount || albums.length} 张专辑`;
    };
    artistTabs.replaceChildren(
      tab(`热门 ${page.hot.length}`, () => { renderHits(page.hot); viewTitle.textContent = `${artist.name} · 热门 ${page.hot.length} 首`; }),
      tab(`全部单曲 ${artist.songCount || ""}`.trim(), () => { if (allSongs) renderHits(allSongs); else void loadSongs(0); }),
      tab(`专辑 ${artist.albumCount || ""}`.trim(), renderAlbums),
    );
    artistTabs.firstElementChild?.setAttribute("aria-selected", "true");
    for (const other of Array.from(artistTabs.children).slice(1)) other.setAttribute("aria-selected", "false");
    if (!artistTabs.isConnected) hits.before(artistTabs);
    artistTabs.hidden = false;
    viewTitle.textContent = `${artist.name} · 热门 ${page.hot.length} 首`;
  };

  const openHits = async (load: () => Promise<SearchResult | ApiFailure>, label: string) => {
    if (opening || !apiReady || disposed) return;
    opening = true;
    dailyButton.disabled = true;
    radarButton.disabled = true;
    fmButton.disabled = true;
    showSearchNote(`正在读取${label}…`, false);
    const result = await load();
    opening = false;
    if (disposed) return;
    dailyButton.disabled = !apiReady;
    radarButton.disabled = !apiReady;
    fmButton.disabled = !apiReady;
    if (!result.ok) {
      hits.replaceChildren();
      showSearchNote(result.message, true);
      return;
    }
    showCatalog(result.hits,label,label==="每日推荐"?"./assets/daily-recommend.png":undefined);
    const index = result.hits.findIndex((hit) => hit.playable);
    if (index < 0) showSearchNote(result.hits.length === 0 ? `${label}是空的` : `${label}里没有可播放的曲目`, true);
  };

  dailyButton.addEventListener("click", () => {
    void openHits(() => window.tide.dailyRecommend(), "每日推荐");
  });
  radarButton.addEventListener("click", () => {
    void openHits(() => window.tide.radar(), "私人雷达");
  });
  fmButton.addEventListener("click", () => {
    void openHits(() => window.tide.personalFm(), "私人 FM");
  });

  let dragging = -1;
  let lastQueue: PlaybackSnapshot | null = null;
  let historyStorage: Storage | undefined;
  try { if (document.documentElement.dataset.mobile !== "true") historyStorage = window.localStorage; } catch { /* Disabled storage is non-fatal. */ }
  const sessionHistory = new SessionHistory(100, historyStorage);
  let sessionHistoryDirty = false;
  const renderSessionHistory = (rows: SessionHistoryEntry[] = sessionHistory.items()) => {
    home.setHistory(rows);
    footprintList.replaceChildren();
    footprintEmpty.hidden = rows.length > 0;
    for (const row of rows) {
      const item = document.createElement("li");
      item.className = "session-history-item";
      const play = document.createElement("button");
      play.type = "button";
      play.className = "session-history-play";
      play.setAttribute("aria-label", `播放 ${row.title} · ${row.artist}`);
      const art = document.createElement("span");
      art.className = "session-history-art cover-slot";
      paintCover(art, row.cover, { lazy: true });
      const meta = document.createElement("span");
      meta.className = "session-history-meta";
      const title = document.createElement("span");
      title.className = "session-history-title";
      title.textContent = row.title;
      const artist = document.createElement("span");
      artist.className = "session-history-artist";
      artist.textContent = row.artist;
      meta.append(title, artist);
      const time = document.createElement("time");
      time.className = "session-history-time";
      time.dateTime = new Date(row.playedAt).toISOString();
      time.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(row.playedAt);
      play.append(art, meta, time);
      play.addEventListener("click", () => void window.tide.playHits([{ ...row, playable: true }], 0));
      item.append(play);
      footprintList.append(item);
    }
  };
  renderSessionHistory();
  let queueSignature = "";
  const renderQueue = (snapshot: PlaybackSnapshot) => {
    lastQueue = snapshot;
    const current = snapshot.queue[snapshot.index];
    const time = (ms: number) => { const seconds = Math.floor(Math.max(0, ms) / 1000); return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`; };
    const position = current ? `${snapshot.index + 1} / ${snapshot.queue.length} · ${time(snapshot.positionMs)} / ${time(current.durationMs)}` : "";
    if (queuePosition.textContent !== position) queuePosition.textContent = position;
    queuePosition.hidden = !current;
    const signature = JSON.stringify([snapshot.index, snapshot.queue]);
    if (signature === queueSignature) return;
    queueSignature = signature;
    queueLabel.textContent = snapshot.queue.length === 0 ? "播放队列" : `播放队列 · ${snapshot.queue.length}`;
    queueList.replaceChildren();
    snapshot.queue.forEach((track, index) => {
      const item = document.createElement("li");
      item.className = index === snapshot.index ? "queue-row current" : "queue-row";
      item.draggable = true;
      item.addEventListener("dragstart", () => {
        dragging = index;
      });
      item.addEventListener("dragover", (event) => {
        event.preventDefault();
      });
      item.addEventListener("drop", () => {
        const from = dragging;
        dragging = -1;
        if (from < 0 || from === index) return;
        void window.tide.queueMove(from, index);
      });
      const liked = isLiked(track.id);
      const like = iconButton(liked ? "取消喜欢" : "喜欢", "Heart", Heart, ICON_SIZE.row);
      like.classList.add("queue-like");
      like.classList.toggle("on", liked);
      if (liked) setIcon(like, "Heart", Heart, ICON_SIZE.row, true);
      like.addEventListener("click", () => {
        const wanted = !isLiked(track.id);
        void window.tide.likeSong(track.id, wanted).then((result) => {
          if (!result.ok) {
            showSearchNote(result.message, true);
            return;
          }
          applyLike(track.id, result.liked);
          showSearchNote(result.message, false);
        });
      });
      const name = document.createElement("button");
      name.type = "button";
      name.className = "queue-title";
      name.textContent = `${track.title} · ${track.artist}`;
      name.addEventListener("click", () => {
        void window.tide.changeTrack(index);
      });
      const up = iconButton("上移", "ChevronUp", ChevronUp, ICON_SIZE.row);
      up.disabled = index === 0;
      up.addEventListener("click", () => {
        void window.tide.queueMove(index, index - 1);
      });
      const down = iconButton("下移", "ChevronDown", ChevronDown, ICON_SIZE.row);
      down.disabled = index === snapshot.queue.length - 1;
      down.addEventListener("click", () => {
        void window.tide.queueMove(index, index + 1);
      });
      const remove = iconButton("移除", "X", X, ICON_SIZE.row);
      remove.addEventListener("click", () => {
        void window.tide.queueRemove(index);
      });
      item.append(like, name, up, down, remove);
      queueList.append(item);
    });
  };
  clearQueue.addEventListener("click", () => {
    void window.tide.queueClear();
  });
  dislike.addEventListener("click", () => {
    void (async () => {
      const snap = await window.tide.getPlayback();
      const track = snap.index >= 0 ? snap.queue[snap.index] : undefined;
      if (!track) {
        showSearchNote("没有正在播放的曲目", true);
        return;
      }
      const result = await window.tide.fmTrash(track.id);
      if (!result.ok) {
        showSearchNote(result.message, true);
        return;
      }
      showSearchNote(result.message, false);
      const next = await window.tide.queueRemove(snap.index);
      if (next.queue.length > 0) return;
      const more = await window.tide.personalFm();
      if (!more.ok) {
        showSearchNote(more.message, true);
        return;
      }
      const index = more.hits.findIndex((hit) => hit.playable);
      if (index >= 0) void window.tide.playHits(more.hits, index);
    })();
  });
  quality.addEventListener("change", () => {
    void window.tide.setQuality(quality.value as AudioLevel);
  });
  captureBox.addEventListener("change", () => {
    const wanted = captureBox.checked;
    void window.tide.setCaptureMediaKeys(wanted).then((result) => {
      captureBox.checked = result.captureMediaKeys;
    });
  });
  keySave.addEventListener("click", () => {
    const shortcuts: MediaShortcutMap = {
      toggle: keyInputs.toggle.value,
      next: keyInputs.next.value,
      previous: keyInputs.previous.value,
      stop: keyInputs.stop.value,
    };
    void window.tide.setMediaShortcuts(shortcuts).then((result) => {
      showKeyResult(result.shortcuts, result.messages);
      if (result.messages.length === 0) {
        keyNote.hidden = false;
        keyNote.textContent = "已保存。输入框里是当前绑定的组合。";
        keyNote.classList.remove("warn");
      }
    });
  });
  void window.tide.getMediaShortcuts().then((result) => {
    showKeyResult(result.shortcuts, result.messages);
    captureBox.checked = result.captureMediaKeys;
  });
  void window.tide.getQuality().then((level) => {
    if ((AUDIO_LEVELS as readonly string[]).includes(level)) quality.value = level;
  });

  const refreshToday = async (refresh: boolean) => {
    if (opening || disposed) return;
    opening = true; tideButton.disabled = true; tideRefresh.disabled = true;
    showSearchNote("正在整理今日潮汐…", false);
    try {
      const result = await window.tide.tideToday(refresh);
      if (disposed) return;
      if (!result.ok) { showSearchNote(result.message, true); return; }
      const rows = result.hits.slice(0, 20);
      if (refresh && !rows.length) { showSearchNote("暂时没有新的可用歌曲，已保留当前列表", true); return; }
      const currentId = lastQueue?.queue[lastQueue.index]?.id;
      if (refresh && rows.length && currentId && todayRows.some(hit => hit.id === currentId)) await window.tide.replaceUpcoming(rows);
      todayRows = rows;
      showCatalog(rows, "今日潮汐");
      showSearchNote(result.message ?? "今日潮汐 · 探索", false);
      home.setDiscover(rows.length, rows[0] ? `${rows[0].title} · ${rows[0].artist}` : "暂时没有可用歌曲", rows[0], rows);
    } catch { showSearchNote("刷新失败，已保留当前列表", true); }
    finally { opening = false; tideButton.disabled = false; tideRefresh.disabled = false; }
  };
  tideButton.addEventListener("click", () => void refreshToday(false));
  tideRefresh.addEventListener("click", () => void refreshToday(true));
  // The main process rebuilds the list at 06:00 local time while the app is open.
  const offTideToday = window.tide.onTideToday((list) => {
    if (disposed) return;
    todayRows = list.hits.slice(0, 20);
    const first = todayRows[0];
    home.setDiscover(todayRows.length, first ? `${first.title} · ${first.artist}` : (list.message ?? ""), first, todayRows);
    if (!tideRefresh.hidden) showCatalog(todayRows, "今日潮汐");
  });

  const showSearchNote = (message: string, warn: boolean) => {
    searchNote.textContent = message;
    searchNote.classList.toggle("warn", warn);
    searchNote.hidden = message.length === 0;
  };

  const markTab = () => {
    for (const [element, type] of tabButtons) {
      const on = type === searchType;
      element.classList.toggle("on", on);
      element.setAttribute("aria-pressed", on ? "true" : "false");
    }
  };
  markTab();
  const syncSourceTabs = () => {
    const songsOnly = sourceSelect.value !== "netease";
    for (const [element, type] of tabButtons) {
      const off = songsOnly && type !== 1;
      element.disabled = off;
      if (off) element.setAttribute("aria-disabled", "true"); else element.removeAttribute("aria-disabled");
    }
    if (songsOnly && searchType !== 1) { searchType = 1; markTab(); }
  };
  syncSourceTabs();
  const artistSearch=(event:Event)=>{const name=(event as CustomEvent<string>).detail;if(typeof name!=="string"||!name.trim())return;searchInput.value=name.trim();searchType=100;markTab();showHome();searchForm.requestSubmit();};window.addEventListener("tide:artist-search",artistSearch);
  for (const [element, type] of tabButtons) {
    element.addEventListener("click", () => {
      searchType = type;
      markTab();
      if(!searchPage.hidden&&searchInput.value.trim())searchForm.requestSubmit();
    });
  }

  back.addEventListener("click", () => {
    if(detailFromSearch){detailFromSearch=false;showSearchPage();paintSearch();}else{showSheet();viewBar.hidden=true;hits.replaceChildren();showSearchNote("",false);}
  });

  busPlay.addEventListener("click", () => {
    void window.tide.play();
  });
  busPause.addEventListener("click", () => {
    void window.tide.pause();
  });

  let searchSession:{keywords:string;type:number;source:string;offset:number;rows:SearchResult;more:boolean;busy:boolean;error:string}|null=null;
  const showSearchPage=()=>{currentTideId=null;sheet.hidden=true;home.element.hidden=true;proofHost.hidden=true;footprintPage.hidden=true;proof.stop();searchPage.hidden=false;searchPage.insertBefore(searchNote,searchMore);searchPage.insertBefore(hits,searchMore);showHome();setShellPage("search");markPage("search");};
  const paintSearch=()=>{const state=searchSession;if(!state)return;const rows=state.rows;
    searchTitle.textContent=`“${state.keywords}”的搜索结果${state.source==="netease"?"":" · "+sourceName(state.source)}`;
    hits.dataset.kind=rows.kind;
    if(rows.kind==="artists")renderNamed(rows.artists,"没有找到歌手",row=>void showArtist(row.id,row.name,row.cover));
    else if(rows.kind==="albums")renderNamed(rows.albums.map(row=>({...row,name:`${row.name} · ${row.artist}`})),"没有找到专辑",row=>void showDetail(row.name,()=>window.tide.albumTracks(row.id),row.cover));
    else {renderHits(rows.hits, undefined, true);showSearchNote(rows.hits.length?"":"没有找到歌曲",false);}
    const count=rows.kind==="artists"?rows.artists.length:rows.kind==="albums"?rows.albums.length:rows.hits.length;
    searchMore.hidden=!state.more;searchMore.disabled=state.busy;searchMore.textContent=state.busy?"正在加载…":state.error?"重试加载更多":"加载更多";
    searchEnd.textContent=state.error||`${count} 条已加载${!state.more&&count?" · 已显示全部可用结果":""}`;
  };
  const loadSearch=async(state:NonNullable<typeof searchSession>,append:boolean)=>{
    if(state.busy)return;state.busy=true;state.error="";searchMore.disabled=true;searchMore.textContent="正在加载…";
    try{const result=await window.tide.search(state.keywords,state.type,append?state.offset:0,state.source);if(disposed||searchSession!==state)return;
      if(!result.ok){state.error=result.message;return;}
      const kind=result.kind,received=kind==="artists"?result.artists??[]:kind==="albums"?result.albums??[]:result.hits??[];
      const prior=append?(kind==="artists"?state.rows.artists:kind==="albums"?state.rows.albums:state.rows.hits):[];
      const known=new Set(prior.map(row=>row.id));const fresh=received.filter(row=>!known.has(row.id));
      state.rows={ok:true,kind,hits:kind==="songs"?[...prior,...fresh] as SearchHit[]:[],artists:kind==="artists"?[...prior,...fresh] as SearchResult["artists"]:[],albums:kind==="albums"?[...prior,...fresh] as SearchResult["albums"]:[]};
      const offset=result.nextOffset??state.offset+20;state.more=(result.hasMore??received.length===20)&&(!append||fresh.length>0)&&offset>state.offset;state.offset=offset;
    }catch{if(searchSession===state)state.error="搜索暂时失败，请重试";}
    finally{state.busy=false;if(searchSession===state&&!searchPage.hidden)paintSearch();}
  };
  searchMore.addEventListener("click",()=>{if(searchSession)void loadSearch(searchSession,true);});
  searchForm.addEventListener("submit",event=>{event.preventDefault();if(!apiReady)return;const keywords=searchInput.value.trim();if(!keywords)return;
    searchSession={keywords,type:searchType,source:sourceSelect.value,offset:0,more:true,busy:false,error:"",rows:{ok:true,kind:"songs",hits:[],artists:[],albums:[]}};
    showSearchPage();hits.replaceChildren();searchTitle.textContent=`“${keywords}”的搜索结果`;searchEnd.textContent="";showSearchNote("正在搜索…",false);void loadSearch(searchSession,false);
  });

  const renderNamed = (
    rows: { id: string; name: string; cover?: string }[],
    empty: string,
    open: (row: { id: string; name: string;cover?:string }) => void,
  ) => {
    hits.replaceChildren();
    showSearchNote(rows.length === 0 ? empty : "", rows.length === 0);
    for (const row of rows) {
      const item = document.createElement("li");
      item.className = "catalog-row";
      const art = document.createElement("span");
      art.className = "catalog-cover";
      paintCover(art, row.cover, { lazy: true });
      const buttonRow = button(row.name);
      buttonRow.className = "catalog-entry";
      buttonRow.addEventListener("click", () => open(row));
      item.append(art, buttonRow);
      hits.append(item);
    }
  };

  const stopLiked = onLiked(() => {
    if(!searchPage.hidden&&searchSession){paintSearch();}else if(!sheet.hidden&&sheet.dataset.section!=="playlists")fillTrackList(hits, shownHits, playlists, showSearchNote, shownSource, undefined, shownInsertOnly);
    queueSignature = "";
    if (lastQueue) renderQueue(lastQueue);
  });
  return {
    setBusPort(port) {
      if (typeof port !== "number" || !Number.isInteger(port)) return;
      busBody.textContent = `本机 127.0.0.1:${port} 。令牌在 userData/bus-token 。示例：POST /command {"command":"playback.pause"}`;
    },
    setPlayback(status) {
      busStatus.textContent = `状态：${status}`;
    },
    setQueue(snapshot) {
      if (sessionHistory.observe(snapshot)) sessionHistoryDirty = true;
      if (sessionHistoryDirty) { renderSessionHistory(); sessionHistoryDirty = false; }
      renderQueue(snapshot);
      home.setQueue(snapshot);
    },
    observePlayback(snapshot) {
      if (sessionHistory.observe(snapshot)) sessionHistoryDirty = true;
    },
    setAppearance(appearance) {
      latticeBox.checked = appearance.shell === "lattice" && appearance.lattice;
      latticeBox.disabled = appearance.shell === "lens";
      presets.sync(appearance);
      paletteMenu.sync(appearance);
    },
    showHome() {
      showHomeCards();
    },
    notify(message) {
      showSearchNote(message, true);
    },
    setLattice(on) {
      latticeBox.checked = on;
    },
    setApiReady(ready) {
      apiReady = ready;
      refresh.disabled = !ready;
      qrButton.disabled = !ready;
      save.disabled = !ready;
      searchButton.disabled = !ready;
      searchInput.disabled = !ready;
      dailyButton.disabled = !ready;
      radarButton.disabled = !ready;
      fmButton.disabled = !ready;
      if (!ready) {
        sawReady = false;
        stopPoll();
        note.textContent = "本地 API 未就绪，登录暂不可用";
        note.classList.add("warn");
        return;
      }
      refreshSources();
      if (!sawReady) {
        sawReady = true;
        void refreshSession();void refreshTideLists();
        void window.tide.tideToday().then((result) => {
          if (!result.ok || disposed) return;
          const first = result.hits[0];
          todayRows = result.hits.slice(0, 20);
          home.setDiscover(result.hits.length, first ? `${first.title} · ${first.artist}` : (result.message ?? ""), first, todayRows);
        });
        void window.tide.localTracks().then((hits) => {
          if (!disposed) home.setLocal(hits);
        });
      }
    },
    destroy() {
      offTideToday();
      paletteMenu.destroy();
      window.removeEventListener("tide:artist-search",artistSearch);window.removeEventListener("tide:sources-changed",sourcesChanged);sourcesForm.destroy();about.destroy();disposed = true;
      clearTimeout(queueTimer);
      stopPoll();
      stopLiked();
      deskForm.destroy();
      searchControl.destroy();
      proof.stop();
      panel.remove();
    },
  };
}

function riskNotice(): HTMLElement {
  const section = document.createElement("section");
  section.className = "disclaimer";
  let acked = false;
  try {
    acked = localStorage.getItem(RISK_ACK) === "1";
  } catch {
    acked = false;
  }
  section.hidden = acked;
  const title = document.createElement("h2");
  title.textContent = "使用前请阅读";
  const body = document.createElement("p");
  body.textContent =
    "潮汐是非官方客户端，仅供个人自用。使用非官方接口和 Cookie（含 MUSIC_U）可能违反网易云服务条款，并可能导致接口失效或账号受限。继续使用即表示这些后果由你自行承担。";
  const ack = document.createElement("button");
  ack.type = "button";
  ack.className = "text-button";
  ack.textContent = "知道了";
  ack.addEventListener("click", () => {
    try {
      localStorage.setItem(RISK_ACK, "1");
    } catch {
      // The note still closes for this session when storage is unavailable.
    }
    section.hidden = true;
  });
  section.append(title, body, ack);
  return section;
}

function heading(text: string, name: string, node: IconNode): HTMLHeadingElement {
  const element = document.createElement("h2");
  element.className = "with-icon";
  prependIcon(element, name, node, ICON_SIZE.row);
  element.append(text);
  return element;
}

function button(label: string): HTMLButtonElement {
  const element = document.createElement("button");
  element.type = "button";
  element.className = "text-button";
  element.textContent = label;
  return element;
}

function paintAvatar(button: HTMLButtonElement, avatar: string | undefined): void {
  const existing = button.querySelector("img");
  if (!avatar || !/^https?:\/\//.test(avatar)) {
    existing?.remove();
    button.classList.remove("has-avatar");
    return;
  }
  button.classList.add("has-avatar");
  const image = existing instanceof HTMLImageElement ? existing : document.createElement("img");
  image.alt = "";
  image.src = avatar;
  if (!existing) button.replaceChildren(image);
}

function paintPlaylistArt(host:HTMLElement,url?:string){
 // 本地占位图（今日潮汐/每日推荐）直接显示；网络封面交给 paintCover，加载失败时退回潮汐波纹标记，
 // 不能再统一退回 today-tide.png，否则任何缺封面的歌单都会显示成今日潮汐。
 if(url?.startsWith("./assets/")||url?.startsWith("data:image/")){
   const image=document.createElement("img");image.src=url;image.alt="";image.decoding="async";
   image.addEventListener("error",()=>{if(host.contains(image))paintCover(host,undefined,{lazy:true});},{once:true});
   host.replaceChildren(image);
 }else paintCover(host,url,{lazy:true});
}

/** The Tide mark: a wave drawn in dots. The crest takes the accent colour. */
function tideMark(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("class", "tide-mark");
  svg.setAttribute("aria-hidden", "true");
  const rows: [number, number, number, string][] = [
    [5, 22, 1.5, "crest"], [10, 18.5, 1.9, "crest"], [15.5, 14.5, 2.3, "crest"], [21.5, 11.5, 2.7, "crest"], [27, 12.5, 2.2, "crest"], [28.5, 5.5, 1.3, "crest"],
    [5, 28, 1.5, "body"], [10, 25, 1.7, "body"], [15.5, 21.5, 1.9, "body"], [21.5, 18.5, 2.1, "body"], [27, 19, 1.9, "body"],
    [15.5, 28, 1.5, "foam"], [21.5, 25.5, 1.6, "foam"], [27, 26, 1.6, "foam"],
  ];
  for (const [cx, cy, r, kind] of rows) {
    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", String(cx)); dot.setAttribute("cy", String(cy)); dot.setAttribute("r", String(r));
    dot.setAttribute("class", `tide-mark-${kind}`);
    svg.append(dot);
  }
  return svg;
}
