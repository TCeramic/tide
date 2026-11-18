import { attachUpdates } from "./update-host";
import { attachMiniPlayer } from "./mini-host";
import { TidePlaylistStore } from "./tide-playlists";
import { attachTidePlaylists } from "./tide-playlist-host";
import { app, BrowserWindow, dialog, Menu, Tray, globalShortcut, ipcMain, nativeImage } from "electron";
import { TodayStore } from "./today-store";
import { QueueStore } from "./queue-store";
import { titleBarChrome, windowBackground } from "../core/titlebar";
import fs from "node:fs";
import path from "node:path";
import { LocalLibrary } from "../api/local-library";
import { isAudioLevel } from "../core/audio-level";
import {
  applyShortcutPlan,
  appCommandName,
  createMediaDeduper,
  isMediaAction,
  mediaShortcutsFromUnknown,
  planCustomShortcuts,
  shortcutAction,
  syncSystemMediaKeys,
  type MediaAction,
  type MediaSource,
} from "../core/media-keys";
import { appearancePatchFromArgs } from "../core/command-bus";
import { PlaybackMachine } from "../core/playback/machine";
import { DEFAULT_API_PORT, DEFAULT_BUS_PORT, Ipc, type Appearance, type HealthStatus } from "../shared/contract";
import { checkHealth, serverBundlePath, startApiProcess, type ApiProcess } from "./api-host";
import { BusAllowStore, BusTokenStore } from "./bus-files";
import { startCommandServer, type RunningCommandServer } from "./command-server";
import { ListenLog } from "./listen-log";
import { attachPlayback } from "./playback-host";
import { attachSession, loopbackJson } from "./session-host";
import { attachDeskLyrics } from "./desk-host";
import { SettingsStore } from "./settings";
import { loadTideToday } from "./tide-today";
import { createAiAssistant } from "./ai-assist";

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
if (process.env.TIDE_SOFTWARE_GL === "1") {
  app.commandLine.appendSwitch("ignore-gpu-blocklist");
  app.commandLine.appendSwitch("enable-unsafe-swiftshader");
  app.commandLine.appendSwitch("use-gl", "angle");
  app.commandLine.appendSwitch("use-angle", "swiftshader");
}
if (process.env.TIDE_USER_DATA) app.setPath("userData", process.env.TIDE_USER_DATA);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let activeBusPort = DEFAULT_BUS_PORT;
let apiProcess: ApiProcess | null = null;
let apiPort: number | null = null;
let detachPlayback: (() => void) | null = null;
let detachSession: (() => void) | null = null;
let commandServer: RunningCommandServer | null = null;
let settingsStore: SettingsStore | null = null;
let healthTimer: ReturnType<typeof setInterval> | null = null;
let queueStore: QueueStore | null = null;
let queueCheckpoint: ReturnType<typeof setInterval> | null = null;
let quitting = false;
let runHardware: (source: MediaSource, action: unknown) => void = () => undefined;
let mediaNotice: string | null = null;
let closeDesk: () => void = () => undefined;
let closeMini=()=>{};let restoreMain=()=>{};

function windowIcon(): string {
  return path.join(__dirname, process.platform === "win32" ? "icon.ico" : "icon.png");
}

const machine = new PlaybackMachine();
const aiAssistant = createAiAssistant();
ipcMain.handle("tide:ai-status", () => aiAssistant.status());
ipcMain.handle("tide:ai-generate", (_event, input: unknown) => aiAssistant.generate(input));

function bindHardwareWindow(win: BrowserWindow): void {
  win.on("app-command", (event, command) => {
    const action = appCommandName(command);
    if (!action) return;
    event.preventDefault();
    runHardware("app-command", action);
  });
}

function applyTitleBar(win: BrowserWindow, shell: "lens" | "lattice", theme = "tide"): void {
  const chrome = titleBarChrome(shell, theme);
  try {
    win.setTitleBarOverlay({ color: chrome.color, symbolColor: chrome.symbolColor, height: chrome.height });
  } catch {
    // Overlay is a Windows/Linux caption. Other hosts keep the native frame.
  }
}

function createWindow(): BrowserWindow {
  const shell = settingsStore?.read().shell ?? "lens";
  const savedAppearance = settingsStore?.read();
  const mode = shell === "lens" ? savedAppearance?.lensMode : savedAppearance?.latticeMode;
  const theme = mode === "dark" ? "dusk" : "tide";
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 800,
    minHeight: 560,
    show: false,
    backgroundColor: shell === "lattice" && mode === "light" ? "#eff0ec" : windowBackground(shell, theme),
    title: "潮汐 Tide",
    icon: windowIcon(),
    autoHideMenuBar: true,
    titleBarStyle: "hidden",
    titleBarOverlay: titleBarChrome(shell, theme),
    fullscreenable: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
    },
  });

  applyTitleBar(win, shell, theme);
  ipcMain.removeHandler("tide:fullscreen");
  ipcMain.removeHandler('tide:theme-frame');
  ipcMain.handle('tide:theme-frame',async(event)=>{if(event.sender!==win.webContents||win.isDestroyed())return null;const frame=await win.webContents.capturePage();return frame.isEmpty()?null:frame.toDataURL();});
  ipcMain.handle("tide:fullscreen",(event,value:unknown)=>{if(event.sender!==win.webContents)return false;win.setFullScreen(typeof value==="boolean"?value:!win.isFullScreen());fullscreenState();return win.isFullScreen();});
  const fullscreenState=()=>win.webContents.send("tide:fullscreen-state",win.isFullScreen());
  win.on("enter-full-screen",fullscreenState);win.on("leave-full-screen",fullscreenState);
  win.webContents.on("before-input-event",(event,input)=>{if(input.type!=="keyDown")return;if(input.key==="F11"){event.preventDefault();win.setFullScreen(!win.isFullScreen());fullscreenState();}else if(input.key==="Escape"&&win.isFullScreen()){event.preventDefault();win.setFullScreen(false);fullscreenState();}});
  win.once("ready-to-show", () => win.show());
  let closePrompt = false;
  win.on("close", event => {
    if (quitting) return;
    event.preventDefault();
    if (closePrompt) return;
    closePrompt = true;
    win.webContents.send(Ipc.closeRequest);

  });
  const restoreFromTray = () => {
    if (win.isDestroyed()) return;
    win.setSkipTaskbar(false); win.show(); win.restore(); win.focus();
    tray?.destroy(); tray = null;
  };
  restoreMain=restoreFromTray;
  ipcMain.removeHandler(Ipc.windowAction);
  ipcMain.handle(Ipc.windowAction, (event, action: unknown) => {
    if (event.sender !== win.webContents) return;
    closePrompt = false;
    if (action === "quit") { shutdown(); return; }
    if (action !== "tray") return;
    if (!tray) {
      tray = new Tray(windowIcon()); tray.setToolTip("潮汐 Tide");
      tray.on("click", restoreFromTray); tray.on("double-click", restoreFromTray);
      tray.setContextMenu(Menu.buildFromTemplate([{ label: "打开 Tide", click: restoreFromTray }, { type: "separator" }, { label: "退出 Tide", click: shutdown }]));
    }
    win.setSkipTaskbar(true); win.hide();
  });
  const sendActivity = () => { if (!win.isDestroyed()) win.webContents.send(Ipc.renderActive, win.isVisible() && !win.isMinimized()); };
  win.on("show", () => { if (tray) { win.setSkipTaskbar(false); tray.destroy(); tray = null; } });
  win.on("minimize", sendActivity); win.on("restore", sendActivity); win.on("show", sendActivity); win.on("hide", sendActivity);
  win.on("closed", () => {
    if (mainWindow === win) mainWindow = null;
  });
  win.webContents.on("did-finish-load", () => {
    sendActivity();
    if (closePrompt) win.webContents.send(Ipc.closeRequest);
    win.webContents.send(Ipc.playback, machine.getState());
    const current = settingsStore?.read();
    if (current) win.webContents.send(Ipc.appearance, appearanceOf(current));
    if (mediaNotice) win.webContents.send(Ipc.notice, mediaNotice);
    void publishHealth();
  });
  bindHardwareWindow(win);
  attachUpdates(win);

  void win.loadFile(path.join(__dirname, "index.html"));
  return win;
}

async function publishHealth(): Promise<void> {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  const status: HealthStatus = apiPort == null
    ? { ok: false, error: "stopped", busPort: activeBusPort }
    : { ...(await checkHealth(apiPort)), busPort: activeBusPort };
  if (win.isDestroyed()) return;
  win.webContents.send(Ipc.health, status);
}

/** Restarts after a crash: quick at first, backing off when the child keeps dying. */
const API_RESTART_DELAYS_MS = [300, 1000, 3000, 8000, 15000];
let apiRestarts = 0;
let apiRestartTimer: ReturnType<typeof setTimeout> | null = null;

async function launchApi(): Promise<void> {
  const requestedPort = Number(process.env.TIDE_API_PORT ?? DEFAULT_API_PORT);
  const port = apiPort ?? (Number.isInteger(requestedPort) ? requestedPort : DEFAULT_API_PORT);
  const child = startApiProcess(
    serverBundlePath(),
    port,
    {
      TIDE_COOKIE_FILE: path.join(app.getPath("userData"), "netease.cookie"),
      TIDE_LIBRARY_FILE: path.join(app.getPath("userData"), "local-library.json"),
    },
    (code) => {
      if (quitting || apiProcess !== child) return;
      console.error(`[tide] API exited (${code ?? "null"}), restarting`);
      apiProcess = null;
      scheduleApiRestart();
    },
  );
  apiProcess = child;
  try {
    const bound = await child.ready;
    if (quitting || apiProcess !== child) return;
    apiPort = bound;
    console.log(`[tide] API ready on 127.0.0.1:${bound}`);
    // A child that stays up for a minute has recovered; later crashes start the backoff over.
    setTimeout(() => {
      if (apiProcess === child) apiRestarts = 0;
    }, 60_000).unref();
  } catch (error) {
    if (quitting || apiProcess !== child) return;
    console.error("[tide] API failed to start", error);
    apiProcess = null;
    scheduleApiRestart();
  }
}

function scheduleApiRestart(): void {
  if (quitting || apiRestartTimer) return;
  const delay = API_RESTART_DELAYS_MS[Math.min(apiRestarts, API_RESTART_DELAYS_MS.length - 1)];
  apiRestarts += 1;
  apiRestartTimer = setTimeout(() => {
    apiRestartTimer = null;
    if (!quitting && !apiProcess) void launchApi();
  }, delay);
}

function stopApi(): void {
  if (healthTimer) {
    clearInterval(healthTimer);
    healthTimer = null;
  }
  if (apiRestartTimer) {
    clearTimeout(apiRestartTimer);
    apiRestartTimer = null;
  }
  const running = apiProcess;
  apiProcess = null;
  apiPort = null;
  running?.stop();
}

function appearanceOf(value: Appearance): Appearance {
  return {
    ...(value.customPalette ? {customPalette: value.customPalette} : {}),
    ...(value.emblem ? {emblem:value.emblem} : {}),
    lensMode: value.lensMode, latticeMode: value.latticeMode,
    chromeVisible: value.chromeVisible,
    stageLevel: value.stageLevel,
    theme: value.theme,
    motion: value.motion,
    lattice: value.lattice,
    shell: value.shell,
    preset: value.preset,
    performance: value.performance,
    background: value.background,
    fontPreset: value.fontPreset,
    fontFamily: value.fontFamily,
  };
}

function pushAppearance(): void {
  if (!settingsStore) return;
  const appearance = appearanceOf(settingsStore.read());
  const win = mainWindow;
  if (win && !win.isDestroyed()) {
    win.webContents.send(Ipc.appearance, appearance);
    applyTitleBar(win, appearance.shell, (appearance.shell === "lens" ? appearance.lensMode : appearance.latticeMode) === "light" ? "tide" : "dusk");
    win.setBackgroundColor(appearance.shell === "lattice" ? appearance.latticeMode === "light" ? "#eff0ec" : "#07080b" : windowBackground("lens", appearance.lensMode === "dark" ? "dusk" : "tide"));
  }
  commandServer?.publish({ type: "appearance", appearance });
}

function shutdown(): void {
  if (quitting) return;
  quitting = true;
  // Save the exact queue and position before anything is torn down.
  if (queueCheckpoint) { clearInterval(queueCheckpoint); queueCheckpoint = null; }
  queueStore?.flush(machine.getState());
  stopApi();
  const bus = commandServer;
  commandServer = null;
  void bus?.close();
  detachPlayback?.();
  detachPlayback = null;
  detachSession?.();
  detachSession = null;
  app.quit();
}

app.whenReady().then(async () => {
  ipcMain.handle(Ipc.healthGet, () =>
    apiPort == null
      ? Promise.resolve({ ok: false, error: "stopped", busPort: activeBusPort } satisfies HealthStatus)
      : checkHealth(apiPort).then((status) => ({ ...status, busPort: activeBusPort })),
  );

  const settings = new SettingsStore(path.join(app.getPath("userData"), "settings.json"));
  settingsStore = settings;
  attachTidePlaylists(new TidePlaylistStore(path.join(app.getPath("userData"),"tide-playlists.json")),()=>apiPort);
  const desk = attachDeskLyrics({
    settings,
    machine,
    getMainWindow: () => mainWindow,
    notify: (message) => {
      const win = mainWindow;
      if (win && !win.isDestroyed()) win.webContents.send(Ipc.notice, message);
    },
  });
  closeDesk = desk.close;
  const mini=attachMiniPlayer({file:path.join(app.getPath("userData"),"mini-player.json"),machine,cue:desk.getCue,performance:()=>settings.read().performance,showMain:()=>restoreMain()});closeMini=mini.close;
  const listenLog = new ListenLog(path.join(app.getPath("userData"), "listen-log.json"));
  machine.setVolume(settings.read().volume);
  // Bring back the queue from the last exit (paused) and keep saving it as it changes.
  queueStore = new QueueStore(path.join(app.getPath("userData"), "playback-queue.json"));
  const saved = queueStore.read();
  const restored = saved ? machine.restore(saved) : null;
  const resumeAt = restored && restored.index >= 0 ? { trackId: restored.queue[restored.index]!.id, positionMs: restored.positionMs } : null;
  const playback = attachPlayback(() => mainWindow, machine, () => apiPort, (volume) => {
    settings.write({ volume });
  }, listenLog, () => settings.read().quality, new TodayStore(path.join(app.getPath("userData"), "tide-today.json")), resumeAt);
  const store = queueStore;
  for (const name of ["queue", "track-change", "play", "pause", "seek"] as const) {
    machine.events.on(name, () => store.schedule(machine.getState()));
  }
  // The audio clock moves the position without events; checkpoint it while playing.
  queueCheckpoint = setInterval(() => { if (machine.getState().status === "playing") store.schedule(machine.getState()); }, 10_000);
  const libraryFile = path.join(app.getPath("userData"), "local-library.json");
  const backdropFile = path.join(app.getPath("userData"), "backdrop");
  ipcMain.handle(Ipc.localList, () => new LocalLibrary(libraryFile).list());
  ipcMain.handle(Ipc.localAdd, async () => {
    const picked = await dialog.showOpenDialog({
      title: "添加本地音乐",
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "音频", extensions: ["mp3", "flac", "m4a", "wav", "ogg", "aac"] }],
    });
    const library = new LocalLibrary(libraryFile);
    if (picked.canceled) return library.list();
    return library.add(picked.filePaths);
  });
  // 相机原图动辄 5–20 MB，直接转 base64 会撞上 1.8 MB 上限并被静默丢弃（表现为「选了图但背景没变」）。
  // 统一缩到 2560 长边再按质量降到上限以内。
  const shrinkBackdrop = (file: string) => {
    try {
      const image = nativeImage.createFromPath(file);
      if (image.isEmpty()) return;
      const size = image.getSize();
      const maxSide = 2560;
      let target = image;
      if (Math.max(size.width, size.height) > maxSide) {
        target = size.width >= size.height ? image.resize({ width: maxSide, quality: "good" }) : image.resize({ height: maxSide, quality: "good" });
      }
      let quality = 90;
      let bytes = target.toJPEG(quality);
      while (bytes.length > 1_700_000 && quality > 48) {
        quality -= 8;
        bytes = target.toJPEG(quality);
      }
      if (bytes.length > 0) fs.writeFileSync(backdropFile, bytes);
    } catch {
      // 保留原文件；readBackdrop 会在超限时返回 null。
    }
  };
  const readBackdrop = (): string | null => {
    try {
      const bytes = fs.readFileSync(backdropFile);
      if (bytes.length === 0 || bytes.length > 1_800_000) return null;
      const mime = bytes[0] === 0x89 ? "image/png" : bytes[0] === 0xff ? "image/jpeg" : bytes[0] === 0x52 ? "image/webp" : "image/jpeg";
      return `data:${mime};base64,${bytes.toString("base64")}`;
    } catch {
      return null;
    }
  };
  ipcMain.handle(Ipc.backdropUrl, () => readBackdrop());
  const fontDir = path.join(app.getPath("userData"), "fonts");
  const readFontFace = (): { family: string; dataUrl: string } | null => {
    const current = settings.read();
    if (!current.fontFile) return null;
    try {
      const file = path.join(fontDir, current.fontFile);
      const bytes = fs.readFileSync(file);
      if (bytes.length === 0 || bytes.length > 8_000_000) return null;
      const ext = path.extname(file).toLowerCase();
      const mime = ext === ".otf" ? "font/otf" : ext === ".woff2" ? "font/woff2" : ext === ".woff" ? "font/woff" : "font/ttf";
      const family = current.fontFamily.length > 0 ? current.fontFamily : "Tide Custom";
      return { family, dataUrl: `data:${mime};base64,${bytes.toString("base64")}` };
    } catch {
      return null;
    }
  };
  ipcMain.handle(Ipc.fontFace, () => readFontFace());
  ipcMain.handle(Ipc.fontPick, async () => {
    const picked = await dialog.showOpenDialog({
      title: "导入字体",
      properties: ["openFile"],
      filters: [{ name: "字体", extensions: ["ttf", "otf", "woff", "woff2"] }],
    });
    const file = picked.filePaths[0];
    if (picked.canceled || !file) return null;
    const ext = path.extname(file).toLowerCase();
    if (![".ttf", ".otf", ".woff", ".woff2"].includes(ext)) return null;
    fs.mkdirSync(fontDir, { recursive: true });
    const stored = `custom${ext}`;
    fs.copyFileSync(file, path.join(fontDir, stored));
    const family = "Tide Custom";
    settings.write({ fontFile: stored, fontPreset: "custom", fontFamily: family });
    pushAppearance();
    return readFontFace();
  });
  ipcMain.handle(Ipc.backdropPick, async () => {
    const picked = await dialog.showOpenDialog({
      title: "选择背景图片",
      properties: ["openFile"],
      filters: [{ name: "图片", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    const file = picked.filePaths[0];
    if (picked.canceled || !file) return null;
    fs.copyFileSync(file, backdropFile);
    shrinkBackdrop(file);
    return readBackdrop();
  });
  ipcMain.handle(Ipc.appearanceSet, (_event, patch: unknown) => {
    const parsed = appearancePatchFromArgs(patch);
    if (!parsed || !settingsStore) return appearanceOf(settings.read());
    if (parsed.shell === "lens") parsed.lattice = false;
    const next = settings.write(parsed);
    pushAppearance();
    return appearanceOf(next);
  });
  ipcMain.handle(Ipc.qualityGet, () => settings.read().quality);
  ipcMain.handle(Ipc.qualitySet, (_event, level: unknown) => {
    if (!isAudioLevel(level)) return settings.read().quality;
    return settings.write({ quality: level }).quality;
  });
  const mediaDeduper = createMediaDeduper();
  const registeredCustom = new Set<string>();
  let shortcutMessages: string[] = [];

  const performHardware = (action: MediaAction) => {
    if (action === "toggle") {
      if (machine.getState().status === "playing") playback.control.pause();
      else void playback.control.play();
      return;
    }
    if (action === "play") {
      void playback.control.play();
      return;
    }
    if (action === "pause") {
      playback.control.pause();
      return;
    }
    if (action === "next") {
      void playback.control.next();
      return;
    }
    if (action === "previous") {
      void playback.control.previous();
      return;
    }
    playback.control.stop();
  };

  runHardware = (source, action) => {
    if (!isMediaAction(action)) return;
    if (!mediaDeduper.accept(action, source, Date.now())) return;
    performHardware(action);
  };

  const registeredSystem: string[] = [];
  const syncCapture = (capture: boolean) => {
    const result = syncSystemMediaKeys(
      capture,
      registeredSystem,
      (accelerator) => {
        const action = shortcutAction(accelerator);
        if (!action) return false;
        return globalShortcut.register(accelerator, () => {
          runHardware("shortcut", action);
        });
      },
      (accelerator) => {
        globalShortcut.unregister(accelerator);
      },
    );
    registeredSystem.splice(0, registeredSystem.length, ...result.active);
    return result.missed;
  };
  const missed = syncCapture(settings.read().captureMediaKeys);
  const builtinMediaWarning = missed.length > 0
    ? "系统媒体键没有注册成功，可能已被占用。可在「热键」里改用 Ctrl+Alt+方向键。"
    : null;

  const applyCustomShortcuts = (desired: ReturnType<typeof mediaShortcutsFromUnknown>) => {
    const previous = settings.read().mediaShortcuts;
    for (const accelerator of registeredCustom) globalShortcut.unregister(accelerator);
    registeredCustom.clear();
    const plan = planCustomShortcuts(desired);
    const outcome = applyShortcutPlan(plan, previous, (accelerator, action) => {
      let ok = false;
      try {
        ok = globalShortcut.register(accelerator, () => {
          runHardware("shortcut", action);
        });
      } catch {
        ok = false;
      }
      if (ok) registeredCustom.add(accelerator);
      return ok;
    });
    shortcutMessages = outcome.messages;
    return outcome;
  };
  applyCustomShortcuts(settings.read().mediaShortcuts);
  const startupKeyNotice = [builtinMediaWarning, shortcutMessages.join(" ")].filter((item): item is string => typeof item === "string" && item.length > 0).join(" ");
  mediaNotice = startupKeyNotice.length > 0 ? startupKeyNotice : null;
  ipcMain.handle(Ipc.mediaShortcutsGet, () => ({
    shortcuts: settings.read().mediaShortcuts,
    messages: shortcutMessages,
    captureMediaKeys: settings.read().captureMediaKeys,
  }));
  ipcMain.handle(Ipc.captureMediaKeysSet, (_event, value: unknown) => {
    const capture = value !== false;
    settings.write({ captureMediaKeys: capture });
    const failed = syncCapture(capture);
    const win = mainWindow;
    if (failed.length > 0 && win && !win.isDestroyed()) {
      win.webContents.send(Ipc.notice, "系统媒体键没有注册成功，可能已被占用。可在「热键」里改用 Ctrl+Alt+方向键。");
    }
    return { captureMediaKeys: settings.read().captureMediaKeys };
  });
  ipcMain.handle(Ipc.mediaShortcutsSet, (_event, value: unknown) => {
    const outcome = applyCustomShortcuts(mediaShortcutsFromUnknown(value));
    settings.write({ mediaShortcuts: outcome.saved });
    const win = mainWindow;
    if (outcome.messages.length > 0 && win && !win.isDestroyed()) {
      win.webContents.send(Ipc.notice, outcome.messages.join(" "));
    }
    return { shortcuts: outcome.saved, messages: outcome.messages };
  });
  ipcMain.handle(Ipc.hardwareKey, (_event, action: unknown) => {
    runHardware("session", action);
    return playback.control.get();
  });
  detachPlayback = playback.detach;
  detachSession = attachSession(() => apiPort);
  for (const type of ["play", "pause", "seek", "volume", "queue", "track-change"] as const) {
    machine.events.on(type, (payload) => {
      commandServer?.publish({ type: "playback", event: type, snapshot: payload.snapshot });
    });
  }
  const busPort = Number(process.env.TIDE_BUS_PORT ?? DEFAULT_BUS_PORT);
  activeBusPort = Number.isInteger(busPort) && busPort >= 0 && busPort <= 65535 ? busPort : DEFAULT_BUS_PORT;
  try {
    commandServer = await startCommandServer({
      token: new BusTokenStore(path.join(app.getPath("userData"), "bus-token")).read(),
      port: activeBusPort,
      readAllow: () => new BusAllowStore(path.join(app.getPath("userData"), "bus-allow.json")).read(),
      getSession: () => loopbackJson(apiPort, "GET", "/session"),
      onClient: (send) => {
        send({ type: "playback", snapshot: machine.getState() });
        send({ type: "appearance", appearance: appearanceOf(settings.read()) });
      },
      host: {
        playbackGet: () => playback.control.get(),
        playbackPlay: () => playback.control.play(),
        playbackPause: () => playback.control.pause(),
        playbackSeek: (positionMs) => playback.control.seek(positionMs),
        playbackVolume: (volume) => playback.control.setVolume(volume, false),
        playbackNext: () => playback.control.next(),
        playbackPrev: () => playback.control.previous(),
        playbackQueue: (queue, index) => playback.control.queue({ queue, index }),
        playbackPlayHits: async (hits, index) => (await playback.control.playHits(hits, index)) ?? playback.control.get(),
        playbackMode: (patch) => playback.control.setMode(patch),
        settingsRead: () => settings.read(),
        settingsWrite: (volume) => {
          const next = settings.write({ volume });
          playback.control.setVolume(next.volume, false);
          return next;
        },
        appearanceRead: () => appearanceOf(settings.read()),
        appearanceWrite: (patch) => {
          const next = settings.write(patch);
          pushAppearance();
          return appearanceOf(next);
        },
        librarySearch: (keywords) => loopbackJson(apiPort, "GET", `/search?keywords=${encodeURIComponent(keywords)}`),
        libraryPlaylistTracks: (id) => loopbackJson(apiPort, "GET", `/playlist/tracks?id=${encodeURIComponent(id)}`),
        libraryDaily: () => loopbackJson(apiPort, "GET", "/recommend/daily"),
        libraryRadar: () => loopbackJson(apiPort, "GET", "/recommend/radar"),
        libraryTideToday: () => loadTideToday(apiPort, listenLog.read()),
        librarySession: () => loopbackJson(apiPort, "GET", "/session"),
        sessionLogout: () => loopbackJson(apiPort, "POST", "/session/logout"),
      },
    });
    console.log(`[tide] command bus on 127.0.0.1:${commandServer.port}`);
  } catch (error) {
    console.error("[tide] command bus failed", error instanceof Error ? error.message : "error");
  }

  mainWindow = createWindow();

  await launchApi();

  if (quitting) return;
  await publishHealth();
  // Every 2 s while the window is on screen; every 20 s from the tray or when minimised.
  let lastHealth = Date.now();
  healthTimer = setInterval(() => {
    const win = mainWindow;
    const seen = Boolean(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized());
    if (!seen && Date.now() - lastHealth < 20_000) return;
    lastHealth = Date.now();
    void publishHealth();
  }, 2000);

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
  });
});

app.on("window-all-closed", () => {
  shutdown();
});

app.on("before-quit", () => {
  if (queueCheckpoint) { clearInterval(queueCheckpoint); queueCheckpoint = null; }
  queueStore?.flush(machine.getState());
  quitting = true;
  tray?.destroy(); tray = null;
  closeDesk();closeMini();
  globalShortcut.unregisterAll();
  ipcMain.removeHandler(Ipc.qualityGet);
  ipcMain.removeHandler(Ipc.qualitySet);
  ipcMain.removeHandler(Ipc.mediaShortcutsGet);
  ipcMain.removeHandler(Ipc.mediaShortcutsSet);
  ipcMain.removeHandler(Ipc.captureMediaKeysSet);
  ipcMain.removeHandler(Ipc.hardwareKey);
  stopApi();
  const bus = commandServer;
  commandServer = null;
  void bus?.close();
  detachPlayback?.();
  detachPlayback = null;
  detachSession?.();
  detachSession = null;
});

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
