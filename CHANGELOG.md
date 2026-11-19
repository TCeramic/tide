# 1.4.2

- 播放栏进度条恢复原来的样式：点阵主题是点阵粒子进度条，Lens 是原来的滑杆；胶囊布局不变。

# 1.4.1 · 胶囊播放栏

- 播放栏改为胶囊样式：左边是大号播放键，中间是歌名和进度条（两端显示时间），右边是喜欢和播放模式。上一首、下一首、音量、歌词、队列放在鼠标移到播放栏时才出现的小工具条里。
- 流动背景恢复：封面取色的流动渐变照常运动，只去掉了暗色曲线、背景照片和点阵斑块。
- 迷你播放器和全屏两个按钮移到右上角，在窗口最小化按钮旁边。

# 1.4.0 · 夜航期刊

- 全新视觉「夜航期刊」，点阵与 Lens 两种主题共用一套骨架：点阵是哑光实心面板，Lens 是透出封面色光的玻璃。浅色模式改为真正的纸白底色加深色文字（Lens 浅色以前其实是深蓝壁纸）。
- 背景只保留一层由当前封面取色的柔光，外加很淡的点阵纹理；去掉了半调大球、轨道线、飘带、暗色曲线，以及首页和播放页的 TIDE 大字。
- 封面默认显示原图，像素点阵封面改为设置里的可选项。
- 首页：期刊刊头（期号、日期、换一批）；今日潮汐的 8 首歌直接列在第一屏，点任意一首即可从那首开始播放；「继续聆听」和「你的歌单」改为封面网格。
- 导航岛常驻显示文字标签；歌曲行去掉单独的播放按钮（悬停时封面变成播放键），喜欢、收藏、更多按钮悬停才出现。
- 歌手页头像、名字、简介对齐在一条线上，标签栏改为下划线样式；搜索标题改为无衬线，结果改为网格。
- 播放页：去掉波浪装饰；歌名与歌词默认无衬线；当前歌词停在约 40% 高度，上下渐隐；浅色模式下歌词为深色。
- 所有页面底部为播放栏留出空白，不再被遮挡。

# UI update · 原版 Lens / Lattice

- 将两种设置外壳改为 MIT 上游原版运行时：透镜折射与弹性，点阵 GPU 点集与交互。
- 直接引入 70 份原版源码与完整展示，保留版权许可和 Git blob 校验清单。
- 设置使用原版胶囊 / 点阵标签，点阵播放进度与音量使用原版滑杆。
- 保留业务布局、歌词深色底板和原有播放器功能；补跨平台权限测试及白色峰值歌词对比度验证。

# 1.3.0 · 歌手页

- 歌手页重做：圆形头像、衬线大名字、别名、单曲 / 专辑数量与简介（可展开）；分「热门 / 全部单曲 / 专辑」三栏。全部单曲按热度每页 100 首、可继续加载（以前只显示 30 首），专辑以封面网格展示并可直接打开。
- 搜索结果：歌手为圆形头像网格，专辑为封面网格；搜索标题改用衬线字。
- 歌曲列表新增专辑与时长两列；歌单 / 专辑 / 歌手页头部以封面的模糊光晕做背景。
- 测试：桌面截图回归脚本跟上新首页、歌词内容选择与粒子潮舞台。

# 1.2.2 · 记住播放队列

- 关闭软件后重启会恢复关闭前的播放队列、当前歌曲、播放进度和播放模式（暂停状态）；按播放从上次的位置继续。队列变化后约 1 秒内写入，播放中每 10 秒记一次进度，正常退出时立即保存。

# 1.2.1 · 更快、更稳

- 速度：登录状态缓存 60 秒并在启动时预热，喜欢列表缓存 5 分钟且与列表并行加载；歌单详情缓存 3 分钟，首页 8.7 秒 → 约 2.3 秒，翻页约 0.05 秒；今日潮汐改用喜欢 ID 列表做种子，不再下载喜欢歌单。
- 纯音乐：没有歌词或只有「纯音乐，请欣赏」时，舞台改用 LumiSynth 原生的纯音乐编排（商籁的五线谱、凝彩的间奏镜头），不再把占位句当歌词排版。
- 主题 / 明暗切换的扩散波纹缩短到 0.62–0.76 秒，预览等待缩短。
- 后台：窗口隐藏或最小化时健康检查改为 20 秒一次；粒子潮舞台随窗口隐藏停止绘制。
- 修复：搜索分类与音源按钮不再重叠；关闭对话框位于最上层并保持清晰可读。
- 启动动画重做：点阵潮水涌来，浪峰的点升起组成标志，涟漪扩散，扫描线点亮 TIDE，标语浮现。
- 安卓 0.5.1：同样的纯音乐舞台与粒子潮后台优化。

# 1.2.0 · 夜航

- 新界面「夜航」：首页改为今日潮汐期刊式首屏（期号日期、衬线大标题、首曲封面），下面是编号的「继续聆听」和「你的歌单」；不再堆叠玻璃卡片。左上角导航浮岛带新的点阵浪花标志，音源选择收进搜索框，播放栏浏览时常驻、播放页自动隐藏。
- 歌单、搜索、足迹列表直接排在背景上，编号行、衬线标题、强调色「开始播放」。
- 启动动画（MotionHarness 制作）：点阵汇聚成浪花标志、点亮 TIDE；启动不再闪出主题切换过渡。
- 舞台：「像素信号」重做为 LED 点阵信号屏；新增「粒子潮」（封面点阵向歌词散开，底部点阵潮随低频起伏）。
- 歌词内容支持原文 / 音译 / 翻译的全部 7 种组合（桌面与手机）。
- 修复：新网易云接口播放地址需要签名密钥，现在启动时初始化，取不到时自动退回旧接口。
- 安卓 0.5.0：首页去掉玻璃卡片改为分隔线排版，衬线标题，强调色随外壳；歌词 7 种组合；新增粒子潮舞台。

# 1.1.7 · 网易云线路与续播

- 网易云接口换成仍在维护的 api-enhanced 4.41.1（替换已停更的 NeteaseCloudMusicApi 4.32.0）。
- 本地 API 子进程崩溃后自动重启（0.3s → 15s 退避），上游单个请求出错不再拖垮搜索和播放。
- 今日潮汐改为每天早上 6 点（系统时区）换新一期，开着软件也会在 6 点自动换并推到首页；手动「换一批」和自动生成的结果都会保存，重启后仍是最后那一份。
- 今日潮汐重做选歌：按最近常听、没跳过的歌加两首喜欢的歌做种子，每颗种子的相似歌轮流取，全部是没播过的新歌，同一歌手最多两首；最近 7 天推过的歌先避开，不够时才补回。桌面与安卓同一规则（安卓 0.4.9）。
- 安卓 0.4.8：后台被回收后点播放从保存的位置继续，不再从头播；播放器出错或长时间暂停（>10 分钟，在线链接过期）后恢复时重新取链接并回到原位置；播放中途断流自动重取一次。

# 1.1.6 · 音源与安卓后台

- 桌面与安卓都能在搜索框旁切换音源：网易云音乐、QQ 音乐、酷我音乐、酷狗音乐，还能加自定义音源。第三方音源只有单曲，歌手 / 专辑 / 歌词分类会禁用。
- QQ 音乐播放需要登录：桌面在「设置 → 音源」扫码或粘贴 Cookie；安卓在同一处粘贴 `y.qq.com` 的 Cookie（必须含 `qm_keyst`）。酷我与酷狗免登录可用，粘贴 Cookie 能提高可用性。
- 设置新增「音源」页：登录状态、二维码、Cookie 导入与退出，自定义音源支持 Meting 兼容接口或自己的 HTTP 端点，模板可一键填入。
- 收藏、队列、歌单、历史沿用原样。第三方曲目 id 带 `tx:` / `kw:` / `kg:` 前缀，播放地址在点击时才换取，拿不到时给提示而不是静默失败。
- 安卓后台：播放服务改为 `START_STICKY`，进程被系统回收后按保存的队列和位置恢复；播放中被杀回来继续播，暂停中被杀保持暂停。首页与播放页显示「上次停在 xx:xx · 点播放继续」。
- 第三方封面不再被 CSP 拦下；第三方拿不到播放地址时会说明原因（需要登录 / 暂无版权），不再统一说成「登录已过期」。
- 安卓版本 0.4.7，桌面版本 1.1.6。

Third-party sources (QQ / Kuwo / Kugou) sit next to the search box on desktop and Android, with a settings page for login, cookies and custom manifests. Android playback now survives being killed in the background: the service restarts sticky and resumes the saved queue and position.

# 更新记录 / Changelog

## 0.9.1

- 底栏运输键列宽固定，进度和标题不再把按钮挤走。列表、继续播放和底栏使用专辑封面，失败时是波浪占位，不再用歌名首字。
- 逐字歌词按测宽做字内扫过，一帧合并一次绘制。没有逐字时间的行整行高亮，不假装扫过。
- 播放模式增加「顺序」：当前列表播完再按相似歌曲续上。「随机」仍在剩余不多时续上。
- 应用图标从波浪原图重新裁出透明圆角，角落不再留色块。Windows 系统标题栏颜色跟随透镜或点阵外壳。
- 登录和设置在空闲时完全移出画面，悬停、聚焦或打开时再回来。
- 主页只留继续播放、歌单、今日潮汐、每日推荐、本地和证明树，卡片贴在左上，下面留出舞台。单击选中，双击或「开始播放」才开播。已登录时右上角用头像。播放钮松手回弹；唱片预设只在播放时转动。
- 字体可选预设、手写字体族或导入字体文件。热键输入框显示已绑定的组合。
- 性能档流畅 / 均衡 / 炫酷会改 WebGL、点阵密度、模糊和桌面歌词远光，并写入外观设置。
- 桌面歌词改为单行沉浸：字内水平扫过、外发光、波形只在字后。可选双行译文和长句横滚。主进程计算进度，覆盖层不解析逐字歌词。开启后的子菜单可以改横列或竖列、字内扫过、动效强度、锁定、透明度、背景和显隐，并与设置页同一组开关。登录和设置在收起时完全离开画面。
- 证明树选用 Lattice 的 ProofTree（Three.js，MIT）。流畅档退回列表。
- 健康检查版本为 `0.9.1`。

The dock keeps its controls put. Covers replace title initials. Word lyrics sweep inside the glyph. Sequential play finishes the list, then continues from similar songs. The icon is a transparent rounded wave. Login and settings slide fully away. Home is the common cards, and a click does not start playback. Fonts, filled hotkeys, and performance tiers persist. Desktop lyrics are one immersive line with an in-glyph sweep; the overlay does not parse word timings. The submenu can switch that line to a vertical column and matches the settings for sweep, motion, lock, opacity, and backdrop. The proof tree is Lattice's ProofTree. Health is `0.9.1`.

## 0.9.0

- 窗口外壳改成透镜（Lens）的玻璃、液体和光。侧栏、免责声明和底栏是玻璃透镜：定向高光、液体舞台、播放时的光。控件松手用弹簧回弹。减弱动态时停住，减弱透明度时改成不透明面板。
- WebGL2 液体折射是可选的。上下文失败、系统要求减弱动态，或连续多帧过慢时，画布会拆掉，CSS 洗色继续工作。半分辨率、低功耗，避免在 Windows 上拖住界面。
- 点阵只做可选的播放环境层，默认关闭。开关在「设置」里，并写入 `settings.json`，随 `appearance.read` / `appearance.write` 走。外壳仍默认是透镜；点阵外壳只改标题条和底栏。序曲（Overture）没有进入这个版本。
- 图标统一为 Lucide（与 lucide-react 同一套：Play、Pause、SkipBack、SkipForward、Volume2、Heart、Search、Settings、List、ListMusic 等）。描边都是 1.75，尺寸只有 16、18、22。壳层是 DOM，所以用 vanilla `lucide` 包，没有把界面改写成 React。
- 0.8.3 的播放、队列、喜欢、双语歌词、桌面歌词、热键和媒体键、本地 API `:39271`、指令总线 `:39272`、主题 tide / dusk 保持不变。点阵开关写入 `settings.json`，并随 `appearance.read` / `appearance.write` 走指令总线。
- 歌词列加了局部暗底，次级字在最亮的液体高光和点阵上仍达到 WCAG 4.5。
- 冷启动是卡片主页。播放或打开正在播放才进入歌词舞台。逐字歌词走 `/lyric/new`，没有 yrc 时回到 LRC。未登录也可以用本地曲目和主页。
- 视觉预设（潮汐默认、封面晕影、唱片、星尘、留白）、性能档和外壳（透镜 / 点阵）写在外观设置里。
- 玻璃和弹簧的想法改编自 [design-systems](https://github.com/ruiqichenbiec/design-systems) 的 Lens（Copyright (c) 2026 DayDreamInAReverie，MIT，已不再维护）。这里是潮汐自己的表面和着色器，没有整仓复制。
- 健康检查版本为 `0.9.0`。

The shell is Lens glass: liquid stage, directional light, spring controls. WebGL2 refraction is optional and falls back to CSS. Lattice is an optional playback layer, off by default, and is not the shell. Overture is not included. Icons are the Lucide set at one stroke width. Playback behavior from 0.8.3 is unchanged. Health is `0.9.0`.

## 0.8.3

- 底栏上一首、播放/暂停、下一首和音量改成看得见的图标按钮。底栏不再显示「本地 API」。
- 歌词默认原文和翻译叠在一起。还可以只看原文、只看翻译或罗马音。「偏移量」收进折叠区。
- 喜欢状态读取网易云 `likelist`。列表、队列和当前曲的心形按真实 id 点亮。取消喜欢仍传字符串 `"false"`。
- 「可编程按键」改名为「热键」，放进「设置」。系统媒体键接管开关也在这里。
- 桌面歌词：独立透明置顶窗口，关掉即销毁。解锁可拖，锁定后点击穿透，`Ctrl+Alt+L` 锁定或解锁。可调字号、字色、透明度。当前行高亮。有翻译时双行显示。主窗口最小化时仍刷新。不默认磁吸。
- Windows 图标换成官方深海波浪标，含 256、128、64、48、32、16。小尺寸加粗了高光。
- 健康检查版本为 `0.8.3`。

Bottom-bar icons stay visible. Lyrics default to original plus translation. Liked hearts follow `likelist`. Hotkeys live under Settings. Desktop lyrics are an optional always-on-top overlay. The Windows icon is the official wave mark. Health is `0.8.3`.

## 0.8.2

- 硬件媒体键（下一首、上一首、播放/暂停、停止）在窗口失焦、最小化、以及还没播放过时也会生效。Windows 上除了 `navigator.mediaSession`，还可以接管四个系统媒体键；聚焦窗口只走 `app-command` 这一条 `WM_APPCOMMAND`。
- 「可编程按键」里的「接管系统媒体键」默认打开。关掉后不再用 `globalShortcut` 注册这四个键，Spotify 和浏览器可以继续用它们。Media Session、`WM_APPCOMMAND` 和自定义组合键仍然有效。开关立刻注册或注销。旁边注明「会抢占其他播放器的媒体键」。
- 同一次按键若从另一个来源在约 300 毫秒内再到达，只执行一次。同一个来源连按两次都会执行。
- 「可编程按键」可保存额外组合键（例如 `Ctrl+Alt+Right`，也接受 `F13`–`F24`），给只能发普通按键的罗技 G HUB / Options+。注册失败时退回上一个还能用的组合，并写明原因。
- **Windows 真机验证仍待完成。** 本环境不能按下 `VK_MEDIA_*` 或罗技驱动发出的 `WM_APPCOMMAND`。
- 健康检查版本为 `0.8.2`。

Hardware media keys keep working when the window is unfocused, minimized, or idle. One press runs one action. Custom shortcuts can stand in for drivers that only send ordinary combos. A real Windows machine still has to confirm the keys.

## 0.8.1

- 播放队列可以查看、移除、拖动或上下移动、清空。
- 系统媒体键（播放/暂停、上一首、下一首）和窗口里的 Media Session 走同一套播放命令。Windows 只走 Media Session，其它系统只走全局快捷键，一次按键只触发一次。
- 收藏时读取 `playlist_tracks` 嵌套的 `body.body.code`。502（「歌单内歌曲重复」）提示「已在歌单中」；其它非 200 提示收藏失败。
- 歌词可以在原文、翻译、罗马音之间切换，并按 0.5 秒调整偏移。翻译和罗马音来自 `lyric` 的 `tlyric` 与 `romalrc`。
- 私人 FM 使用 `personal_fm`。不喜欢使用 `fm_trash`，然后从队列拿掉当前这首。
- 音质选择走 `song_url_v1` 的 level（标准、极高、无损、Hi-Res）。选中的档位没有地址时会降到更低档，并写明原因。
- 读取登录状态时调用 `login_refresh`。Cookie 过期会显示「登录已过期，请重新扫码或粘贴 Cookie。」，不会假装仍然登录。
- 健康检查版本为 `0.8.1`。

Queue editing, media keys, lyric variants, personal FM, audio quality, and a visible expired-login prompt.

## 0.8.0

- 点歌单名称只载入曲目，显示已载数量，不自动播放。点能播的一行才从那一首开始。`playlist_track_all` 按 offset 翻页，到空页或大约 2000 首。
- **今日潮汐 · 探索**：听过的来自本地收听日志；没听过的来自 `simi_song`。相似歌曲不足 8 首时，`recommend_songs` 只补剩余名额。私人雷达不进入这张列表。相似歌曲失败时有说明。列表不自动播放。
- 播放模式：顺序、列表循环（默认）、单曲循环、随机。`playback.mode` 不需要 allow。
- 探索打开时，队列剩余不多于 3 首就用当前和最近几首调用 `simi_song` 追加。关掉就停止。失败有提示。不把每日推荐整表接上。
- 底栏上一首、播放 / 暂停、下一首、音量改为图标，`aria-label` 为中文。列表循环、随机、探索留在同一条栏上。
- 歌词层拉取 `lyric`，显示全文，当前句随进度变化。没有歌词不会把窗口弄崩。换曲后旧歌词不会套到新曲上。
- 搜索四个页签：单曲、歌手、专辑、歌词（类型 1 / 100 / 10 / 1006）。点歌手或专辑打开另一张列表，可以返回。歌词页签的结果是可播歌曲。
- 歌曲行菜单：播放、下一首播放、喜欢、收藏到…、分享链接。播放和喜欢有行内图标。未登录或失败会写明原因。喜欢用 `like`，收藏用 `playlist_tracks`。
- 窗口里可以展开「指令总线」。底栏「本地 API · 端口」默认隐藏。
- 取消喜欢传给 `like` 的是字符串 `"false"`。`playlist_tracks` 返回 502（已经在歌单里）时提示「已在歌单中」。
- 健康检查版本为 `0.8.0`。NeteaseCloudMusicApi 仍是 `4.32.0`。要求 Node.js `>=22`。

Playlists load without autoplay. 今日潮汐 · 探索 and queue continuation use `simi_song`. Search, lyrics, track menus, icon transport, and a discoverable command bus land in this revision. Health is `0.8.0`.

## 0.7.0

- 两套主题：`tide`（青夜，默认）和 `dusk`（暖夜）。只改现有 `#stage`、`#lyrics`、`#chrome` 的颜色和洗色。
- `motion` 从 0 到 1，控制同一条洗色相位。0 停住，1 是完整摆动。`stageLevel` 仍是洗色不透明度，`chromeVisible` 仍是控件显隐。
- `appearance.read` / `appearance.write` 覆盖主题和动效。写盘仍要请求里的 `allow`，或 `userData/bus-allow.json`。未知主题返回参数错误，不会落盘。
- `settings.json` 增加 `theme` 和 `motion`。旧文件缺这两个字段时按 `tide` 和 `1` 打开，外观与上一版相同。文件里仍然没有 Cookie。
- `npm run dist` 用 electron-builder 打 Windows x64 zip（`Tide.exe`）。`npm run dist:setup` 打 NSIS 安装包，需要 Windows 或 Wine。
- 健康检查版本为 `0.7.0`。NeteaseCloudMusicApi 仍是 `4.32.0`。

Two themes, `tide` and `dusk`, recolor the existing layers. `motion` scales the existing wash phase. Appearance writes stay behind the command-bus allow list. `npm run dist` builds a Windows x64 zip.

## 0.6.0

- 本机指令总线：`127.0.0.1:39272` 的 `POST /command`，令牌在 `userData/bus-token`。`GET /health` 不需要令牌。
- WebSocket `/events` 推送播放和会话状态。响应、推送和日志里不出现 Cookie。
- 播放、设置读取、歌库只读（搜索、歌单、每日推荐、私人雷达、今日潮汐、会话）走已有主进程和 API 子进程。
- `settings.write`、`appearance.write`、`session.logout`、`session.clearCookie`、`playlist.organize` 默认拒绝。允许后的 `playlist.organize` 返回 `unsupported`。
- `playback.volume` 只改当前音量，不写 `settings.json`。
- `appearance.write` 可以隐藏控件层，并调整洗色强度。

Loopback command bus for playback and library reads. Dangerous writes require an explicit allow. Playlist edits are unsupported.

## 0.5.0

- **今日潮汐** 用 `userData/listen-log.json` 的播放和跳过记录排序，不调用网易云推荐接口。
- 不足 5 首不同播放时，用已登录账号的喜欢歌单补足。优先 `specialType === 5`，其次「昵称喜欢的音乐」或「我喜欢的音乐」。
- **查看今日潮汐** 只列出曲目。点能播的行才会排队播放。没有收藏按钮。
- 未登录时空列表仍提示登录后再补。已登录但没匹配到时，不再提示去登录。

今日潮汐 ranks the local listen log. A thin log can be filled from the personal liked playlist.

## 0.4.0

- 已登录歌单载入同一条播放队列，从第一首能播的开始，结束后自动下一首。
- **每日推荐** 使用 `recommend_songs`。**私人雷达** 使用官方日推歌单名，再取曲目。
- 音量写入 `userData/settings.json`。文件里没有 Cookie。

Playlists, daily recommendations, and 私人雷达 share the playback queue. Volume is saved locally.

## 0.3.0

- 搜索结果可以点播放。能播的行进入队列；没有地址的行是灰色的，不能选。
- 暂停、继续、拖动进度、音量、上一首、下一首。
- 歌曲地址只接受 `http` / `https`。Cookie 不进入播放快照，也不交给页面。

Search plays real audio. Unplayable rows stay disabled.

## 0.2.0

- 扫码或粘贴带 `MUSIC_U` 的 Cookie 登录。Cookie 只写在 `userData/netease.cookie`。
- 登录后列出歌单。退出登录会删除 Cookie。失效的 Cookie 会提示重新登录。
- NeteaseCloudMusicApi 钉在 `4.32.0`，只从 `src/api` 调用，不挂出它的全部路由。

QR or cookie login. The cookie stays in userData and never reaches the renderer.

## 0.1.0

- Electron 窗口，`#stage` / `#lyrics` / `#chrome` 三层。
- 播放状态机，以及只监听 `127.0.0.1` 的 API 子进程。`GET /health` 报告版本。

Electron window, playback state machine, and a loopback API child.
