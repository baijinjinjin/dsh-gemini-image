# dsh-gemini-image v0.3.0 计划书：会话内嵌「生图小会话」

状态：已批准；已实现（v0.3.0 · 2026-12-15，含 §3.1/§4.1/§4.2 的侧边栏实现修订与 §9 实现记录）
依据：t1（DSH 扩展点）、t2（插件盘点）、t3（Antigravity 逆向）、t4（方案）、t5（评审）＋ 用户 2026-12-15 的修订意见。

---

## 1. 目标

在会话输入区嵌入一个**生图小会话**：点功能键打开小框 → 小框本身是一个迷你对话（有自己的消息流、模型选择、图片上下文）→ 用户选模型、选图片、写指令 → 生图 → 结果在小框里显示并保存为工作区文件。**不往主对话插话。**

---

## 2. 用户已确认的决定

| 项 | 决定 |
|---|---|
| 被动直显 | 保留为默认基础功能；**不在前端暴露开关**（不新增 passive.enabled 开关 UI） |
| 模型下拉 | **复用 DSH 内置模型选择**（可直接照抄会话里的模型选择按钮）；不新建「拉取模型」、不手填模型、不新建模型清单 |
| 凭据 / apiKey | **复用 DSH 内置模型选择与凭据**；不新建 apiKey 配置存储 |
| 上下文 | **只勾选图片**（当前会话的图片附件 + 本地添加）；不要文本上下文 |
| 来源标签 | 去掉（生图模型不看） |
| 参数折叠 | 去掉（temperature / 尺寸等不暴露） |
| 人为限制 | 去掉（10 段 / 32,000 字符 / 10MB / 25MB 全部不设） |
| 双落点 | **不插主对话**（生图模型与会话模型不同）；「手动插入输入框」去掉；结果只在小会话内 |
| 小框形态 | **更接近一个小的会话**（有消息流、连续多轮） |
| 自定义接口 | **保留用户自定义接口**（不砍成仅 Gemini） |
| 版本 | 0.3.0；`engines.dsh` 收紧到 `>=0.2.2-0 <0.3.0-0` |
| spike | 需要验证，但手里只有 Gemini 的 API，先做能做的 |

---

## 3. 交互设计（生图小会话）

### 3.1 入口与容器
- **功能键**：`conversation.composer.dock`（pill「生图」，输入卡下方）。
- **小框（v0.3.0 实现修订，按 t1 spike 结论）**：右侧栏标签页——`sidebarRightTabs.register({ id: 'dsh-gemini-image', kind: 'dsh-gemini-image', priority: 'extension' })` + `sidebar.right.pane.tab` 槽里的 keyed body（props 带 `sessionId` 与 `useTabInfo()`）；pill 调 `sidebarRight.openTab('dsh-gemini-image')`。**不**用 `conversation.input.dock` / `conversation.composer` / `.bar`。`sidebarRight` / `sidebarRightTabs` 服务不存在时静默降级（pill 与 tab 都不注册）。
- 开合状态由右侧栏服务管理（不再存 sessionStorage）。

```
┌─────────────────────────────────────────────┐
│ 生图  [模型选择 ▼]                        ✕ │
├─────────────────────────────────────────────┤
│  [用户消息] 文字 + 图片缩略图…              │
│  [生成结果] 图片 + 文字…                    │
│  …（多轮，像会话一样）                      │
├─────────────────────────────────────────────┤
│ [输入框：描述想生成的图…]  [＋添加图片] [发送] │
└─────────────────────────────────────────────┘
```

### 3.2 小会话行为
- 消息区：每轮 = 用户消息（指令文字 + 所选图片）+ 生成结果（图片 + 可选文字）。连续多轮，像聊天一样保留上下文。
- 模型选择：顶部下拉，数据来自 DSH 内置模型目录（`ctx.modelDirectories` / ModelCatalogDirectory 的 provider 分组）；默认选中顺序：本小会话上次使用 → 当前会话模型 → 目录第一项。
- 图片输入：`＋添加图片` 展开面板（框内）：
  - 从当前会话勾选图片附件（`useChat` 的 ChatSnapshot 图片节点，`ISession.readAttachment` / `uiConversation.imageUrl` 读取）；
  - 本地文件选择 / 拖拽 / 粘贴。
  - 无文本 tab、无来源标签、无人为数量/字节限制（只受请求体和模型自身限制）。
- 输入区：文本框 + 添加图片 + 发送按钮（唯一触发点，不猜测意图）。
- 结果：图片落到工作区文件（沿用现有 land 命名/去重/MIME 白名单）；小框内显示；**不插入主对话**。
- 移除：参数折叠、文本上下文、来源标签、手动插入输入框。

---

## 4. 技术方案

### 4.1 前端（client.js）
- 新增组件（最终命名）：`ImageComposerTrigger` → `SideDockPill`（composer.dock pill「生图」）、`ImageComposerDock` → `ImageSideTab`（右侧栏 tab body：标题 / 模型选择（含推理等级）/ 消息流 / 输入 / 图片选择面板（会话图片附件勾选 + 本地/拖拽/粘贴）/ 结果卡片）。
- 槽 props：`sessionId` 与 `useTabInfo()`（t1 实测）；不再依赖 `useInput` / `inputActions` / `useSession`。
- 模型目录：`ctx.get('modelDirectories').directoryFor(sessionId).store.getSnapshot()` 的 `groups[].models[]` 与 `current`；小会话独立保存所选 model / provider / reasoningEffort。
- 小会话消息流状态：从 `GET /generations` 恢复（GenerationRecord 列表）；生图完成后重新拉取。
- 样式：`<style>` 注入 `.dgi-side*`，颜色用 `var(--dsw-alias-*, light-dark(…, …))`；zh/en 文案同步（`DICT` / `locale.register` / `locale/*.json` 三者一致）。

### 4.2 请求（lib/generate.js + index.js）
- 请求构造走白名单：`model + contents + generationConfig`；**恒无** `tools` / `toolConfig` / `systemInstruction`（`buildGenerateRequest` 对 gemini / openai / anthropic 三协议都校验并丢弃白名单外字段）。
- 调用通道（t1 spike 结论：A 不可行——宿主 `llm` 服务无图像输出通道）→ **采用 B**：插件 host 路由自建 fetch，使用 DSH 模型配置的端点/凭据（`ctx.loader.store['llm-pi-ai'].options.config.providers` + `ctx.credentials.resolve(apiKeyEnv)`，不新建 key 存储）；仅接受 `api === 'google-generative-ai'` 的 provider，自定义 `baseURL` 可用（保留自定义接口；模型目录里的自定义 provider 也在选择列表内）。
- 生成 runner 用 apply 时保存的原始 fetch 引用（不走 `globalThis.fetch`，防自触发）；固定 `POST {baseURL}/models/{encodeURIComponent(model)}:generateContent`；`redirect: 'manual'` 且 3xx → 502 `redirect_blocked`；上游超时 180s、响应上限 96MB。
- 多轮：**不重放历史**（t1：Gemini 生图模型要求历史里的 `thoughtSignature` 原样保留，剥离即 400 `missing thought_signature`）；每轮只把「本轮所选图片 + 指令」作为一条 user `contents` 发送。消息流仅作展示，存在 GenerationRecord 里。
- 结果：沿用 `landDetailed` 落盘（prefix `gen`、不覆盖、仅工作目录）；记录只存 `{file, mimeType, bytes}` 引用。

### 4.3 数据
- 记录：`$DSH_HOME/plugin-data/dsh-gemini-image/generations/<sha256(sessionId)>.json`（不存图片字节）。
- 图片文件：工作区一份；记录只存引用。

### 4.4 版本与权限
- `package.json`：`version` 0.3.0；`dsh.version` 同步；`engines.dsh` → `>=0.2.2-0 <0.3.0-0`；permissions 按新能力更新。
- `selftest.mjs` 新增用例；docs/README 更新。

---

## 5. 待验证 spike（先用 Gemini API 能做的）

1. DSH 模型目录里能否选到生图模型（用户当前配置的模型清单）。
2. 宿主 llm 服务能否直接调用图像输出模型（`responseModalities` 等）；若不能，插件能否读取 DSH provider 配置/凭据。
3. `context.input.dock` / `conversation.composer.dock` 在 0.2.2-rc.5 的真实注入 props（sessionId/useChat/useInput/inputActions）与 `ctx.slots.inject`。
4. `ChatSnapshot` 图片节点结构；`ISession.readAttachment`、`uiConversation.imageUrl` 的真实调用路径。
5. 小会话多轮：Gemini 生图模型是否支持多轮输入（图片 + 文字修改）。
6. 如果保留自动注入：`onLlmStream` 有无 purpose 过滤字段。
7. 输入框插入 `![生成图像](file)` 渲染与污染（若不插话则降级为可选项）。
8. `requestRejection` 在 GET / 图片路由上的行为；webserver body 上限。

---

## 6. 已知问题清单（全部写在此，实现时逐条处理或明确接受）

### 6.1 t5 Major（5）
1. **自动落对话复用无 purpose 过滤的 `onLlmStream`**，会吞图/污染无关回复 → 未验证出过滤字段前应默认关闭自动注入（本计划已改为不插主对话，此问题降级）。
2. **明文 apiKey 存 Config** 违背技能规范 → 改成复用 DSH 内置模型选择/凭据后不再自存 key（需 spike 确认可行）。
3. **「宿主无模型调用服务」不实**——有 `llm.prepareCall` + `agentDefaultModel` → 先 spike 验证，能调用图像模型就砍掉自建三协议。
4. **手动插入的 `![生成图像](file)` 纯文本污染用户消息** → 已去掉手动插入（不插话）。
5. **GenerationRecord 存文本全文（32k×50/会话）隐私+膨胀** → 截断/摘要，或只存引用。

### 6.2 t5 Minor（9）
- Anthropic / OpenAI chat 不产图（只 Gemini 可落地）。
- body 30MB < 图片 25MB base64 后 33.3MB（限制已去掉，按实际接口上限）。
- `$DSH_HOME` 路径多一层 `plugin-data`（按技能约定 `$DSH_HOME/<插件>/` 修正）。
- 缺双进程 mtime 重读。
- `ChatSnapshot.nodes` 是 ChatNodeStore 且仅含已物化节点。
- 模型清单不标 imageOutput。
- 多 pending 一次附图。
- 工作区文件无清理（建议 TTL / 会话删除时清理）。
- permissions / engines / i18n 回归项。

### 6.3 其他已记录问题（t4 §7 / 评审）
- 自触发防护：生成 runner 必须用插件保存的原始 fetch 引用（不走 `globalThis.fetch`）。
- 路由鉴权：每路由 `connection.requestRejection({headers})`；POST 校验 Content-Type / sec-fetch-site / Origin；GET result-image 校验文件名 + realpath + MIME 白名单。
- 防 SSRF：baseURL 只来自配置 + 固定后缀；modelId `encodeURIComponent`；拒绝重定向。
- API key 不回显（仅 `hasKey`）、日志脱敏。

---

## 7. 里程碑

1. **spike**（仅 Gemini 能做的）：§5 第 1、2、3、4 项。
2. 计划确认 → 实现。
3. 实现：client.js（两槽 + 小会话组件）、index.js（路由/生成 runner/配置校验/队列隔离）、`lib/generate.js`、locale、selftest、docs。
4. 验证（selftest + 真实出图）→ 评审 → 发布 0.3.0。

---

## 8. 未决问题（待用户确认）

1. 小会话多轮历史保留多少轮（不设限 or 保留最近 N 轮）？
2. 选择非生图模型时的行为（继续发送 → 上游报错 / 无图）？——已决（2026-12-15，见 §9.7）：默认优先选中可生图模型并在下拉标注能力；手选非生图模型发送前本地提示并阻止（服务端仍 `400 unsupported_provider`）。
3. 保留自定义接口的具体形态：复用 DSH 模型目录（含自定义 provider）是否足够？
4. 工作区图片是否要清理策略？

---

## 9. 实现记录（v0.3.0 · 2026-12-15）

### 9.1 落地文件
- `index.js`：新增 `GET/POST /providers`（补鉴权/同源/body 上限）、`GET /generate-config`、`GET/POST /generations`、`GET/DELETE /generations/{id}`、`GET /result-image`；`landDetailed` 返回 `{file, mimeType, bytes}`（`land` 仍返回文件名）；`runGeneration` 使用 apply 时保存的原始 fetch；记录读写经 `lib/records.js`。
- `lib/generate.js`：`buildGenerateRequest`（gemini/openai/anthropic 白名单，恒无 system/tools/toolConfig，system/developer 角色拒绝）、`collectGenerated`、`GenerateInputError`。
- `lib/records.js`：`GenerationRecord` 持久化（原子写、50 条/会话、字段截断、不存图片字节）。
- `client.js`：`registerSidebar(ctx)` 注册 tab 类型 `dsh-gemini-image` + `sidebar.right.pane.tab` body（`ImageSideTab`）+ `conversation.composer.dock` pill（`SideDockPill`，调 `sidebarRight.openTab`）；服务缺失时轮询 60×250ms 后静默降级；`DICT` zh/en 136 键。
- `locale/zh.json`、`locale/en.json`：与 `DICT` 同步（136 键）。
- `package.json`：`0.3.0`、`dsh.version` 0.3.0、`engines.dsh` 与 peerDeps `>=0.2.2-0 <0.3.0-0`、exports 增加 `./generate` `./records`、permissions 更新。
- `README.md` / `README.zh.md`：新增「Image composer / 生图小会话（右侧栏）」节与限制说明。
- `selftest.mjs`：新增 46 项（请求白名单 golden、图片提取、记录持久化/上限/非法 id、Web API 鉴权/同源/body 上限/未知 provider/删除、result-image 与路径穿越拒绝、302 拒绝重定向）。

### 9.2 Web API（全部路由）
| 路由 | 方法 | 说明 |
| --- | --- | --- |
| `/plugins/dsh-gemini-image/providers` | GET / POST | 规则配置（GET 补了鉴权；POST body 上限 1MB） |
| `/plugins/dsh-gemini-image/generate-config` | GET | provider 能力：`{id, displayName, imageCapable, hasKey, models}`（不含端点/密钥） |
| `/plugins/dsh-gemini-image/generations` | GET / POST | GET `?sessionId=` 返回记录；POST body 上限 64MB，返回 200 `{ok, record}` 或错误（含 `record`） |
| `/plugins/dsh-gemini-image/generations/{id}` | GET / DELETE | `?sessionId=`；非法 id → 404；DELETE 不删工作区图片 |
| `/plugins/dsh-gemini-image/result-image` | GET / HEAD | `?sessionId=&file=`；只返回记录引用、工作目录内、扩展名与 MIME 一致的文件（realpath 校验，64MB 上限） |

鉴权顺序：`connection.requestRejection({headers})`（缺失 → 503 fail-closed，抛错 → 403）→ `fenceRejection`（`Sec-Fetch-Site` 只允许 same-origin/none；`Origin` 必须等于 `Host`）→ 非 GET/HEAD 要求 `content-type: application/json`（415）→ 路由。

### 9.3 错误码
`unknown_provider` / `unsupported_provider` / `invalid_base_url` / `missing_credential` / `redirect_blocked` / `upstream_error` / `upstream_too_large` / `bad_upstream_json` / `timeout` / `invalid_generate_input` / `unknown_session` / `bad_request` / `bad_json` / `body_too_large` / `unsupported_media_type` / `not_found` / `method_not_allowed` / `auth_unavailable` / `forbidden`；生成失败也会写一条 `status: 'error'` 的记录（含 `error.code`、`error.message`）。

### 9.4 验证
- `node selftest.mjs`：全部通过（共 78 项 PASS，其中 v0.3.0 新增 46 项）。
- `node --check index.js client.js lib/generate.js lib/records.js selftest.mjs` 通过。
- 未发布、未 push、未安装；未改插件目录之外的文件（临时脚本与报告在 `D:/tmp`）。

### 9.5 明确未做 / 边界
- 多轮不重放历史（见 §4.2）。
- 模型目录本身没有输出模态字段；v0.3.0 t7 起客户端改用 `/generate-config` 的 provider 级 `imageCapable`/`hasKey` 做标注与默认选择（不是模型粒度的过滤，服务端仍保留 `400 unsupported_provider`）。
- 生成后的图片不清理、删除记录不删图片。
- 真实 Gemini 出图在 spike 中已验证（t1 报告见 `D:/tmp/v030-spike.md`），本轮实现未再发真实请求。


### 9.6 修复记录（t5：t3 验证阻塞项 F1/F2 与 F3/F4/O1，2026-12-15）

- **F1（阻塞）**：`readLlmProviders` 改为遍历 `loader.entries()` 找 `options.id === 'llm-pi-ai'`（或 `options.name` 含 `llm-pi-ai`）的条目读 `options.config.providers`；`loader.store['llm-pi-ai']` 与 `store.include['llm-pi-ai']` 仅作旧版/测试替身回退。原因：DSH 0.2.2-rc.5 的 `loader.store` 顶层只有 `include`，真实条目在 `loader.entries()`（t3 验证：207 条中 1 条命中，providers=google/geminiapi/local-llama/opencode/opencode-go）。`GET /generate-config` 现返回真实 provider 清单（`geminiapi` imageCapable/hasKey 均 true），`POST /generations` 可用。
- **F2（中）**：`ImageSideTab` 恢复选择时改为比较 `item.model.id`（保存值和 `snapshot.current.model` 均为字符串；`flattenModelGroups` 的 `item.model` 是对象）；`current.model` 同时兼容字符串与对象两种形状。刷新后恢复 geminiapi / Nano Banana 3 / low。
- **F3（低）**：新增生成取消。宿主：模块级 `activeGenerations`（recordId → {controller, sessionId}）；`handleGenerate` 接受可选的客户端 `id`（须符合 `RECORD_ID_PATTERN`，已存在/进行中 → 409 `id_conflict`）；`runGeneration` 用 `AbortController` + `AbortSignal.any([controller.signal, AbortSignal.timeout(180s)])`，`controller.signal.aborted` 时写 `400 cancelled` 的 error 记录；`DELETE /generations/{id}` 若该 id 正在进行中（且 sessionId 匹配）则 `abort()` 并返回 `{ok:true, aborted:true}`，否则走原 `removeRecord` 删除（`{ok:true, deleted:true}`）。客户端：`makeClientRecordId()` 先生成 `gen-<base36>-<6hex>` 并随 POST 发送；生成中发送按钮变为「取消」，点击先 `DELETE` 中止上游（失败时 abort 本地 fetch 兜底）；取消后 POST 返回 `cancelled` 记录并入列表，不另弹错误；已输入 prompt 与已选图片保留。
- **F4（低）**：`send` 捕获 `readAttachmentBytes`（服务不可用/读取失败/类型不支持）时改为提示「附件读取失败，请重新添加图片」（`sideAttachmentReadFailed`），不再显示「未知错误」；其它异常仍是 `sideSendFailedGeneric`。
- **O1（低）**：侧栏自动重开。`ImageSideTab` 挂载时写 `localStorage['dsh-gemini-image.v030.tabOpen']='1'`、卸载时移除；`registerSidebar` 注册成功后若标记为 `'1'`，延迟 500ms 调 `right.openTab(TAB_KIND)`，失败（同步抛错或 Promise reject）每 700ms 重试最多 12 次（约 9s），成功后停止；disposer 清理 timer。已知限制：若 DSH 刷新后生图 tab 本身已销毁，则仍需手动点 pill（自动重试不会新建 tab 组）。
- **DICT / locale**：`DICT` 与 `locale/{zh,en}.json` 由 136 键增至 138 键（新增 `sideCancel`、`sideAttachmentReadFailed`），三处一致。
- **测试**：`selftest.mjs` 新增 7 项（第 27 段）：`loader.entries()` 的 F1 配置（无 store 形状）；F3 取消链路（挂起 fetch → DELETE 200 aborted → signal 中止 → 400 cancelled + error 记录落盘 → 取消后普通 DELETE）。总 85 项全 PASS。
- **验证**：`node --check index.js client.js lib/generate.js lib/records.js selftest.mjs` 全部通过；`node selftest.mjs` 85 项 PASS；`DICT` zh/en 与 locale 138 键一致。

### 9.7 修复记录（t7：t4 评审阻塞 R1 与 R2–R5，2026-12-15）

- **R1（阻塞，人为限制）**：移除 `client.js` 的 `SIDE_MAX_IMAGES=6` / `SIDE_MAX_IMAGE_BYTES=12MB` 常量、`toggleAttachment` 与 `addLocalFiles` 的强制检查及 `sideTooMany` / `sideImageTooLarge` 文案。客户端不再对图片张数/字节设限；仅保留服务端 `POST /generations` 的 **64MB 请求体硬上限**（协议边界，超出 `413 body_too_large`；README 已写明，该上限属于 HTTP 协议边界，不属于「人为限制」）。`SIDE_IMAGE_MIMES` 类型白名单仍在（协议只支持 JPEG/PNG/WebP），本地文件只限制可选类型。
- **R2（中等，默认模型）**：`ImageSideTab` 挂载后 `GET /generate-config` 读取各 provider 的 `imageCapable` / `hasKey`，下拉每项追加上「可生图 / 可生图（缺凭据）/ 非生图」标注；默认选择顺序为「上次保存（且可生图）→ 可生图且 `hasKey` 的模型（id/name 含 image|nano-banana|banana|imagen 优先）→ 可生图模型 → 上次保存（任意）→ 当前会话模型 → 目录第一项」，并在 capabilities 到达后若仍未手动选择则自动切到可生图模型；手选非生图模型后不再自动覆盖，但发送前本地提示（`sideNoImageModel`），有凭据检查时提示 `sideNoCredential`；服务端仍保留 `400 unsupported_provider`。`API_GENERATE_CONFIG` 由死常量变为运行时实际使用。§8 #2 已关闭。
- **R3（低，切会话串扰）**：`send()` 捕获 `sessionId` 为 `sendSession` 并把结果归属绑定到该会话（`sessionRef`）；`sessionId` 变化时取消在途生成的客户端登记（`DELETE /generations/{id}?sessionId=<旧会话>` + `AbortController.abort()` 兜底），旧会话的响应/异常不再写入新会话的 `records` / `prompt` / `picked` / `sending` / 错误状态；`finally` 仅清理属于自己的 `pendingRef`。
- **R4（低，错误文案）**：新增 `SIDE_ERROR_KEYS`（服务端 25 个错误码 → DICT 键：`generate_failed` → `sideSendFailedGeneric`，`aborted` → `sideErrCancelled`，`too_large` → `sideErrTooLarge`，`internal_error` → `sideErrInternal`，其余 21 个按码映射到 `sideErr*`）；`send()` 只把错误码映射成本地文案，服务端 `error` 文本仅作为 `title` 悬停诊断；记录卡错误同样按错误码本地化（`title` 保留服务端文本）。
- **R5（低建议，结果图复用）**：每张结果图下新增「用作输入」按钮（`SideRecordCard` 的 `onUseImage` → `picked` 项 `kind: 'result'`，按文件去重）；发送时 `readResultImageBytes(sessionId, file)` 经 `GET /result-image` 读回字节、校验 MIME 白名单并转 base64 内联；预览直接用 `/result-image` 地址。
- **locale/DICT**：zh/en 各 **165** 键（新增 29 键：能力标注/默认提示/可用输入/错误码本地化，删除 `sideTooMany`、`sideImageTooLarge` 2 键）；`locale/*.json` 由 `client.js` 的 `DICT` 同步生成。
- **测试**：`selftest.mjs` 第 15 段新增 8 项静态契约（DICT 与 locale zh/en 各 165 键一致；R1 无上限常量/文案残留；R2 运行时 fetch generate-config + 能力标注/默认选择；R3 会话绑定；R4 错误码映射 + title；R5 结果图输入；服务端全部错误码在客户端有本地化映射）→ 总计 **93 项 PASS**。`node selftest.mjs` 全绿；`node --check` 五文件通过。
