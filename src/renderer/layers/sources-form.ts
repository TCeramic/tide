import type { CustomSourceEntry, SourceStatusInfo } from "../../shared/contract";

const COOKIE_HINT: Record<string, string> = {
  tx: "先在浏览器登录 y.qq.com，再把开发者工具里的整段 Cookie 粘进来（需含 qm_keyst）",
  kw: "先在浏览器登录 kuwo.cn，再复制整段 Cookie（免登录也能搜，导入后可播更高音质）",
  kg: "先在浏览器登录 kugou.com，再复制整段 Cookie（会员曲仍取决于账号权限）",
};

/** Settings block for the third-party sources: status, login, custom manifests. */
export function mountSourcesForm(): { element: HTMLElement; destroy: () => void } {
  const panel = document.createElement("div");
  panel.className = "source-form";

  const note = document.createElement("p");
  note.className = "library-note";
  note.textContent = "正在读取音源状态…";

  const list = document.createElement("ul");
  list.className = "source-list";

  const qrBox = document.createElement("div");
  qrBox.className = "source-qr";
  qrBox.hidden = true;
  const qrImage = document.createElement("img");
  qrImage.alt = "登录二维码";
  qrImage.width = 180;
  qrImage.height = 180;
  const qrText = document.createElement("p");
  qrText.className = "library-note";
  qrBox.append(qrImage, qrText);

  const customBox = document.createElement("section");
  customBox.className = "source-custom";
  const customHead = document.createElement("h3");
  customHead.textContent = "自定义音源";
  const customNote = document.createElement("p");
  customNote.className = "library-note";
  customNote.textContent = "支持 Meting 约定的接口（/api?server=&type=&id=），也可以填一份 HTTP 映射 JSON。";
  const customInput = document.createElement("textarea");
  customInput.className = "key-input source-json";
  customInput.rows = 6;
  customInput.spellcheck = false;
  customInput.setAttribute("aria-label", "自定义音源 JSON");
  customInput.placeholder = "把音源 JSON 粘在这里，或先点“填入模板”";
  const customActions = document.createElement("div");
  customActions.className = "library-actions";
  const addButton = textButton("导入音源", () => void addCustom());
  const templateButton = textButton("填入模板", () => void fillTemplate());
  customActions.append(addButton, templateButton);
  const customList = document.createElement("ul");
  customList.className = "source-list";
  customBox.append(customHead, customNote, customInput, customActions, customList);

  const refreshButton = textButton("刷新状态", () => void refresh());
  panel.append(note, list, qrBox, refreshButton, customBox);

  let disposed = false;
  let pollTimer = 0;
  let pollSource = "";
  let pollKey = "";

  const say = (message: string, warn = false) => {
    note.textContent = message;
    note.classList.toggle("warn", warn);
  };
  const announce = () => window.dispatchEvent(new CustomEvent("tide:sources-changed"));

  function textButton(label: string, run: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "text-button";
    button.textContent = label;
    button.addEventListener("click", run);
    return button;
  }

  const stopPoll = () => {
    if (pollTimer) window.clearInterval(pollTimer);
    pollTimer = 0;
    pollKey = "";
    pollSource = "";
  };

  const showQr = (source: string, key: string, image: string) => {
    stopPoll();
    pollSource = source;
    pollKey = key;
    qrImage.src = image.startsWith("data:") ? image : `data:image/png;base64,${image}`;
    qrText.textContent = "用手机 QQ 扫一扫登录；二维码两分钟内有效。";
    qrBox.hidden = false;
    pollTimer = window.setInterval(() => void poll(), 2500);
  };

  const poll = async () => {
    if (disposed || !pollKey) return;
    const key = pollKey;
    try {
      const reply = await window.tide.checkSourceQr(pollSource, key);
      if (disposed || key !== pollKey) return;
      if (!reply.ok) { say(reply.message, true); stopPoll(); return; }
      if (reply.state === "ok") { stopPoll(); qrBox.hidden = true; say("登录成功，可以开始搜索了"); announce(); await refresh(); return; }
      if (reply.state === "scanned") { qrText.textContent = "已扫码，请在手机上确认登录。"; return; }
      if (reply.state === "expired") { say("二维码已过期，重新点一次扫码登录", true); stopPoll(); qrBox.hidden = true; }
    } catch { say("登录状态查询失败，请重试", true); stopPoll(); }
  };

  const startQr = async (source: string) => {
    try {
      const reply = await window.tide.startSourceQr(source);
      if (disposed) return;
      if (!reply.ok) { say(reply.message, true); return; }
      say("请用手机 QQ 扫码");
      showQr(reply.source, reply.key, reply.image);
    } catch { say("二维码获取失败，请改用 Cookie 导入", true); }
  };

  const saveCookie = async (source: string, cookie: string) => {
    try {
      const reply = await window.tide.saveSourceCookie(source, cookie);
      if (disposed) return;
      if (reply.ok) { say("Cookie 已保存"); announce(); await refresh(); } else say(reply.message, true);
    } catch { say("Cookie 保存失败", true); }
  };

  const logout = async (source: string) => {
    try {
      const reply = await window.tide.logoutSource(source);
      if (disposed) return;
      if (reply.ok) { say("已退出该音源"); announce(); await refresh(); } else say(reply.message, true);
    } catch { say("退出登录失败", true); }
  };

  const rowOf = (row: SourceStatusInfo): HTMLLIElement => {
    const item = document.createElement("li");
    item.className = "source-row";
    const head = document.createElement("div");
    head.className = "source-head";
    const name = document.createElement("strong");
    name.textContent = row.name;
    const badge = document.createElement("span");
    badge.className = "source-badge";
    badge.textContent = row.kind === "custom" ? "自定义" : "内置";
    const state = document.createElement("span");
    state.className = "source-state";
    state.textContent = row.loggedIn ? `已登录${row.nickname ? " · " + row.nickname : ""}` : row.requiresLogin ? "未登录" : "免登录";
    head.append(name, badge, state);
    item.append(head);
    if (row.hint) {
      const hint = document.createElement("p");
      hint.className = "library-note";
      hint.textContent = row.hint;
      item.append(hint);
    }
    if (row.id === "netease") return item;

    const actions = document.createElement("div");
    actions.className = "library-actions";
    if (row.id === "tx") actions.append(textButton("扫码登录", () => void startQr(row.id)));
    const cookieBox = document.createElement("div");
    cookieBox.className = "source-cookie";
    cookieBox.hidden = true;
    const cookieInput = document.createElement("textarea");
    cookieInput.className = "key-input source-json";
    cookieInput.rows = 3;
    cookieInput.spellcheck = false;
    cookieInput.setAttribute("aria-label", `${row.name} Cookie`);
    cookieInput.placeholder = COOKIE_HINT[row.id] ?? "粘贴浏览器里的 Cookie";
    const cookieSave = textButton("保存 Cookie", () => void saveCookie(row.id, cookieInput.value.trim()));
    const cookieCancel = textButton("收起", () => { cookieBox.hidden = true; });
    cookieBox.append(cookieInput, cookieSave, cookieCancel);
    actions.append(textButton(row.loggedIn ? "重新导入 Cookie" : "粘贴 Cookie", () => { cookieBox.hidden = !cookieBox.hidden; }));
    if (row.loggedIn) actions.append(textButton("退出登录", () => void logout(row.id)));
    item.append(actions, cookieBox);
    return item;
  };

  const render = (rows: SourceStatusInfo[]) => {
    list.replaceChildren(...rows.map(rowOf));
    say(`共 ${rows.length} 个音源 · 播放地址由第三方提供，失效请更换音源`);
  };

  const refresh = async () => {
    try {
      const reply = await window.tide.sources();
      if (disposed) return;
      if (!reply.ok) { say(reply.message, true); return; }
      render(reply.sources);
    } catch { say("音源状态读取失败，稍后重试", true); }
  };

  const paintCustom = (manifests: CustomSourceEntry[]) => {
    if (!manifests.length) {
      const empty = document.createElement("li");
      empty.className = "library-note";
      empty.textContent = "还没有自定义音源。";
      customList.replaceChildren(empty);
      return;
    }
    customList.replaceChildren(...manifests.map((manifest) => {
      const item = document.createElement("li");
      item.className = "source-row";
      const head = document.createElement("div");
      head.className = "source-head";
      const name = document.createElement("strong");
      name.textContent = manifest.name;
      const kind = document.createElement("span");
      kind.className = "source-state";
      kind.textContent = `${manifest.transport === "meting" ? "Meting" : "HTTP"} · ${manifest.id}`;
      head.append(name, kind);
      const actions = document.createElement("div");
      actions.className = "library-actions";
      actions.append(textButton("删除", () => void removeCustom(manifest.id)));
      item.append(head, actions);
      return item;
    }));
  };

  const loadCustom = async () => {
    try {
      const reply = await window.tide.customSources();
      if (disposed) return;
      if (reply.ok) paintCustom(reply.manifests);
    } catch { /* 自定义列表失败不阻塞内置音源 */ }
  };

  const addCustom = async () => {
    const raw = customInput.value.trim();
    if (!raw) { say("先把音源 JSON 粘进来", true); return; }
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { say("不是合法的 JSON", true); return; }
    try {
      const reply = await window.tide.addCustomSource(parsed);
      if (disposed) return;
      if (reply.ok) { customInput.value = ""; say(`已添加音源 ${reply.manifest.name}`); announce(); await Promise.all([refresh(), loadCustom()]); }
      else say(reply.message, true);
    } catch { say("音源导入失败", true); }
  };

  const removeCustom = async (id: string) => {
    try {
      const reply = await window.tide.removeCustomSource(id);
      if (disposed) return;
      if (reply.ok) { say("音源已删除"); announce(); await Promise.all([refresh(), loadCustom()]); } else say(reply.message, true);
    } catch { say("删除失败", true); }
  };

  const fillTemplate = async () => {
    try {
      const reply = await window.tide.customSourceTemplate();
      if (disposed) return;
      if (reply.ok) customInput.value = JSON.stringify(reply.manifest, null, 2);
      else say(reply.message, true);
    } catch { say("模板读取失败", true); }
  };

  void refresh();
  void loadCustom();

  return {
    element: panel,
    destroy() {
      disposed = true;
      stopPoll();
    },
  };
}
