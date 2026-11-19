import { bindChoiceGroup } from "./vendor/design-systems/lens/lab/design-system/components.js";
import { tideShape, TIDE_SHAPES } from "./point-formations.ts";
import { mountLiquidMetal } from "./liquid-metal.ts";
import { isRenderingActive } from "./render-activity.ts";
// Tide lifecycle and business bindings. The two renderers and controls are upstream code,
// vendored without edits at 7a424c93b9be13cf835b91ea67495fec2ec0584e (see NOTICE.md).
import * as THREE from "three";
import { paintLensBackground } from "./native-background.js";
import { createGlassSystem, createComponent } from "./vendor/design-systems/lens/lab/design-system/index.js";
import { clock as latticeClock } from "./vendor/design-systems/lattice/src/core/motion.js";
import { Field } from "./vendor/design-systems/lattice/src/gl/field.js";
import * as sets from "./vendor/design-systems/lattice/src/gl/sets.js";
import { WORLDS, applyWorldCss } from "./vendor/design-systems/lattice/src/core/theme.js";
import { mountTabs, mountSlider } from "./vendor/design-systems/lattice/src/dom/controls.js";
import { mountDotText } from "./vendor/design-systems/lattice/src/dom/dottext.js";
import { mountProgress } from "./lattice-progress.js";
import { mountCursor } from "./lattice-cursor.js";
import { mountLensShell } from "./lens-shell.js";
import { mountPaperBackground } from "./paper-background.ts";

export function createNativeSearch() {
  const control = createComponent("search", { label:"搜索", placeholder:"搜索音乐、歌手或专辑" });
  control.element.classList.add("native-search-control");
  // The lattice cursor halo traces the focused control outline; around a wide pill it
  // reads as two stray arcs beside the search field, so opt this control out.
  control.element.dataset.noHalo = "";
  return { ...control, input:control.element.querySelector("input") };
}

export function createNativeChoiceRow(label, options, onPick) {
  const element = document.createElement("div");
  element.className = "native-choice-row";
  const heading = document.createElement("span");
  heading.className = "native-choice-label";
  heading.textContent = label;
  const lens = createComponent("choices", {
    label, value: options[0].id,
    options: options.map(o => ({ value: o.id, label: o.label })),
    onChange: value => onPick(value),
  });
  lens.element.classList.add("native-lens-choices");
  const lattice = document.createElement("div");
  lattice.className = "lx-tabs native-point-choices";
  lattice.setAttribute("role", "tablist");
  lattice.setAttribute("aria-label", label);
  options.forEach((o, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = o.label;
    b.dataset.value = o.id;
    b.setAttribute("role", "tab");
    b.setAttribute("aria-selected", String(i === 0));
    lattice.append(b);
  });
  element.append(heading, lens.element, lattice);
  // Wait for the element to be inserted before measuring its dot indicator.
  let pointTabs, syncing = false, current = options[0].id;
  const mount = () => {
    if (!element.isConnected) return;
    pointTabs = mountTabs(lattice);
    sync(current);
  };
  requestAnimationFrame(mount);
  lattice.addEventListener("tabs:change", event => {
    if (!syncing) onPick(event.detail.value);
  });
  function sync(value) {
    current = value;
    lens.setValue(value);
    const index = options.findIndex(o => o.id === value);
    if (pointTabs && index >= 0 && pointTabs.index !== index) {
      syncing = true;
      pointTabs.select(index, false);
      syncing = false;
    }
  }
  return { element, sync };
}

export function openDesignCatalog(shell) {
  const previousFocus = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "design-catalog";
  dialog.setAttribute("aria-label", shell === "lens" ? "透镜完整组件" : "点阵完整组件");
  const close = document.createElement("button");
  close.type = "button";
  close.className = "catalog-close";
  close.textContent = "关闭组件展示";
  const frame = document.createElement("iframe");
  frame.title = shell === "lens" ? "Lens 原版完整展示" : "Lattice 原版完整展示";
  // No Electron bridge or parent-origin access in the original interactive showcase.
  frame.setAttribute("sandbox", "allow-scripts");
  frame.src = shell === "lens"
    ? "./design-systems/lens/lens-showcase-standalone.html"
    : "./design-systems/lattice/dist/lattice-showcase.html";
  const dispose = () => { dialog.remove(); previousFocus?.focus(); };
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", dispose, { once: true });
  dialog.append(close, frame);
  document.body.append(dialog);
  dialog.showModal();
  close.focus();
}

export function mountNativeShell(root) {
  let cursor = null;
  let appearance, glass = null, points = null, pointTier = "", destroyed = false;
  let widgetFrame = 0, widgetTimer = 0, widgetLast = 0;
  const widgetTick = now => {
    widgetFrame = 0;
    if (destroyed || !isRenderingActive() || appearance?.shell !== "lattice") return;
    const fps=appearance?.performance === "vivid" ? 60 : 30;
    if(widgetLast && now-widgetLast<1000/fps-.5){widgetFrame=requestAnimationFrame(widgetTick);return;}
    const dt = widgetLast ? Math.min(.05, (now - widgetLast) / 1000) : 1 / 30; widgetLast = now;
    latticeClock.time += dt; latticeClock._emit(dt);
    if(appearance?.performance === "vivid") widgetFrame=requestAnimationFrame(widgetTick);
    else widgetTimer = setTimeout(() => { widgetTimer = 0; widgetFrame = requestAnimationFrame(widgetTick); }, 1000 / 30);
  };
  const clockActivity = () => {
    cancelAnimationFrame(latticeClock._raf); latticeClock._raf = 0; latticeClock._last = 0;
    cancelAnimationFrame(widgetFrame); clearTimeout(widgetTimer); widgetFrame = 0; widgetTimer = 0; widgetLast = 0;
    if (!destroyed && appearance?.shell === "lattice" && isRenderingActive() && !latticeClock.manual) widgetFrame = requestAnimationFrame(widgetTick);
  };
  document.addEventListener("visibilitychange", clockActivity); clockActivity();
  const popupLayer = document.createElement("div");
  popupLayer.className = "native-popup-layer";
  document.body.append(popupLayer);
  for (const popup of root.querySelectorAll(".corner-panel")) popupLayer.append(popup);
  for (const selector of [".peek-queue", ".peek-login", ".peek-settings"]) {
    const peek = root.querySelector(selector);
    if (peek) popupLayer.append(peek);
  }
  const metal=mountLiquidMetal(root);
  const paper = mountPaperBackground(root, () => {
    if (appearance?.background === "paper") {glass?.invalidateScene();dockGlass?.invalidateScene();}
  });
  let dockGlass=null;const dockRoot=root.querySelector('.dock-shell'),dockPortals=document.createElement('div');
  // The lyric stage paints a full-bleed canvas above the page-level Lens glass, so the dock
  // must carry its own Lens material while a stage is running instead of a CSS blur.
  // 舞台画面每帧都在变，折射它的透镜素材也得跟着重采；舞台不在时这个循环自动停。
  let dockStageFrame=0,dockStageLast=0;
  const dockStageTick=now=>{
    dockStageFrame=0;
    if(!dockGlass||!hasLyricStage()||!isRenderingActive())return;
    if(now-dockStageLast>=50){dockStageLast=now;dockGlass.invalidateScene();}
    dockStageFrame=requestAnimationFrame(dockStageTick);
  };
  const syncDock=()=>{
    const rendering=isRenderingActive();
    const latticeDock=appearance?.shell==='lattice'&&document.documentElement.dataset.dockVisible==='true';
    const stageDock=appearance?.shell==='lens'&&hasLyricStage();
    const visible=rendering&&Boolean(dockRoot)&&(latticeDock||stageDock);
    if(visible){dockGlass ||= mountLensShell(dockRoot,dockPortals,paintDockBackground);dockGlass.sync({...appearance,lensMode:appearance.shell==='lens'?appearance.lensMode:appearance.latticeMode});}
    else{dockGlass?.destroy();dockGlass=null;}
    const refractStage=Boolean(dockGlass)&&hasLyricStage();
    if(refractStage&&!dockStageFrame){dockStageLast=0;dockStageFrame=requestAnimationFrame(dockStageTick);}
    else if(!refractStage&&dockStageFrame){cancelAnimationFrame(dockStageFrame);dockStageFrame=0;}
  };
  const dockWatch=new MutationObserver(syncDock);dockWatch.observe(document.documentElement,{attributes:true,attributeFilter:['data-dock-visible','data-render-active','data-lyric-stage']});
  function stopLens() { glass?.destroy(); glass = null; }
  function startLens() {
    glass ||= mountLensShell(document.body, popupLayer, paintPlayerBackground);
  }
  let image = null, imageUrl = "";
  const loadBackdropImage = (url) => {
    if (!url) return;
    if (url === imageUrl && image?.complete) { glass?.invalidateScene(); return; }
    imageUrl = url; const next = new Image();
    next.onload = () => { image = next; glass?.invalidateScene(); dockGlass?.invalidateScene(); points?.invalidate?.(); };
    next.onerror = () => { image = null; };
    next.src = url;
  };
  // 选好本地图片后不等 appearance 变化也要重新取图重画（重复选择同一张也能生效）。
  window.addEventListener("tide:backdrop", (event) => {
    const url = event instanceof CustomEvent && typeof event.detail?.url === "string" ? event.detail.url : "";
    if (url) document.documentElement.style.setProperty("--tide-image", `url("${url}")`);
    image = null; imageUrl = "";
    loadBackdropImage(url || document.documentElement.style.getPropertyValue("--tide-image").match(/^url\(["']?(.*?)["']?\)$/)?.[1] || "");
  });
  function paintPlayerBackground(ctx, info) {
    if (appearance.background === "paper" && paper.canvas?.width) {
      ctx.drawImage(paper.canvas, 0, 0, info.width, info.height);
    } else if (appearance.background === "image" && image?.complete && image.naturalWidth > 0) {
      const scale = Math.max(info.width / image.naturalWidth, info.height / image.naturalHeight);
      const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
      ctx.drawImage(image, (info.width - w) / 2, (info.height - h) / 2, w, h);
    } else if (appearance.background === "solid") {
      // 纯色背景：明亮模式铺白、深色模式铺黑，随主题明暗切换。
      const mode = appearance.shell === "lattice" ? appearance.latticeMode : appearance.lensMode;
      ctx.fillStyle = mode === "dark" ? "#05070b" : "#f4f6f9";
      ctx.fillRect(0, 0, info.width, info.height);
    } else paintLensBackground(ctx, info);
  }
  function paintDockBackground(ctx,info){
    if(appearance.background === "paper"&&paper.canvas?.width){const box=dockRoot.getBoundingClientRect(),host=root.getBoundingClientRect(),sx=paper.canvas.width/host.width,sy=paper.canvas.height/host.height;ctx.drawImage(paper.canvas,(box.left-host.left)*sx,(box.top-host.top)*sy,box.width*sx,box.height*sy,0,0,info.width,info.height);}
    else paintPlayerBackground(ctx,info);
    paintStageIntoDock(ctx,info);
  }
  // 舞台是一张盖住整窗的画布，位于页面级透镜之上；dock 自己的透镜要折射的是舞台本身，
  // 所以把舞台画布在 dock 所在矩形里的那一块取出来，作为这层透镜的光学素材。
  function paintStageIntoDock(ctx,info){
    // 只在舞台真的在渲染时采样：常规页面里残留的舞台画布会把 dock 画成一块死白。
    if(!dockRoot||!hasLyricStage()) return;
    const canvas=document.querySelector(".tide-lyric-stage-canvas");
    if(!(canvas instanceof HTMLCanvasElement)||!canvas.width||!canvas.height) return;
    const box=dockRoot.getBoundingClientRect(),rect=canvas.getBoundingClientRect();
    if(rect.width<1||rect.height<1) return;
    const sx=(box.left-rect.left)*(canvas.width/rect.width);
    const sy=(box.top-rect.top)*(canvas.height/rect.height);
    const sw=box.width*(canvas.width/rect.width);
    const sh=box.height*(canvas.height/rect.height);
    if(sw<1||sh<1) return;
    try{ctx.drawImage(canvas,sx,sy,sw,sh,0,0,info.width,info.height);}catch{}
  }
  function sync(next) {
    if (destroyed) return;
    appearance = next;
    const light = next.shell === "lattice" ? next.latticeMode === "light" : next.lensMode === "light";
    // 亮色判定必须跟随当前 shell 的明暗档：手机切 lens 亮色只改 lensMode，
    // 旧写法只看 latticeMode 会继续套 night 世界的奶油色字，浅底上几乎不可读。
    applyWorldCss(light ? "paper" : "night");
    if (next.shell === "lens") document.documentElement.style.colorScheme = document.documentElement.dataset.colorMode;
    clockActivity();
    paper.sync(next);metal.sync(next);syncDock();
    popupLayer.hidden = !next.chromeVisible;
    const cssImage = document.documentElement.style.getPropertyValue("--tide-image");
    const url = cssImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1] || "";
    loadBackdropImage(url);
    delete root.dataset.nativeFallback;
    if (next.shell === "lens") {
      cursor?.destroy?.(); cursor = null;
      points?.destroy(); points = null;
      startLens();
      glass.sync(next);
    } else stopLens();
    if (next.shell === "lattice") {
      cursor ||= mountCursor(); cursor.sync?.(next);
      // 夜航期刊: the page background is one quiet cover-colour field; the GPU point field
      // (sphere, orbits, TIDE hero) only runs when explicitly asked for.
      const wantPoints = document.documentElement.dataset.pointField === "on";
      if (points && (!wantPoints || pointTier !== next.performance)) { points.destroy(); points = null; }
      if (wantPoints && !points) {
        try { points = mountPointField(root, next.performance); pointTier = next.performance; }
        catch (error) {
          root.dataset.nativeFallback = "lattice";
          console.warn("Lattice WebGL unavailable; native DOM controls remain available", error);
        }
      }
      points?.sync(next);
      points?.setActive(!hasLyricStage());
    }
  }
  const hasLyricStage=()=>Boolean(document.documentElement.dataset.lyricStage && document.documentElement.dataset.lyricStage!=="regular" && document.documentElement.dataset.lyricStage!=="none");
  const stageWatch=new MutationObserver(()=>{points?.setActive(!hasLyricStage());syncDock();});
  stageWatch.observe(document.documentElement,{attributes:true,attributeFilter:["data-lyric-stage"]});
  // Use the actual upstream point slider for the existing volume/seek inputs.
  const enhancedRanges = new Set(), progressViews=[];
  function enhanceRanges() {
    for(const input of root.querySelectorAll('.transport input[type="range"]')) {
      if(enhancedRanges.has(input))continue;enhancedRanges.add(input);
      const wrap=document.createElement("span");
      const seek=input.getAttribute("aria-label")==="进度";
      wrap.className=seek?"lx-progress native-point-range native-point-progress":"lx-slider native-point-range";
      input.before(wrap);wrap.append(input);
      if(seek) {
        const view=mountProgress(wrap);progressViews.push(view);wrap.setAttribute("aria-hidden","false");
        // Preserve the real range input's keyboard/drag semantics; canvas is decoration.
        wrap.removeAttribute("role");wrap.removeAttribute("aria-valuemin");wrap.removeAttribute("aria-valuemax");
        const update=()=>{wrap.dataset.playing=input.dataset.playing||"false";view.set(Number(input.max)>0?Number(input.value)/Number(input.max):0);};
        input.addEventListener("input",update);input.addEventListener("tide:progress",update);update();
      } else mountSlider(input);
    }
  }
  const rangeObserver = new MutationObserver(records=>{
    if(records.some(r=>[...r.addedNodes].some(n=>n instanceof Element && (n.matches('.transport,input[type="range"]')||n.querySelector('.transport,input[type="range"]')))))enhanceRanges();
  });
  rangeObserver.observe(root,{childList:true,subtree:true});enhanceRanges();
  return { sync, visualState:()=>({phase:paper.getPhase(),paper:paper.state(),points:points?.state()}),restoreVisualState:async state=>{if(state){await paper.restore(state.paper);paper.setPhase(state.phase);points?.restore(state.points);}}, ready:()=>{glass?.ready();}, destroy() { destroyed = true; stageWatch.disconnect(); cursor?.destroy?.(); document.removeEventListener("visibilitychange", clockActivity); cancelAnimationFrame(latticeClock._raf); cancelAnimationFrame(widgetFrame); clearTimeout(widgetTimer); stopLens(); points?.destroy();dockWatch.disconnect();dockGlass?.destroy();dockGlass=null; paper.destroy();metal.destroy(); for(const view of progressViews)view.destroy();rangeObserver.disconnect(); popupLayer.remove(); } };
}

// Embed the original Field and set generators into a desktop viewport. This host supplies
// the same Stage contract without the showcase's page scrolling or permanent global listeners.
function mountPointField(root, tier = "balanced") {
  const canvas = document.createElement("canvas");
  canvas.className = "native-point-field";
  canvas.setAttribute("aria-hidden", "true");
  root.prepend(canvas);
  let renderer, field, frame = 0, paused = false, active = true, dead = false, last = 0, time = 0, setIndex = -1;
  let renderTimer = 0, lastPaint = 0, interactionUntil = 0, nextFormationAt=22;
  let currentAppearance=null,targetInk=null,targetHot=null;
  const contrastWorld=()=>{if(!currentAppearance)return;const light=(currentAppearance.shell==="lattice"?currentAppearance.latticeMode:currentAppearance.lensMode)==="light",base=light?WORLDS.paper:WORLDS.night;let mean=[.5,.5,.5],accent='#66baff';try{const colors=JSON.parse(document.documentElement.style.getPropertyValue('--generated-colors'));if(colors?.[0])mean=colors[0].slice(1).match(/../g).map(v=>parseInt(v,16)/255);accent=document.documentElement.style.getPropertyValue('--cover-tint').trim()||accent;}catch{}
    const bg=mean.map(v=>v*(light?.65:.52)+(light?.32:.015)),linear=bg.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4),lum=linear[0]*.2126+linear[1]*.7152+linear[2]*.0722;
    // Light mode now renders on an ivory backdrop derivative, so keep the vendor paper world
    // ink/hot (graphite ink + ultramarine accent) instead of deriving them from the artwork tint.
    const ink=document.documentElement.dataset.customColors==='true'?getComputedStyle(document.documentElement).getPropertyValue('--custom-points').trim():(light?base.ink:'#eef6ff');const rgb=accent.slice(1).match(/../g)?.map(v=>parseInt(v,16)/255)??[.4,.7,1],hot=light?base.hot:'#'+rgb.map(v=>Math.round(v*.45*255).toString(16).padStart(2,'0')).join('');
    const oldInk=field.du.uInk.value.clone(),oldHot=field.du.uHot.value.clone();field.setWorld({...base,ink,hot,dotGain:light?1.75:Math.max(1.1,base.dotGain)});targetInk=new THREE.Color(ink);targetHot=new THREE.Color(hot);field.du.uInk.value.copy(oldInk);field.du.uHot.value.copy(oldHot);if(paused){field.du.uInk.value.copy(targetInk);field.du.uHot.value.copy(targetHot);}canvas.dataset.pointInk=ink;
  };
  const targetFps = tier === "vivid" ? 120 : tier === "smooth" ? 20 : 30;
  const abort = new AbortController();
  const signal = abort.signal;
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 400);
  camera.position.set(0, 0, 10); camera.lookAt(0, 0, 0);
  const scene = new THREE.Scene();
  const pointer = { x: 0, y: 0, ndc: new THREE.Vector2(), inside: false, down: false, moved: 0 };
  const raycaster = new THREE.Raycaster();
  const stage = {
    renderer: null, scene, camera, pointer, visible: true, w: 1, h: 1, dpr: 1.5, mobile: false,
    cam: { value: 0 }, stations: [{ id: "hero", hold: 0.7 }],
    ray: { o: new THREE.Vector3(), d: new THREE.Vector3(0, 0, -1) },
    near: id => id === "hero",
    frustumAt(distance) {
      const h = 2 * distance * Math.tan(camera.fov * Math.PI / 360);
      return { w: h * camera.aspect, h };
    },
  };
  try {
    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: false, powerPreference: "high-performance" });
    stage.renderer = renderer;
    scene.background = new THREE.Color(WORLDS.night.bg);
    const mobileViewport=document.documentElement.dataset.mobile==="true";
    field = new Field(stage, { size: mobileViewport?(tier==="vivid"?96:tier==="smooth"?48:64):(tier === "vivid" ? 160 : tier === "smooth" ? 96 : 128) }); field.useSets(sets); field.setWorld(WORLDS.night);
    scene.add(field.object);
  } catch (error) {
    renderer?.dispose(); renderer?.forceContextLoss(); canvas.remove(); throw error;
  }
  const badge = document.createElement("div");
  badge.className = "native-set-control";
  const counter = document.createElement("span"); counter.textContent = "01";
  const caption = document.createElement("span"); caption.className = "native-set-caption";
  badge.append(counter, caption); root.append(badge);
  const number = mountDotText(counter, { pitch: 3 });
  window.addEventListener("tide:palette",()=>{contrastWorld();wake();},{signal});
  // A reserved, empty layout slot for the actual upstream GPU word. Business
  // panels sit below this rectangle; no duplicate text is painted over it.
  const hero = document.createElement("div");
  hero.className = "native-point-hero";
  hero.setAttribute("role", "img"); hero.setAttribute("aria-label", "TIDE 点阵展示区");
  root.append(hero);
  const clipWordmark=()=>{
    if(document.documentElement.dataset.mobile==="true")return;
    const playing=document.documentElement.dataset.view==="playing", grid=document.querySelector(".home-grid"), host=root.getBoundingClientRect(), rect=grid?.getBoundingClientRect();
    const mask=(!playing&&setIndex===0&&rect)?`inset(${Math.max(0,rect.top-host.top)}px ${Math.max(0,host.right-rect.right)}px ${Math.max(0,host.bottom-rect.bottom)}px ${Math.max(0,rect.left-host.left)}px)`:"none";
    canvas.style.clipPath=mask;
    const head=document.querySelector(".home-page-heading")?.getBoundingClientRect();
    if(!playing&&rect&&head){badge.style.top=(Math.max(rect.top,head.top)+Math.max(0,(head.height-28)/2)-host.top)+"px";badge.style.right=(host.right-rect.right+8)+"px";badge.style.clipPath=head.bottom<=rect.top?"inset(100%)":"none";}
  };
  const alignHero=()=>{
    clipWordmark();
    const playing=document.documentElement.dataset.view==="playing";
    if(document.documentElement.dataset.mobile==="true"){
      const slot=document.querySelector(playing?".mobile-emblem-slot":".brand-space"),box=slot?.getBoundingClientRect(),origin=root.getBoundingClientRect();
      if(box&&box.width>0){const width=Math.min(playing?148:300,box.width),height=Math.min(playing?42:92,box.height);hero.style.width=width+"px";hero.style.height=height+"px";hero.style.left=(box.left-origin.left+(box.width-width)/2)+"px";hero.style.top=(box.top-origin.top+(box.height-height)/2)+"px";}
      return;
    }
    const slot=document.querySelector(playing?".lyrics-cover":".home-wordmark")??document.querySelector(".home-cover"),box=slot?.getBoundingClientRect();
    if(box&&box.width>0){
      const width=playing?Math.min(360,Math.max(240,box.width)):Math.min(460,box.width),origin=root.getBoundingClientRect();
      hero.style.width=width+"px";hero.style.left=(box.left-origin.left+(box.width-width)/2)+"px";
      if(playing){const h=Math.min(96,Math.max(40,box.top-52));hero.style.height=h+"px";hero.style.top=Math.max(36,Math.min(140,box.top-h-12))+"px";}
      else{const height=Math.max(40,box.height);hero.style.height=height+"px";hero.style.top=(box.top-origin.top+(box.height-height)/2)+"px";}
    }
  };
  let layoutFrame=0;
  const layoutChange=new MutationObserver(()=>{cancelAnimationFrame(layoutFrame);layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;if(dead)return;alignHero();if(setIndex===0)showSet(0);});});layoutChange.observe(document.documentElement,{attributes:true,attributeFilter:["data-view","data-player-view"]});
  const homeGrid=document.querySelector(".home-grid");
  homeGrid?.addEventListener("scroll",()=>{cancelAnimationFrame(layoutFrame);layoutFrame=requestAnimationFrame(()=>{layoutFrame=0;if(dead)return;alignHero();if(setIndex===0)showSet(0);});},{signal,passive:true});
  const coverResize=new ResizeObserver(()=>{if(dead)return;alignHero();if(setIndex===0)showSet(0);});for(const el of document.querySelectorAll('.lyrics-cover,.home-cover,.home-wordmark'))coverResize.observe(el);
  const formations = [
    { caption: "TIDE", build: lattice => {
      // A doubled matrix gives the 5x7 dot font two cells per stroke, so the mark
      // can fill the masthead slot without the strokes breaking into loose dots.
      alignHero();const map = sets.matrixText("TIDE", 2);
      const data = lattice.lit([{ map, col: 0, row: 0 }], { lift: 0, swarm: 0.24 });
      const box = hero.getBoundingClientRect(), host = root.getBoundingClientRect();
      // The wordmark should read as a masthead, so the dot pitch fills almost
      // the whole reserved slot (6px breathing room) instead of the old 24px
      // inset, which shrank the mark to roughly half its slot.
      // 9px keeps the glyph solid (wider pitch pulls the dots apart and the
      // letters read as hollow outlines); the slot is sized to that width so the
      // mark no longer floats in a half-empty 460px box.
      const pitch = Math.min(9, (box.width - 6) / map.w, (box.height - 6) / map.h);
      const left = box.left - host.left + (box.width - (map.w - 1) * pitch) / 2;
      const top = box.top - host.top + (box.height - (map.h - 1) * pitch) / 2;
      const frustum = stage.frustumAt(field.distance);
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 0.5) continue;
        const x = left + (data[i] - lattice.x0) / lattice.pitch * pitch;
        const y = top + (lattice.y0 - data[i + 1]) / lattice.pitch * pitch;
        data[i] = (x / stage.w - 0.5) * frustum.w;
        data[i + 1] = (0.5 - y / stage.h) * frustum.h;
        data[i + 2] = 0;
      }
      return data;
    }, options: { sweep: [1, 0, 0], span: 9, dur: 1.5, lit: 1.6, flow: 2.4, alpha: 0.42 } },
    ...[
      ...TIDE_SHAPES.map(([kind,caption])=>[caption,n=>tideShape(n,kind)]),
      ["LORENZ ATTRACTOR", n => sets.lorenz(n, 1.95)],
      ["TREFOIL KNOT", n => sets.torusKnot(n, 2, 3, 1.95)],
      ["FCC CRYSTAL", n => sets.crystal(n, 1.95)],
      ["KLEIN BOTTLE", n => sets.klein(n, 2.05)],
    ].map(([caption, make]) => {
      let cache;
      return { caption, build: lattice => {const data=cache ||= make(field.N);if(document.documentElement.dataset.mobile!=="true")return lattice.shape(data);const size=stage.frustumAt(field.distance),scale=Math.min(1,Math.min(size.w,size.h)/5*.84),fit=data.slice();for(let i=0;i<fit.length;i+=3){fit[i]*=scale;fit[i+1]*=scale;fit[i+2]*=scale;}return lattice.shape(fit);},
        options: { is3d: true, sweep: [0, -1, 0], span: 5, dur: 1.7, lit: 1, flow: 3.2, alpha: 0.22 } };
    }),
  ];
  function showSet(index) {
    setIndex = (index + formations.length) % formations.length;
    const set = formations[setIndex];
    field.keep(set.build, set.options); caption.textContent = set.caption;canvas.dataset.pointSet=String(setIndex);canvas.dataset.pointSetCount=String(formations.length);nextFormationAt=time+22;
    number.set(String(setIndex + 1).padStart(2, "0")); clipWordmark();
    if (paused) snapStill();
    wake();
  }
  function snapStill() {
    // A stopped simulation must still follow window resizes and selected sets.
    // Seed both upstream GPU buffers with the target instead of freezing an
    // unfinished morph at the old window coordinates.
    const data = field.tTarget.image.data.slice(), point = new THREE.Vector3();
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0.5) {
      point.fromArray(data, i).applyMatrix4(field.setMat); point.toArray(data, i);
    }
    const positions = field._dataTex(data), velocities = field.gpu.createTexture();
    for (const target of field.pos.renderTargets) field.gpu.renderTexture(positions, target);
    for (const target of field.vel.renderTargets) field.gpu.renderTexture(velocities, target);
    positions.dispose(); velocities.dispose();
    field.du.uLit.value = field.litTarget;
    field.du.uLitAlpha.value = field.alphaTarget;
  }
  function resize() {
    alignHero();
    stage.w = Math.max(2, root.clientWidth); stage.h = Math.max(2, root.clientHeight);
    stage.mobile = document.documentElement.dataset.mobile==="true" || stage.w <= 760;
    camera.aspect = stage.w / stage.h; camera.updateProjectionMatrix();
    const maxPixels = tier === "vivid" ? 1800000 : tier === "smooth" ? 700000 : 1100000;
    renderer.setPixelRatio(Math.min(stage.dpr, Math.sqrt(maxPixels / (stage.w * stage.h)))); renderer.setSize(stage.w, stage.h, false);
    field.setOffset = new THREE.Vector3(stage.mobile ? 0 : 1.35, 0.25, 0.7);
    field.onResize(stage);if(document.documentElement.dataset.mobile==="true")field.du.uSize.value=1.35; if (paused) snapStill(); wake();
  }
  function updateRay() {
    camera.updateMatrixWorld(); raycaster.setFromCamera(pointer.ndc, camera);
    stage.ray.o.copy(raycaster.ray.origin); stage.ray.d.copy(raycaster.ray.direction);
  }
  const isControlTarget=target=>target instanceof Element&&Boolean(target.closest("button,input,select,textarea,a,label,summary,.home-card,.home-section,.nt-section,.nt-issue-cover,.nt-recent-play,.nt-playlist-item,.home-recent-play,.home-playlist-item,.library-tabs,.session-history-list,.corner-panel,.browse-sheet,.proof-host"));
  const move = event => {
    if (pointer.down) interactionUntil = performance.now() + 500;
    pointer.x = event.clientX; pointer.y = event.clientY;
    pointer.ndc.set(pointer.x / stage.w * 2 - 1, -(pointer.y / stage.h) * 2 + 1);
    pointer.inside = !isControlTarget(event.target);
    if (pointer.down) pointer.moved += Math.abs(event.movementX || 0) + Math.abs(event.movementY || 0);
    // Ray and GPU interaction are coalesced once per rendered frame.
    wake();
  };
  root.addEventListener("pointermove", move, { signal, passive: true });
  root.addEventListener("pointerdown", event => {
    if (isControlTarget(event.target)) return;
    move(event); pointer.down = true; pointer.moved = 0; field.onPointerDown(stage); wake();
  }, { signal });
  window.addEventListener("pointerup", () => { pointer.down = false; field.onPointerUp(stage); wake(); }, { signal });
  window.addEventListener("pointercancel", () => { pointer.down = false; field.onPointerUp(stage); }, { signal });
  root.addEventListener("pointerleave", () => { pointer.inside = false; }, { signal });
  field.addEventListener("release", event => { if (event.detail.melted) showSet(setIndex + 1); }, { signal });
  function loop(now) {
    frame = 0;
    if (dead || !active || !isRenderingActive()) { last = 0; return; }
    if(tier === "vivid" && lastPaint && now-lastPaint<1000/120-.5){wake();return;}
    lastPaint = now;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
    time += paused ? 0 : dt;
    if(!paused&&!pointer.down&&time>=nextFormationAt)showSet(setIndex+1);
    if(targetInk){field.du.uInk.value.lerp(targetInk,1-Math.exp(-dt*7));field.du.uHot.value.lerp(targetHot,1-Math.exp(-dt*7));}
    updateRay(); field.onPointerMove(stage); field.update(paused ? 0 : dt, time, stage);canvas.dataset.yaw=String(field.spin.yaw.value);canvas.dataset.simulationTime=String(time);renderer.render(scene, camera);
    if (!paused) wake();
  }
  function wake() {
    if (dead || !active || !isRenderingActive() || frame || renderTimer) return;
    if(tier === "vivid") { frame=requestAnimationFrame(loop);return; }
    const fps = performance.now() < interactionUntil ? 60 : targetFps;
    const wait = Math.max(0, 1000 / fps - (performance.now() - lastPaint));
    renderTimer = setTimeout(() => { renderTimer = 0; if (!dead && active && isRenderingActive()) frame = requestAnimationFrame(loop); }, wait);
  }
  document.addEventListener("visibilitychange", () => { if (!isRenderingActive()) { cancelAnimationFrame(frame); clearTimeout(renderTimer); renderTimer = 0; frame = 0; last = 0; } else wake(); }, { signal });
  const resizeObserver = new ResizeObserver(resize); resizeObserver.observe(root);
  resize(); showSet(0);
  return {
    state:()=>{
      const read=variable=>{try{const target=field.gpu.getCurrentRenderTarget(variable),data=target.texture.type===THREE.HalfFloatType?new Uint16Array(field.N*4):new Float32Array(field.N*4);renderer.readRenderTargetPixels(target,0,0,field.S,field.S,data);return data;}catch{return null;}};
      const spring=s=>({value:s.value,target:s.target,velocity:s.velocity});
      return {index:setIndex,time,nextFormationAt,size:field.S,yaw:spring(field.spin.yaw),pitch:spring(field.spin.pitch),matrix:field.setMat.toArray(),previousMatrix:field.prevMat.toArray(),previous:field.tPrev.image.data.slice(),morphStart:field.u.uMorphStart.value,morphDuration:field.u.uMorphDur.value,lit:field.du.uLit.value,alpha:field.du.uLitAlpha.value,positions:read(field.pos),velocities:read(field.vel)};
    },
    restore(state){if(state){time=Number(state.time)||0;showSet(Number(state.index)||0);nextFormationAt=state.nextFormationAt??time+22;
      if(state.yaw)Object.assign(field.spin.yaw,state.yaw);if(state.pitch)Object.assign(field.spin.pitch,state.pitch);
      if(state.matrix)field.setMat.fromArray(state.matrix);if(state.previousMatrix)field.prevMat.fromArray(state.previousMatrix);
      if(state.previous?.length===field.tPrev.image.data.length){field.tPrev.image.data.set(state.previous);field.tPrev.needsUpdate=true;}
      field.u.uTime.value=time;field.u.uMorphStart.value=state.morphStart??time-10;field.u.uMorphDur.value=state.morphDuration??1.4;
      if(state.positions&&state.velocities&&state.size===field.S){for(const [variable,data]of [[field.pos,state.positions],[field.vel,state.velocities]]){const texture=field._dataTex(data);if(data instanceof Uint16Array)texture.type=THREE.HalfFloatType;for(const target of variable.renderTargets)field.gpu.renderTexture(texture,target);texture.dispose();}field.du.tPos.value=field.gpu.getCurrentRenderTarget(field.pos).texture;field.du.tVel.value=field.gpu.getCurrentRenderTarget(field.vel).texture;}else snapStill();
      field.du.uLit.value=state.lit??field.litTarget;field.du.uLitAlpha.value=state.alpha??field.alphaTarget;canvas.dataset.yaw=String(field.spin.yaw.value);renderer.render(scene,camera);
    }},
    setActive(on) {
      active = on; canvas.hidden = !on; badge.hidden = !on; hero.hidden = !on; stage.visible = on;
      if (!on) { field.holding = false; pointer.down = false; cancelAnimationFrame(frame); clearTimeout(renderTimer); renderTimer = 0; frame = 0; last = 0; }
      else wake();
    },
    sync(appearance) {
      currentAppearance=appearance;
      paused = appearance.performance === "smooth" || appearance.motion === 0 || matchMedia("(prefers-reduced-motion: reduce)").matches;
      stage.dpr = appearance.performance === "vivid" ? Math.min(2, devicePixelRatio || 1) : appearance.performance === "smooth" ? 1 : Math.min(1.5, devicePixelRatio || 1);
      const world = (appearance.shell === "lattice" ? appearance.latticeMode : appearance.lensMode) === "light" ? WORLDS.paper : WORLDS.night;
      contrastWorld();
      scene.background = null;
      canvas.style.opacity = String(appearance.stageLevel * (appearance.shell === "lens" ? 0.3 : 1));
      resize(); wake();
    },
    destroy() {
      dead = true; abort.abort(); resizeObserver.disconnect();layoutChange.disconnect();coverResize.disconnect();cancelAnimationFrame(layoutFrame); clearTimeout(renderTimer); cancelAnimationFrame(frame);
      field.gpu.dispose(); field.tSeed.dispose(); field.tTarget.dispose(); field.tPrev.dispose();
      field.points.geometry.dispose(); field.drawMat.dispose(); field.shadow.material.dispose();
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); badge.remove(); hero.remove();
    },
  };
}

export function syncPreviewChoices(values){for(const row of document.querySelectorAll(".native-choice-row")){const value=values[row.querySelector(".native-choice-label")?.textContent??""];if(!value)continue;const lens=row.querySelector(".native-lens-choices");if(lens)bindChoiceGroup(lens,{value});const point=row.querySelector(".native-point-choices");if(point){const buttons=Array.from(point.querySelectorAll("button[data-value]"));const index=buttons.findIndex(b=>b.dataset.value===value);if(index>=0){const tabs=mountTabs(point);tabs.select(index,false);}}}}
