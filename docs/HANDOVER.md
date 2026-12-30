# dsh-gemini-image 交接文档

- 更新日期：2026-12-27（补记未发布工作树改动；0.3.1 已发布事实仍为 2026-12-24）
- 当前版本：**0.3.1**（2026-12-21 发布准备，2026-12-22 更新，2026-12-24 最终验收通过并签收；`package.json` 的 `version` 与 `dsh.version` 已同步为 0.3.1。**2026-12-24 01:47:28 +0800 已发布**：npm `latest = 0.3.1`（最终状态），发布账号 `baijinjinjin`；GitHub `main` 发布提交 `d2e97477cb0c30fd810673f33fed8900f7f6930f`（`d2e9747`），tag `v0.3.1` 已推送并指向该提交，[GitHub Release](https://github.com/baijinjinjin/dsh-gemini-image/releases/tag/v0.3.1) 已创建；发布后文档状态回填为后续独立提交）
- 未发布工作树改动（2026-12-27）：生图小会话保留下拉三种标注（可生图 / 可生图（缺凭据）/ 非生图），但它们只是 provider 级提示，不是模型真实能力证明；客户端发送路径已移除按 `imageCapable` / `hasKey` 的预检拦截，目录内任意模型均可手动选择并真实 `POST /generations`，已保存选择无条件优先并恢复。服务端本次未改，仍仅接受 `google-generative-ai`，其它协议返回 `400 unsupported_provider`，缺凭据 `missing_credential`、未知 provider `unknown_provider`。这些改动仅在未提交工作树，未改版本号、未提交、未打 tag、未推送、未发布；已发布的 0.3.1（`d2e9747` / `v0.3.1` / npm `0.3.1`）不含这些行为。工作树 `node selftest.mjs` 130 PASS / 0 FAIL，`git diff --check` exit 0。
- 仓库：<https://github.com/baijinjinjin/dsh-gemini-image>
- npm：<https://www.npmjs.com/package/dsh-gemini-image>
- 插件 id：`dsh-gemini-image`；界面名：**图片直显** / Inline Images
- 支持环境：DSH `^0.3.0-0`（整个 DSH 0.3.0 版本线，含 `0.3.0-alpha.1`、`0.3.0-rc.1`–`-rc.4` 与 `0.3.x` 正式版；DSH 自身声明 Node 要求，例如 0.3.0-rc.4 要求 `^24.22.3 || >=26.13.1`，桌面端打包 Node 24.22.3）；插件 `engines.node` 为 `^22.19.0 || >=24.0.0`；Web 端（设置卡与右侧栏 tab 只在 Web 注册）
- 已验证环境：DSH **0.3.0-alpha.1**（隔离 Web 宿主加载、API mount、客户端资源加载与接口冒烟）、**0.3.0-rc.4**（安装包源码核对、离线 selftest 116 PASS、隔离宿主 V-R4/V-R5/V-R7 与 tarball 干净安装实测），以及**正式桌面宿主**（2026-12-24 最终验收通过并签收：重启后 pid 2728，监听 62375/8326、旧 49797 已关闭；`plugin_manager` active、入口 symlink 指向工作树、版本 0.3.1 兼容 `^0.3.0-0`；已登录正式 UI 真实侧栏生图成功，模型下拉 `google · Nano Banana 2 Lite · 可生图`，记录 `gen-my0dgrcd-bd213c`、JPEG 240290 B，详见 `docs/RELEASE-CHECKLIST.md` §3）；开发/自测 Node v22.23.2，Windows

> 本文档面向接手开发者，覆盖：现状、架构、机制、配置、路由与安全、开发调试、发布流程、版本历史、已知限制、排查手册、文档索引。`docs/` 不在 npm 包内（`files` 白名单之外），请从仓库阅读。

---

## 1. 现状速览

| 项 | 状态 |
| --- | --- |
| 未发布工作树改动（2026-12-27） | 模型下拉三种标注仅作 provider 级提示，不是模型真实能力证明；`client.js` 已移除发送路径按 `imageCapable` / `hasKey` 的预检拦截（同时删除已不用的 `sideNoImageModel` / `sideNoCredential` 文案键），目录内任意模型可手动选择并真实 `POST /generations`；已保存选择（localStorage）无条件优先并恢复。服务端未改，仍只接受 `google-generative-ai`，其它协议真实请求返回 `400 unsupported_provider`（缺凭据 `missing_credential`、未知 provider `unknown_provider`）。改动仅在未提交工作树，未改版本号、未提交、未打 tag、未推送、未发布，不包含在上方已发布的 0.3.1 中；工作树 `node selftest.mjs` 为 130 PASS / 0 FAIL，`git diff --check` exit 0 |
| npm | `dsh-gemini-image@0.3.1` **已发布**，`dist-tags.latest = 0.3.1`（最终状态）；发布时间北京时间 2026-12-24 01:47:28 +0800（registry `2026-12-23T17:47:28.008Z`），发布账号 `baijinjinjin`；tarball 下载 83987 B、13 个文件、unpackedSize 297654，shasum `97fe9d12985487430141bfcd86be50a821f9c41e`，integrity `sha512-E5gt2PismySXriTfAtAvXw4H7YMFrpFWY5bNULaoHP8n/2OoXQaAHLx4KTfJrjhwIv8mMW+sPELxQfm2VHTewQ==`；核对 `engines.dsh`/peer `^0.3.0-0`、`engines.node` `^22.19.0 || >=24.0.0`，无 `dependencies`/`scripts` 字段 |
| GitHub | `main` 发布提交 `d2e97477cb0c30fd810673f33fed8900f7f6930f`（短 `d2e9747`，提交时间 2026-12-24T01:36:26+08:00，subject `release: v0.3.1 for DSH 0.3.0 line`）已推送 `origin main`；注释 tag `v0.3.1` 已创建并推送，指向该提交（不回写、不改指向）；[GitHub Release v0.3.1](https://github.com/baijinjinjin/dsh-gemini-image/releases/tag/v0.3.1) 已创建，非草稿、非预发布。**发布后文档状态回填是后续独立提交**，不包含在发布提交内 |
| 插件市场 | 收录 PR https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/22649 已合并；版本由市场 cron（UTC 02:23 = 北京 10:23）自动从 npm 抓取，无需再提 PR；条目文案仍是 0.2.x 收录时的旧描述（未含 0.3.0 生图侧栏），本地镜像 `docs/awesome-dsh-plugin/...yml` 不改 |
| 本机安装 | `~/.dsh/plugins/dsh-gemini-image`，通过 profile `desktop` 的 `package.json` 依赖 `link:` 安装、并在 `dsh.profile.bundles` 中登记 |
| 测试 | `node selftest.mjs` **116 PASS / 0 FAIL**（2026-12-24 最终验收复跑；2026-12-22 工作树；0.3.0-rc.4 适配后 114 项，规则保存修复新增 2 项 H-7 回归断言；版本范围放宽后把断言标签/期望改为 `^0.3.0-0`）；离线 11 条检查全部 exit 0，`npm pack` 13 个文件 83987 B |
| 真实验收 | **2026-12-24 最终验收通过并已签收**（V-R1–V-R8，判定、限定与证据见 `docs/RELEASE-CHECKLIST.md` §3）：正式 desktop 于 2026-12-23 23:54:37 +0800 重启为 pid 2728，监听 62375/8326，旧 49797 已关闭；已登录正式 UI 真实侧栏生图成功，记录 `gen-my0dgrcd-bd213c`（status ok、provider google、model gemini-3.1-flash-lite-image、durationMs 5591、JPEG 240290 B、sha256 `271be9cf…`），`~/.dsh/plugin-data` 新增记录文件 `fe19f285….json`，「用作输入」出现输入 chip 移除按钮；证据目录 `.tmp/final-acceptance-20261224`（未跟踪、勿入库） |
| 当前工作树 | 0.3.1 的 DSH 0.3.0 版本线（`^0.3.0-0`）适配已随发布提交 `d2e9747` 发布（npm `latest = 0.3.1`）。本文件 `docs/HANDOVER.md`、`docs/RELEASE-0.3.1.md`、`docs/RELEASE-CHECKLIST.md` 的发布后状态回填是**后续独立文档提交**；`docs/` 均**不在 npm 包内**。最终验收已通过签收（见 `docs/RELEASE-CHECKLIST.md`）。`.tmp/` 未跟踪、未忽略，约 793 MB 含敏感文件；禁止 `git add -A`，后续文档提交只显式暂存目标文档 |

> **2026-12-24 最终验收（通过并签收）**：离线 11 条 exit 0，selftest 116 PASS / 0 FAIL，npm pack 13 文件 83987 B。判定与限定：V-R3 通过（实现审计 + 离线断言；正式已登录会话的跨源请求未单独重放，同源真实写请求成功，不表述为正式跨源 403 实测）；V-R6 正式已测模型为 Nano Banana 2 Lite，Nano Banana 2（`google/gemini-3.1-flash-image`，`gen-mxzuxwlf-360c77`，189964 B，1408x768）为之前隔离实测；V-R8 通过，若上游发 `[DONE]` 真实 SDK 会报 `Unexpected token 'D'` 且不消费后续帧——已知非阻塞兼容边界，非本轮真实 Gemini 路径，未改源码；V-R4 设置页复用同工作树隔离全量 CRUD 证据，V-R5 为正式侧栏 UIA 渲染，V-R7 历史面板正式显示会话图片 2。0.3.1 已于北京时间 2026-12-24 01:47:28 +0800 发布（npm `latest = 0.3.1`；GitHub `main` 发布提交 `d2e9747`、tag `v0.3.1`、GitHub Release 已创建）；发布后文档状态回填为后续独立提交；`.tmp/` 为未跟踪草稿（约 793 MB，含敏感文件，禁止 `git add -A`）。详见 `docs/RELEASE-CHECKLIST.md`。

> 修改宿主代码后**必须重启 DSH**（插件为静态装载）；改客户端界面后刷新浏览器页面（Ctrl+R）。HMR 不重载本插件。

---

## 2. 环境与依赖约束

### 2.1 版本范围

`package.json`：

```json
"engines": { "node": "^22.19.0 || >=24.0.0", "dsh": "^0.3.0-0" },
"peerDependencies": { "@deepseek-ai/dsh": "^0.3.0-0" }
```

- `engines.dsh` 与 `peerDependencies` 统一为 `^0.3.0-0`（2026-12-22 从 `^0.3.0-rc.4` 放宽；等价 `>=0.3.0-0 <0.4.0-0`，覆盖 `0.3.0-alpha.1`、`0.3.0-rc.1`–`-rc.4`、`0.3.0` 及 `0.3.x` 正式版，拒绝 DSH 0.2.x 与 0.4.x）：本工作树使用 DSH 0.3.0 版本线的 WebRoute `auth: 'required'`（rc.4 已移除 `connection.requestRejection`）与宿主 React 运行时（React 19，禁止 legacy element 伪造）；旧的 `>=0.2.2-0 <0.3.0-0` 不再适用。0.3.0-alpha.1 与 rc.4 均做过隔离宿主实测；rc.1–rc.3 未各自独立起宿主。
- 版本策略（2026-12-21 发布准备，2026-12-22 放宽范围）：`package.json` 的 `version` 与 `dsh.version` 同步为 **0.3.1**；npm 上 0.3.0 仍只支持旧宿主（`>=0.2.2-0 <0.3.0-0`），0.3.1 是面向新宿主版本线的适配，已于北京时间 2026-12-24 01:47:28 +0800 发布（npm `latest = 0.3.1`，发布提交 `d2e9747`、tag `v0.3.1`），供 DSH 0.3.0 版本线用户安装。
- 升级/适配核对：先按 `dsh-doc` 的 upgrading 指南逐版本核对，再按本插件实际用到的接口面回归；真实宿主验收矩阵见 `docs/RELEASE-CHECKLIST.md` §3 与 `docs/UPGRADE-0.3.0.md` §5.2，禁止用离线 selftest 代替真实宿主验证。

### 2.2 本机路径（参考）

| 对象 | 路径 |
| --- | --- |
| 插件源码 | `C:\Users\Administrator\.dsh\plugins\dsh-gemini-image`（工作目录的软链目标） |
| DSH 安装 | `D:\DSH\DSHharness\`（`resources/app.asar`，0.3.0-rc.4） |
| 客户端/宿主源码参考 | `D:\DSH\DSHharness\resources\app.asar\dsh\node_modules\@deepseek-ai\`（只读） |
| 解包 asar 工具 | `D:\tmp\asarex\read2.cjs`（读单文件）、`search_asar.cjs` |
| 临时验证 home | `C:\Users\Administrator\.dsh-t7`（**非真实 home**，勿污染） |
| 日志 | `C:\Users\Administrator\.dsh\logs\dsh-gemini-image.log`（2MB 轮转） |
| 本会话草稿脚本 | `D:\DSH\DSH111\.dsh\sessions\20261211-160646-session\`（`_*.mjs`、`.tmp/`） |

> `~/.dsh/.credentials.yaml` 受凭据围栏保护，**任何工具都读不到也不应尝试绕过**（`rejected: CREDENTIAL_DENIED`）。

---

## 3. 架构总览

插件由 Host 端（Node，`index.js`）与 Client 端（浏览器，`client.js`）组成，通过 `webServer` HTTP 路由通信（同源、全部需鉴权）。

```
index.js (1493 行)          Host 端入口（export name / inject / apply(ctx, config)）
  ├─ 被动直显链：包装 globalThis.fetch
  │    └─ 命中 Gemini/Vertex/OpenAI/Anthropic/自定义规则 → SSE 流边转发边抓 inlineData → 落盘
  │       → 缺 finishReason 时补 STOP 帧 → llm/stream 末尾注入 markdown 引用
  ├─ web API：/plugins/dsh-gemini-image/*（providers / generate-config / generations / session-images / result-image）
  └─ lib/protocols.js  规则匹配 + 各协议图片提取
     lib/generate.js   白名单构造上游请求 + 结果提取
     lib/records.js    生成记录读写（$DSH_HOME/plugin-data/dsh-gemini-image/generations）
client.js (3614 行)         Client 端（window.__ModuleLoader__.load）
  ├─ 设置页 settings.section：自定义 provider 规则编辑器
  ├─ conversation.composer.dock：「生图」pill
  └─ sidebar.right.pane.tab：右侧栏「生图」小会话（ImageSideTab）
     + 共享 CSS 单例（acquireSharedSheet / useSharedSheet）
locale/zh.json, en.json    与 client.js 内置 DICT 对齐（165 键）
selftest.mjs (1371 行)    离线自测（mock ctx / fetch / session / waterfall）
```

### 3.1 关键接口依据（DSH 0.3.0-rc.4 源码）

| 用到的接口 | 位置 / 约定 |
| --- | --- |
| `llm/stream` waterfall | `dsh-llm/lib/typert.host.js:755-757`；签名 `(this: LlmRuntime, options: GenerateOptions, next) => AsyncIterable<StreamChunk>`；必须 `ctx.on('llm/stream', fn, { global: true, prepend: true })`（事件由根 ctx 触发，子 ctx 监听不到） |
| `llm-pi-ai/request-headers` waterfall | `dsh-llm-pi-ai/lib/index.js:3106`；`(request, headers, next)`；`request = { provider, model, baseURL, sessionId, purpose }`；用于写入 `x-deepseek-harness-session-id` |
| 会话 cwd | `ctx.sessions.get(id).header.cwd`（**不是** `session.cwd`） |
| `sidebarRightTabs` / `sidebarRight` | 服务名 `sidebarRightTabs`（注册 tab 定义）与 `sidebarRight`（`openTab(kind)`）；插件延迟获取，服务缺失时静默跳过 |
| `sidebar.right.pane.tab` 槽位 | keyed，按 tab kind 注册 body；body props 带 `sessionId`、`useChat`、`useTabInfo` 等 |
| pi-ai 限制 | `dsh-llm-pi-ai/lib/index.js:174` 对 assistant image 块抛 `UNSUPPORTED_CONTENT`；pi-ai `google-generative-ai.js` 响应解析只处理 `part.text` / `part.functionCall`，**丢弃 `part.inlineData`**；流缺 finishReason 会抛 `Google stream ended without a finish reason`（`google-generative-ai.js:209-211`） |
| `@google/genai` | 走 `globalThis.fetch`（`dist/index.mjs` 单参裸 fetch）；pi-ai 不传 fetcher，因此包装 `globalThis.fetch` 有效 |
| WebRoute 路由鉴权 | `webServer.register({ kind:'prefix', path, auth:'required', handler })`；鉴权由宿主路由层在 handler 之前完成（0.3.0-rc.4 已移除 `connection.requestRejection`）；handler 内只保留同源围栏与 content-type 校验 |
| Client 元素工厂 | 不直接 import React；通过宿主模块装载器 `require('react')` 取 `createElement`，兼容 React 19（legacy `Symbol.for('react.element')` 元素会被拒绝） |
| 附件字节读取 | `ctx.get('sessions').binding(sessionId)` 返回 SessionBinding（含 `session`）；插件经 `binding.session.readAttachment(attachment)` 读取附件字节（返回 `{ ok:true, value:{ attachment, data } }`），不再从 `uiConversation.sessions` 取私有 store |

> 核心接口均已按 0.3.0-rc.4 源码复核（详见 `docs/UPGRADE-0.3.0.md`）；上表旧行号可能随版本漂移，升级后以实际源码为准（见 §7.3）。

---

## 4. 功能与机制

### 4.1 被动直显（默认开启，前端无开关）

目的：模型响应里内联的图片（`inlineData`）本会被 pi-ai 丢弃；插件在 fetch 层把它落成文件，再在回复末尾追加 markdown 引用，让 DSH 聊天里直接显示图片。

链路（`apply(ctx, config)` → `patchedFetch`）：

1. 包装 `globalThis.fetch`（`PATCH_MARK` 防重复；卸载时仅在仍是自己的包装时还原；`ctx.effect(() => dispose)`）。
2. 命中规则：`resolveTarget(url, providers)` —— 先 `unwrapProxy(url)` 解 `/bili/` 本机代理前缀（明文与 URL-encoded 两种），再用 `lib/protocols.js` 的 `matchProvider` 匹配 `when.host` / `when.hostSuffix` / `when.path`（`path` 支持 `/regex/flags` 与裸正则，默认忽略大小写）；`providers = [...自定义, ...内置]`，`config.disabled` 中的内置 id 被过滤（设置页「删除」语义）。
3. 响应处理：
   - `content-type` 含 `text/event-stream` 且有 body → `wrapSse`：逐帧转发（不读原流两次、不锁 body；惰性 `getReader()`），边转发边解析 `data:` 行，收集 frames，`seenBytes` 上限 `MAX_BYTES=64MB`；结束（或上游异常前）用 `extractImages(provider.protocol, frames, provider.custom)` 提取图片 → `land` 落盘 → 若协议是 `gemini` 且全程无 `finishReason` 且有帧，则补一帧合成的 `finishReason: "STOP"`（避免 pi-ai 抛错触发重试）。
   - 其余 → `rewriteJson`：`clone().text()`，空/超 64MB（按字节）/非 JSON 原样；无图无文本原样；落盘后仅 gemini 且 `candidates[0]` 缺 finishReason 时补 STOP 并重新序列化（否则返回原响应）。
4. 落盘（`land`）：
   - 目录 = `workingDirectory(sessionId)` → `sessions.get(id).header.cwd`（另有 `byId`/`list`/`getSnapshot` 兜底）；**拿不到会话目录就不写**（不退回进程 cwd）。
   - 只接受 `IMAGE_EXT` 白名单 mime（`image/jpeg|jpg → jpg`、`image/png → png`、`image/webp → webp`），否则跳过（防任意文件写入）；按 base64 data 去重。
   - 模型声明名仅在严格符合安全图片名时采用，否则 `gemini-<时间戳>-<序号>.<ext>`；写文件用 `{ flag: 'wx' }`，冲突则换名。
5. 注入：`ctx.on('llm/stream', onLlmStream, { global: true, prepend: true })` —— 流结束时取走本会话 `landed` 记录，在文本末尾追加 `![生成图像](<文件名>)`（相对会话 cwd，前端 `resolveWorkspacePath` 可解析）；正文已包含的引用不重复追加。
6. 会话头：`onRequestHeaders` 在 `llm-pi-ai/request-headers` 中，仅对判定为 Gemini 的请求注入 `x-deepseek-harness-session-id`（判定：`api.includes('google-generative-ai')` 或 `provider === 'geminiapi'`，或二者皆空时注入）；也不注入到别的 provider。

规则匹配支持的协议（`lib/protocols.js`）：

- `gemini`：`candidates[].content.parts[].inlineData|inline_data`，以及 Imagen 的 `predictions[].bytesBase64Encoded`
- `openai`：`choices[].message|delta` 的 content 文本与 `content[].image_url`、`message.images[].image_url`（含 data URL）
- `anthropic`：`content[].type === 'image'` 的 `source.type === 'base64'`
- `custom`：按配置的 `images[].dataPath`（+ `mimePath`、`encoding: base64|dataUrl`）取值

内置规则（`DEFAULT_PROVIDERS`，可在设置页删除/恢复，也可被自定义规则覆盖）：

| id | 匹配 |
| --- | --- |
| `gemini` | host `generativelanguage.googleapis.com` + path `/(?:stream)?generateContent$/i` |
| `vertex` | hostSuffix `-aiplatform.googleapis.com` + 同 path |
| `openai-chat` | path `/chat/completions$/i`（**无 host 限制**） |
| `anthropic` | path `/v1/messages$/i`（**无 host 限制**） |

> 说明：官方 OpenAI Chat Completions 响应与 Anthropic Messages 响应实际都不携带图片块，这两条路径是为兼容网关/中转准备的；官方端点真正会产图的是 Gemini 与 Vertex。

### 4.2 右侧栏「生图」小会话（0.3.0 新增）

- 入口：`conversation.composer.dock` 的 pill（id `dsh-gemini-image-pill`，文本「生图」/ Image）→ `ctx.get('sidebarRight').openTab('dsh-gemini-image')`。
- Tab 定义：`sidebarRightTabs.register({ id:'dsh-gemini-image', kind:'dsh-gemini-image', priority:'extension', title: ... })`（在 `ctx.effect` 内注册，disposer 可逆）；body 通过 `ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({ name, key: 'dsh-gemini-image', ... }, body))` 注册。
- 架构：`ImageSideTab`（client.js）—— 独立小会话，**不往主对话写任何内容**；多轮记录来自宿主 `GET /generations?sessionId=…`，刷新后保留。
- 交互：
  - 每轮提交 = 提示词 + 本轮选中的图片；生成中发送按钮变「取消」（`DELETE /generations/{id}` 中止上游，落 `cancelled` 记录，保留输入与已选图）。
  - 生成结果显示在记录卡里；每张图有「用作输入」（读回字节作下一轮输入，按文件去重）、删除（不删工作区图片）。
  - 模型选择：复用 DSH 模型目录 `ctx.get('modelDirectories').directoryFor(sessionId)`（provider + model + reasoning effort），**只读快照、不调 `directory.select`**，不改会话当前模型；选择存 `localStorage`（`dsh-gemini-image.v030.*`），刷新恢复。已保存选择（按 provider+model 定位，无论标注为非生图、缺 capability 或缺凭据）无条件优先并恢复，能力加载后的默认推荐不会覆盖它；仅无已保存选择时，默认推荐按「可生图且有凭据 → 可生图 → 当前会话模型 → 目录首项」（生图候选 id/name 含 `image`/`nano-banana`/`banana`/`imagen` 靠前）。
  - 能力标注（仅提示）：宿主 `GET /generate-config` 按 provider 返回 `imageCapable`（`api === 'google-generative-ai'` 且声明了 `apiKeyEnv`）与 `hasKey`（`ctx.credentials.resolve` 可解），**不返回端点与密钥**。两者只是 provider 级提示，不是模型真实能力的证明；下拉三种后缀保留。2026-12-27 未发布工作树已移除客户端发送前按 `imageCapable` / `hasKey` 的预检拦截（及其 `sideNoImageModel` / `sideNoCredential` 文案键）：任意目录模型可手动选择并真实 `POST /generations`，已保存选择优先恢复，发送按钮仍只在空提示或未选目标时禁用，其余生成校验照旧。服务端未改：仍只接受 `google-generative-ai` 协议，其它协议的真实请求返回 `400 unsupported_provider`，缺凭据返回 `missing_credential`，未知 provider 返回 `unknown_provider`；放开仅指允许尝试，不代表其它标注模型一定能出图。
  - 会话图片：面板「会话图片 N」合并「当前聊天窗口内 user 节点图片」+「宿主读完整会话日志得到的用户图片附件」（`GET /session-images?sessionId=…`，只返回附件引用），按 `attachmentId` 去重；点击勾选/取消。
  - 本地图片：文件选择器、拖拽、粘贴（JPEG/PNG/WebP）；客户端不设张数/字节上限，服务端 `POST /generations` 有 64MB 请求体硬上限（`413 body_too_large`）。
  - 悬停大图：鼠标悬停（或键盘聚焦）候选缩略图时，在面板上方弹出最大 240px 高的大图预览（`.dgi-side-attach-preview`，`object-fit: contain`），移开/失焦消失。
  - 去名称：已选 chip 与候选缩略图不显示文件名；无预览时用「图片」/「Image」占位。
  - 刷新自动重开：只有刷新前 tab 处于激活状态（localStorage `TAB_OPEN_KEY`）才在侧栏就绪后 ~9s 内重试重新选中。
- UI 规范：`docs/UI-SPEC-v0.3.1.md`（905 行）：DSH 设计 token（`--dsw-alias-*` / `--dsw-specific-*`，浅/深色由 `body[data-ds-dark-theme]` 切换）、正文 14/24、用户气泡 20px 圆角、结果图 20px 圆角、输入卡 28px 圆角 + 阴影、28px 工具行控件、24×24 缩略图等。实现写在 `client.js` 的 `.dgi-side-*` CSS 段（`SHARED_SHEET_ID='dgi-gemini-image-styles'`，`acquireSharedSheet()/useSharedSheet()` 引用计数单例注入 `<style>`；这份样式表必须在 `ImageSideTab` 与 `SideDockPill` 都 `useSharedSheet()`，并在 `apply` 里预注入，否则真实 DSH 页面没有样式——这是 v0.3.1 修过的坑）。
- 记录文件：`$DSH_HOME/plugin-data/dsh-gemini-image/generations/<sha256(sessionId)>.json`；原子写（临时文件 + rename）；每会话最多 50 条（丢最旧）；prompt/文本截断 4000 字符；记录只存文件名引用，**不存图片字节与凭据**；`record.id` 校验 `^[A-Za-z0-9_-]{1,64}$`；跨会话一律 404。

### 4.3 设置页（`settings.section`，id `gemini-image`，order 40）

- 内置规则只读表（可「删除」= 记入 `disabled` 数组并隐藏该行；表下显示「已删除 N 条内置规则」+「恢复全部」）+ 自定义规则编辑器（id / protocol / when.host / when.hostSuffix / when.path / custom.dataPath、mimePath、encoding；校验后保存）。
- 写盘走 DSH 的 config editor：`ctx.fiber.entry` + `ctx.get('configEditor').edit(entry, current => ({ ...current, providers, disabled }))`；**禁止直接读写 profile 的 `cordis.patch.yml`**。保存后需重启插件（configEditor 重建 apply 状态）。
- 本地校验：id 正则 `[A-Za-z0-9][A-Za-z0-9._-]{0,40}`、when 至少一项、path 必须可编译正则、custom 必须有 dataPath。
- 试算区：输入 URL 本地判断命中（与 `lib/protocols.js` 的 `matches()` 逻辑对齐）。
- 语言：`ctx.locale`（`getSnapshot().active` 读当前语言；`ctx.locale.register` 注册字典；内置 DICT 兜底）。

### 4.4 HTTP 路由（前缀 `/plugins/dsh-gemini-image`，由 `installSettingsApi(ctx)` 在 `apply` 中注册）

| Method | Path | 用途 | 限制 |
| --- | --- | --- | --- |
| GET/POST | `/providers` | 读写规则配置（内置 + 自定义 + disabled） | body 1MB；非法 JSON 400 |
| GET | `/generate-config` | 返回 providers（id/displayName/模型 id/imageCapable/hasKey） | 不返回端点/密钥 |
| GET/POST | `/generations` | 列出/创建生成（POST 用白名单构造请求并调上游） | body 64MB；sessionId 必填 |
| GET/DELETE | `/generations/{id}` | 查一条 / 取消（abort）/ 删除 | |
| GET | `/session-images?sessionId=…` | 完整会话日志中的用户图片附件引用 | 只返回引用 |
| GET/HEAD | `/result-image?…` | 读生成结果图字节 | 只服务记录引用、位于会话工作目录、扩展名与 MIME 一致、64MB 上限 |

**每请求鉴权**：

1. 路由以宿主 WebRoute 的 `auth: 'required'` 注册，未认证请求由宿主路由层在进入 handler 前拒绝（插件不再调用已移除的 `connection.requestRejection`，也没有 `503 auth_unavailable`）；
2. 插件自己的同源围栏：`Sec-Fetch-Site` 只允许 `same-origin`/`none`；`Origin` 必须与 `Host` 一致；
3. 非 GET/HEAD 必须是 `content-type: application/json`（415）。

> 路由 404 排查：插件 fiber 未启动/加载失败时路由不会注册。曾因 `apply` 里访问 `ctx.config`（未声明 inject）报 `cannot get property "config" without inject` 导致整个 fiber 失败 → 已改为 `apply(ctx, config)` 用第二参数（不是 `ctx.config`）。

**上游约束**：只允许 `google-generative-ai` provider（`baseURL` 自定义可用）；`redirect: 'manual'`（3xx 记 `redirect_blocked`/502）；超时 180 秒；上游响应上限 96MB；失败落 `status:'error'` 记录（含错误码）。

---

## 5. 配置与数据

### 5.1 插件配置（`cordis.patch.yml` 中本插件条目）

```yaml
- insert:
    - id: dsh-gemini-image
      name: dsh-gemini-image
```

可选字段（由 config editor 写入）：

- `providers`: 自定义规则数组（见 §4.1 规则结构）
- `disabled`: 被删除的内置规则 id 数组（`gemini` / `vertex` / `openai-chat` / `anthropic`）

注意：插件不在 `cordis.patch.yml` 中写 `providers` 也不会丢失内置规则（默认四条）。`generate` 相关配置不存在——模型与凭据全部复用 DSH 模型目录（`llm-pi-ai` providers + `ctx.credentials`）。

### 5.2 落盘文件

- 图片：会话工作目录（`session.header.cwd`）下，`gemini-performance`（被动）或 `gen-<时间戳>-<序号>.<ext>`（生图）；不覆盖、不清理。
- 记录：`$DSH_HOME/plugin-data/dsh-gemini-image/generations/<sha256(sessionId)>.json`。
- 日志：`~/.dsh/logs/dsh-gemini-image.log`（`index.js:64` 固定用 `homedir()/.dsh/logs`，**不**随 `DSH_HOME` 变；2MB 轮转，`/0.1=1` 或插件目录存在 `.debug` 时写；`trace()` 受开关控制，`boot()` 为无条件；日志中的 `key/token/api_key` 参数脱敏）。
- 调试开关：`DSH_GEMINI_IMAGE_DEBUG=1` 环境变量，或插件目录放一个空文件 `.debug`（`.debug` 为未跟踪文件，长期开记得删）。

### 5.3 session 日志格式（读「会话图片全历史」时）

`$DSH_HOME/sessions/--D-DSH-DSH111--/<sessionId>/session.v4.jsonl.zstd`（或 `session.jsonl.zstd`）：

- **多帧 zstd 拼接**：Node 的 `zlib.zstdDecompressSync`/`createZstdDecompress` 只解第一帧（195 字符的 session header）；必须按 magic `28 B5 2F FD` 切帧逐帧解压。
- 每行一个 JSON 事件：`user/message` 的 `data.content` 数组里 `{ type:'image', attachment:{ attachmentId:'sha256:…', mediaType, width, height, bytes, name } }`。
- 会话头帧含 `cwd`、`id`、`createdAt`；写入时不要破坏已有帧（append 一帧要用 zstd 帧拼接）。

---

## 6. 开发与验证

### 6.1 改代码前（治理）

- 插件源码改动前必须 `wgov edit declare "一句话说明改什么、为什么"`（workspace-governance 插件拦截 `.js/.mjs/.cjs/.jsx/.ts/.tsx`）；声明只在本轮有效。
- 改完执行 `wgov ledger record --id dsh-gemini-image --summary "…"` 留档。

### 6.2 常规检查

```bash
cd ~/.dsh/plugins/dsh-gemini-image
node --check index.js && node --check client.js \
  && node --check lib/protocols.js && node --check lib/generate.js \
  && node --check lib/records.js && node --check selftest.mjs
node selftest.mjs          # 期望：116 PASS / 0 FAIL / "全部通过"
node --test selftest.mjs   # 可选，同样通过
```

selftest 不联网、不碰 DSH：mock `ctx`（`inject(['sessions'])` 返回 `sessions.get(id).header.cwd`）、mock `globalThis.fetch`（JSON/SSE、缺 finishReason、错误、代理前缀、路径穿越、badmime、dup 等 mode）、mock `llm/stream` waterfall 与 request-headers 验证注入；覆盖 v0.3.0 的 DICT/locale 165 键一致、错误码映射、能力标注、默认模型、会话绑定、结果复用等，以及 DSH 0.3.0 版本线适配项（engines/peer 声明 `^0.3.0-0`、WebRoute `auth:'required'` 与卸载 disposer、React 19 元素工厂与 slot/tab 注册、`sessions.binding`、配置保存与 v4 会话日志、React runtime 缺失、规则配置无 `undefined` 键及空 `when` 数组、附件读取失败负向断言）。原有 93 项中 3 项绑定已移除 `connection.requestRejection` 的旧鉴权断言改写为宿主路由鉴权模型下的等价断言（计入新增）；rc.4 适配后共 114 项，2026-12-22 规则保存修复新增 2 条 H-7 回归断言并在范围放宽时同步断言，共 **116 项**。

### 6.3 真实环境验证（无桌面时可用的办法）

前提：用与桌面端一致的 **DSH 0.3.0 版本线 CLI**（本机桌面端为 0.3.0-rc.4，`D:/DSH/DSHharness/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js`；不要用 `D:/Node/node_global/dsh.cmd` 的旧版 0.1.1-rc.2，旧版缺少 `sessions`/`sidebarRight` 等新接口）。本次 0.3.1 适配已完成离线自测（116 PASS）、0.3.0-rc.4 隔离宿主实测与 0.3.0-alpha.1 隔离冒烟；正式桌面宿主端到端（加载、鉴权、客户端渲染）已于 2026-12-24 最终验收通过并签收（见 `docs/RELEASE-CHECKLIST.md` §3）；0.3.1 已发布。

```bash
# 临时 home（不碰真实 profile）：C:/Users/Administrator/.dsh-t7
cd D:/DSH/DSH111
ELECTRON_RUN_AS_NODE=1 DSH_HOME=C:/Users/Administrator/.dsh-t7 \
  "D:/DSH/DSHharness/DeepSeek Harness.exe" \
  "D:/DSH/DSHharness/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh/lib/bin.js" \
  --profile web --no-open --port 58208 > .tmp/t10-web.log 2>&1 &
# 从日志取带 token 的 URL：dsh web: http://127.0.0.1:58208/?token=<...>
```

- 临时 home 的 `profiles/web/package.json` 需要 `dsh-gemini-image` 依赖（`link:`）与 `dsh.profile.bundles`；`cordis.patch.yml` 保持空 `[]` 即可（避免 0.1.1 旧格式的 `google-generative-ai` 报错）。
- CDP 探针：`.tmp/t9_probe.mjs`（headless Chrome `--remote-debugging-port=9581`，`--headless=new --disable-gpu --no-sandbox --window-size=1320,1700`，读日志正则取 URL，`Page.navigate` → sleep → 用 `localStorage['dsh.sessions.current']` 或点击会话列表 → 打开侧栏 → 输出 `.dgi-side-attach` 文本 / React fiber 的 useChat snapshot / 截图 `.tmp/t9-probe.png`）。
- 常用命令：`netstat -ano | grep :58208`、`MSYS_NO_PATHCONV=1 taskkill /F /PID <pid>`（`taskkill //F` 会被 MSYS 改错）；`job_kill` 后台 job 后 token 会变，重新读日志。
- 已知坑：`t9_probe.mjs` 里 SESSION 必须与存储目录名一致（`session-…` 带前缀或裸 UUID）；旧 headless Chrome 残留占 9581 会让新 probe 连到旧页面（chrome-error）。直接改 `localStorage` 可能被 SPA 忽略，点击侧栏会话列表项更可靠。

### 6.4 桌面端（用户实际使用）

`D:\DSH\DSHharness\DeepSeek Harness.exe`，profile `desktop`（`C:\Users\Administrator\.dsh\profiles\desktop`），Web GUI 端口见系统提示当前 URL（带 token，如 `http://127.0.0.1:57599`）。未登录时 `/` 返回 401（正常）。改代码后：重启 DSH → 刷新页面。

---

## 7. 发布流程（保留 0.3.0 的做法；0.3.1 已按 `docs/RELEASE-CHECKLIST.md` 发布）

1. **改版本**：`package.json` 的 `version`、`dsh.version` 同步（本版 0.3.1），`engines.dsh` 与 peerDependencies 同步；README 双语里的版本范围同步。
2. **发布说明**：新增 `docs/RELEASE-x.y.z.md`（兼容范围、功能、修复、安全边界、安装升级、验证、已知限制、文档索引），同步 README 中英文。
3. **提交与 tag**：
   ```bash
   git add <明确文件列表>          # 不要 git add -A（避免 .tmp/）
   git commit -m "feat: release vX.Y.Z …"
   git tag -a vX.Y.Z -m "dsh-gemini-image vX.Y.Z"
   git push origin main && git push origin vX.Y.Z
   ```
4. **发布前验证**：`git ls-remote origin` 核对 main/tag；`npm pack --dry-run --json` 确认 `files` 白名单内的文件（13 个：LICENSE、NOTICE、README.md、README.zh.md、client.js、cordis.patch.yml、index.js、lib/generate.js、lib/protocols.js、lib/records.js、locale/en.json、locale/zh.json、package.json）；`node selftest.mjs`。
5. **npm 发布**：
   ```bash
   npm publish --access public --//registry.npmjs.org/:_authToken="$NPM_TOKEN"
   ```
   - 发布后「being processed」：metadata 先出现、tarball 可能 404 几分钟（约 5–10 分钟）→ 用 `curl -s https://registry.npmjs.org/dsh-gemini-image` 看 `versions`/`dist-tags`，等 tarball 返回 200。
   - 409 `Cannot publish over previously staged version` 表示 npm 暂存/审核；等几分钟再查。
   - **不要**在命令/文档/聊天里写 token；用户提供的一次性令牌用完建议用户到 npm 后台删除。
6. **市场**：awesome-dsh-plugin 收录已完成（PR #22649 merged）。市场版本由 `build-site.yml` cron `23 2 * * *` UTC（北京 10:23）从 npm 抓取；也能在 market 仓库 Actions → *Build site from README* → Run workflow 填 `target_repo=baijinjinjin/dsh-gemini-image` 立刻刷新（需有 market 仓库写权限；不要往自己仓库复制任何东西）。
7. **发布后状态（0.3.1 已执行）**：发布成功后将 `docs/RELEASE-0.3.1.md` 顶部、本文 §1 与 `docs/RELEASE-CHECKLIST.md` 的状态更新为已发布，补充实际 commit / tag / 发布时间与核验结果，再单独提交并推送 `main`；不改写 `v0.3.1` tag 指向的提交。0.3.1 的文档状态回填即按此作为**发布后的独立文档提交**完成（不包含在发布提交 `d2e9747` 内）。

---

## 8. 版本历史 / 关键提交

| 版本 | 内容 | commit / tag |
| --- | --- | --- |
| 0.2.0 | 初始被动直显（fetch 包装 + SSE → 落盘 + llm/stream 注入 + 补 finishReason） | 早期提交 |
| 0.2.1 | 多协议（gemini/vertex/openai-chat/anthropic/custom）、设置页规则编辑器（v1/v2）、自测扩充、B1–B3 安全修复、npm 首发 | tag `v0.2.1` |
| 0.2.2 | 对照 DSH 0.2.2-rc.5 源码自查修复：`apply(ctx, config)`（去 `ctx.config`）、dataUrl 大小写、request-headers 判定、README/docs 与 selftest 32 项；`docs/AUDIT-0.2.2.md` 等 | tag `v0.2.2` |
| 0.3.0 | 右侧栏「生图」小会话（多轮、模型目录复用、凭据复用、会话图片全历史、悬停大图、去名称、仿原生 UI）、F1–F4/O1/R1–R5 修复；`lib/generate.js`、`lib/records.js` 新增；selftest 93 项 | `d2b24ff` / tag `v0.3.0` |
| 0.3.1 | DSH 0.3.0 版本线兼容性发布：`engines.dsh`/peer 改 `^0.3.0-0`（2026-12-22 从 `^0.3.0-rc.4` 放宽）、WebRoute `auth: 'required'`、React 19 `createElement`、公开 `sessions.binding`；修复规则保存 400；不新增功能；selftest 116 项 | 发布提交 `d2e97477cb0c30fd810673f33fed8900f7f6930f`（短 `d2e9747`）/ tag `v0.3.1`；npm `latest = 0.3.1`（北京时间 2026-12-24 01:47:28 +0800）；2026-12-24 最终验收通过并签收；发布后文档状态为后续独立提交 |

> **0.3.1 发布准备（2026-12-21；2026-12-22 更新）**：适配 DSH 0.3.0 版本线——`engines.dsh`/`peerDependencies` 为 `^0.3.0-0`（覆盖 alpha.1、rc.1–rc.4、0.3.x；原基于 0.3.0-rc.4 适配后放宽）、路由改用宿主 WebRoute `auth: 'required'`、客户端改用宿主 React `createElement` 与公开 `sessions.binding`；修复规则保存 400；selftest 116 项；详见 `docs/UPGRADE-0.3.0.md`、`docs/RELEASE-0.3.1.md` 与 `docs/RELEASE-CHECKLIST.md`。2026-12-24 最终验收通过并签收（正式 desktop 重启后 pid 2728，正式已登录 UI 真实侧栏生图成功）；0.3.1 已完成 commit/tag/push/publish：发布提交 `d2e9747`、注释 tag `v0.3.1` 已推送，GitHub Release 已创建；npm `latest = 0.3.1`（北京时间 2026-12-24 01:47:28 +0800）；发布后文档状态回填为后续独立提交。

git 历史要点：`347e237`（修 settings 卡 `ref` undefined → null 才能挂载规则编辑器）、`1a17388`（BP2 阈值 + fetch wrapper 加固）、`e5161a7`（审计文档）、`92ff765`（仓库元数据）、`87297b8`/`f50ad40`（文档/路径清理）、`71d347a`（删 FIX-PLAN.md）。

---

## 9. 已知限制（0.3.0 / 0.3.1；含 2026-12-27 未发布工作树说明）

- **跨轮无状态**：每次发送只带本轮图片与指令；更早轮次只展示不重放（Gemini 生图模型要求历史里的 `thoughtSignature` 原样保留，记录不存）。
- **生图能力按 provider 判断（仅提示，不是模型真实能力证明）**：DSH 模型目录没有输出模态字段；`imageCapable` / `hasKey` 是 provider 级标注。2026-12-27 未发布工作树保留三种标注但移除客户端发送前预检拦截：任意目录模型可手动选择并提交，已保存选择无条件优先并恢复（即使标非生图、缺 capability 或缺凭据）。服务端未改，仍只接受 `google-generative-ai` 协议，其它协议 provider 的真实请求返回 `400 unsupported_provider`，缺凭据返回 `missing_credential`，未知 provider 返回 `unknown_provider`；放开仅表示允许尝试，不代表其它标注模型一定能出图。
- **会话日志格式**：会话图片全历史依赖 `session.v4.jsonl.zstd` / `session.jsonl.zstd`；日志缺失/格式不同/解压失败时只显示当前聊天窗口内的图片。
- **预览降级**：无 `uiConversation.imageUrl` 或预览失败时用「图片」/「Image」占位，仍可勾选/移除。
- **记录保留**：每会话最多 50 条（丢最旧），文本截断 4000 字符；删除记录不删工作区图片；记录写入单进程串行（多进程后写者为准）。
- **上限**：请求体 64MB（`413 body_too_large`）、上游响应 96MB、超时 180 秒、上游重定向被拒绝；生成图片不自动清理。
- **被动直显的 SSE 分支**在 64MB 处截断（`MAX_BYTES`）；JSON 分支超过 64MB 不解析/不改写（直接原样返回）。
- **DSH 0.3.0 版本线宿主**：本机 0.3.0-rc.4 上完成了隔离宿主实测（规则 CRUD/中英文、侧栏、附件/历史、干净 tarball 安装与保存）；0.3.0-alpha.1 隔离宿主完成加载/API/客户端资源冒烟；正式桌面端（V-R1–V-R8）于 2026-12-24 最终验收通过并签收（正式 desktop 重启后 pid 2728，正式已登录 UI 真实侧栏生图成功；限定见 `docs/RELEASE-CHECKLIST.md` §3）；本适配 0.3.1 已发布（npm `latest = 0.3.1`，北京时间 2026-12-24 01:47:28 +0800；发布提交 `d2e9747`、tag `v0.3.1`）。
- **已知非阻塞兼容边界（V-R8）**：若上游发 OpenAI 式 `[DONE]`，真实 Gemini SDK 适配器报 `Unexpected token 'D'` 且不消费后续帧；真实 Gemini 流尾帧为原生 JSON 带 `finishReason`，不走该路径，未改源码。
- 历史记录：`docs/AUDIT-0.2.2.md`、`docs/DOC-AUDIT.md`、`docs/VERIFY-0.2.2.md`、`docs/VERIFY-ROUND2.md`、`docs/FIX-0.2.2-ref-undefined.md` 等保留为对应版本的过程文档；当前发布状态以 `docs/RELEASE-0.3.1.md` 与 `docs/RELEASE-CHECKLIST.md` 为准。

---

## 10. 常见问题排查

| 现象 | 先看 | 常见原因 / 处理 |
| --- | --- | --- |
| `/plugins/dsh-gemini-image/*` 返回 404 | plugin_manager 列表里该插件 `fiberPhase`；日志 `apply start` | fiber 失败（历史：`ctx.config` 无 inject、`ctx.inject` 用法）；修复后须重启 DSH |
| 未认证 / 鉴权失败（401/403） | 是否已登录 Web GUI；请求是否由同源页面发出 | 路由声明 `auth: 'required'`，由宿主路由层校验登录态；插件只再校验同源围栏 |
| 侧栏生图 tab 没样式（无 `.dgi-*` 样式） | 页面是否注入 `<style id="dgi-gemini-image-styles">` | 共享样式表单例未注入：确认 `apply` 预注入 + `useSharedSheet()` |
| 会话图片面板「还没有图片」 | 该会话是否真有 user image 块；chat 窗口是否包含它们 | 0.3.0 已加 `/session-images` 全历史合并；仍空则看日志/接口返回值；chat snapshot 只含窗口（`ChatSnapshot.nodes`） |
| 生图 tab 不出现 | `sidebarRight`/`sidebarRightTabs` 服务是否存在（0.3.0-rc.4 有） | apply 时服务未就绪 → 插件有延迟重试（60 次×250ms）；把 `sidebarRight` 服务名写错会静默跳过 |
| 图片未落盘 | `workingDirectory(sessionId)`（`session.header.cwd`）是否拿到；debug 日志 | 拿不到 cwd 不写；检查 `sessionId` 头是否送到（`llm-pi-ai/request-headers` 判定）；mime 是否白名单；`FLAG:'wx'` 冲突换名 |
| 出现 `Google stream ended without a finish reason` 重试 | 上游流是否缺 finishReason | 插件在 fetch 层补 STOP 帧（仅 gemini 协议）；若流没经过包装（fetch 顺序被其他插件覆盖）则不生效 |
| 「历史加载失败」/脏会话 | `session.v4.jsonl.zstd` 帧完整性 | 多帧 zstd 必须按 magic 切帧；assertStoredIdentity 会在 header 的 cwd 与路径不符时报错（例：手建假目录 `--D--DSH--DSH111--` 导致；真实目录是 `--D-DSH-DSH111--`，测试完删掉） |
| 发布后 npm 版本查不到 | registry JSON 的 `versions` 与 `dist-tags` | 等 tarball 处理完（约 5–10 分钟）；409 staged 同理 |
| 设置页保存报错（被 denies/conflict） | `ctx.fiber.entry` 与 `configEditor` 是否存在 | `saveProviders` 通过 `ctx.get('configEditor').edit(entry, …)`；拿不到 entry 返回可读错误，不要静默吞 |

---

## 11. 文档索引（仓库 `docs/`）

| 文件 | 内容 |
| --- | --- |
| `README.md` / `README.zh.md` | 功能、安装、配置、路由、限制（用户向） |
| `docs/RELEASE-0.3.1.md` | **当前** 0.3.1 发布说明（已发布；DSH 0.3.0-rc.4 适配、兼容性变化、修复、安全边界、验证、产物与限制） |
| `docs/RELEASE-CHECKLIST.md` | **当前** 0.3.1 发布门禁、验收矩阵、实际发布记录与发布后指南 |
| `docs/RELEASE-0.3.0.md` | 0.3.0 历史发布说明（其兼容范围与鉴权方式为 0.3.0 时点） |
| `docs/PLAN-0.3.0.md` | 0.3.0 设计计划（历史；右侧栏小会话的来龙去脉、spike、评审、问题清单） |
| `docs/UI-SPEC-v0.3.1.md` | 右侧栏 UI 规格（规格修订号 v0.3.1，**非**插件版本；已在 0.3.0 实现） |
| `docs/UPGRADE-0.3.0.md` | DSH 0.3.0-rc.4 适配审计（适配前只读审计、迁移清单、验证矩阵；已按文首状态落地） |
| 本文件 `docs/HANDOVER.md` | 交接文档 |
| `docs/AUDIT-0.2.2.md`、`docs/DOC-AUDIT.md`、`docs/VERIFY-0.2.2.md`、`docs/VERIFY-ROUND2.md` | 0.2.2 源码级自查与验证记录（历史） |
| `docs/FIX-0.2.2-ref-undefined.md` | 设置卡 ref undefined 修复说明（历史） |
| `docs/LICENSE-DECISION.md` | 为什么选 MIT（许可决策） |

---

## 12. 交接清单

1. 通读 `README.zh.md`、`docs/RELEASE-0.3.1.md` 与 `docs/RELEASE-CHECKLIST.md`，跑 `node selftest.mjs` 确认基线（116 PASS）。
2. 确认本机可用的真实 DSH 版本与你的开发方式（§6.3 / §6.4）；记住「真实 profile 不要用来做测试注入」，用 `.dsh-t7` 临时 home。
3. 改源码前 `wgov edit declare "…"`，改完 `wgov ledger record --id dsh-gemini-image --summary "…"`。
4. 发布（0.3.1 已完成）：按 §7 与 `docs/RELEASE-CHECKLIST.md` 执行；先完成真实宿主验收与 git 提交/tag/push，再发布 npm；npm 凭据绝不写入文件（0.3.1 发布账号 `baijinjinjin`）；市场版本无需再提 PR（等 cron 或 market Actions 手动 dispatch；改条目文案需另提 awesome PR）。
5. 账户/权限：GitHub `baijinjinjin`（SSH key 已配）、npm `baijinjinjin`；仓库成员与权限需向用户确认。
6. 遗留：`docs/RELEASE-CHECKLIST.md` 是当前状态与发布记录清单；真实宿主验收（V-R1–V-R8）已于 2026-12-24 最终验收通过并签收，0.3.1 已完成 commit/tag/push 与 npm publish（发布提交 `d2e9747`、tag `v0.3.1`、GitHub Release 已创建；npm `latest = 0.3.1`，发布时间北京时间 2026-12-24 01:47:28 +0800）；发布后文档状态回填为后续独立提交。真正剩余的非阻塞事项：市场 cron 刷新（UTC 02:23 / 北京 10:23，或手动 dispatch）与市场条目旧文案更新（需另提 awesome PR）；观察项为 V-R3 限定（正式跨源请求未单独重放）、正式/隔离模型范围（正式 Nano Banana 2 Lite / 隔离 Nano Banana 2）与 `[DONE]` 非阻塞兼容边界（见清单）。`.tmp/` 为未跟踪草稿（约 793 MB，含敏感文件，未忽略，后续提交禁止 `git add -A`）；0.3.1 后如有新需求（如跨轮重放、更多协议、输出模态标注）先按 `docs/PLAN-0.3.0.md` 的思路写计划。

---

*文档由 2026-12-11 至 2026-12-21 的开发会话整理；如有不符，以代码与 `node selftest.mjs` 的实际结果为准。*
