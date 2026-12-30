# dsh-gemini-image

[English](README.md) | **中文**

把模型接口返回的图片直接显示在 DeepSeek Harness 聊天里——图片落成工作区文件，并在当轮 assistant 消息中内联渲染。0.3.0 起还提供右侧栏「生图小会话」：从 DSH 模型目录选模型、附图片、在一个独立的小会话里连续多轮改图。

## 为什么需要它

DSH 的 Gemini 适配器（`@earendil-works/pi-ai`）只映射 `part.text` 与 `part.functionCall`。图片以 `candidates[].content.parts[].inlineData` 到达，**在解析阶段就被丢弃**；DSH 的 `StreamChunk` 词汇表里也没有图片块。能出图的 Gemini 模型往往在图片旁边只给很少或零文本，于是这一轮 assistant 消息看起来是空的。这条流还可能在没有 `finishReason` 的情况下结束，pi-ai 报 `Google stream ended without a finish reason`，DSH 当成 TRANSPORT 错误并重试。

本插件工作在适配器之下、`fetch` 层：原始字节照常送到模型提供方，图片在旁路被救下来。

## 工作原理

1. `apply` 时包装一次 `globalThis.fetch`，卸载时还原。
2. 每个请求 URL 与规则表（内置 + 用户规则）匹配。不命中就原样透传，连响应体都不读。
3. 命中的 `2xx` 响应：SSE 逐帧原样转发并同时解析；JSON 会先完整读入，只要提取到图片或文本就会重新序列化——字节排版会变（空白被压掉），JSON 语义不变；既无图片也无文本、或为空/超限/非 JSON 的响应体则原样返回。
4. base64 内联图片被解码后写入会话工作区；只接受 `image/jpeg`、`image/jpg`、`image/png`、`image/webp`。
5. `llm/stream` 这一轮结束时，追加 `![生成图像](file)` 文本块，前端 `resolveWorkspacePath(cwd, path)` 才能把它渲染出来。模型自己的正文末 8192 字符里已经引用过同名文件时，不再重复追加。
6. 命中的 Gemini 流结束时仍没有 `finishReason`，就追加一个合成的 `finishReason: "STOP"` 帧，让 pi-ai 正常收尾，而不是让 DSH 重试。一次性 JSON 响应只在最后一帧带 `candidates[0]` 时才补；其它形状不补合成帧，但若提取到图片或文本仍会按第 3 条重新序列化。
7. 第 2–6 步任何环节失败（URL 解析不了、响应体读不出、目录写不了）都静默降级为透传，不影响推理本身。

边界：命中的请求必须有可解析的 URL；非 `2xx` 响应原样返回；超过 64 MB 的响应体不解析、不改写（JSON 分支此时已把响应体完整读入，SSE 分支读到上限即停止读取与转发）；本机代理前缀 `http://127.0.0.1:<port>/bili/<原始 URL>`（或 `/__bili/`）会先剥掉再匹配。

## 安装

要求：DSH `^0.3.0-0`——覆盖整个 DSH 0.3.0 版本线（`0.3.0-alpha.1`、`0.3.0-rc.1` 至 `-rc.4` 及 `0.3.x` 正式版；Node 要求由 DSH 自身声明，例如 0.3.0-rc.4 要求 `^24.22.3 || >=26.13.1`）；插件清单里的 Node 范围是 `^22.19.0 || >=24.0.0`。

```bash
# 从 npm 安装
dsh plugin --profile web add dsh-gemini-image@0.3.1

# 从 GitHub 仓库安装
dsh plugin --profile web add github:baijinjinjin/dsh-gemini-image

# 从 npm pack 产出的本地 tarball 安装
dsh plugin --profile web add ./dsh-gemini-image-0.3.1.tgz
```

`--profile` 换成你实际运行的 profile（示例用 `web`）。**安装或更新后必须重启 DSH**：宿主侧是启动时静态装载的，运行中的进程会一直用旧代码，直到重启。

`0.3.1` 是面向 DSH 0.3.0 版本线（`^0.3.0-0`，含其 alpha/rc 预发布版）的兼容性发布，不再支持 0.3.0 所支持的 DSH 0.2.x 宿主。从 0.3.0 升级：先将 DSH 升级到 0.3.0 版本线中的任一受支持版本，再用同一命令就地重装并重启；配置与已保存的生图记录无需迁移。仍在使用 DSH 0.2.x 时，请留在 `dsh-gemini-image@0.3.0`。

## 生图小会话（右侧栏，v0.3.0）

输入区 dock 的 **生图** pill 打开一个右侧栏标签页（tab 类型 `dsh-gemini-image`）。标签页是一个独立的小会话，专注生图；**不会往主对话插任何内容**。`sidebarRight` / `sidebarRightTabs` 服务不存在时，pill 与 tab 静默跳过，插件其余功能照常。

- **模型**：来自当前会话的 DSH 模型目录（`modelDirectories.directoryFor(sessionId)`），模型声明了推理等级时一并列出；小会话自己保存选择状态（浏览器 localStorage，不改当前会话模型，刷新后恢复）。模型目录没有输出模态字段，宿主 `/generate-config` 按 provider 给出 `imageCapable`（`api === 'google-generative-ai'` 且声明了 `apiKeyEnv`）与 `hasKey`（凭据可解析），只返回 `id` / `displayName` / `models` 与这两个布尔值，不含端点或密钥；下拉仍标注「可生图 / 可生图（缺凭据）/ 非生图」，但只是 provider 级提示，不是模型真实能力的证明。已保存的选择（localStorage）无条件优先并恢复——即使它被标非生图、缺 capability 或缺凭据，用户手选后刷新也不会自动切回其它模型；仅当没有已保存选择时，默认推荐才按「可生图且有凭据 → 可生图 → 当前会话模型 → 目录首项」选取（生图候选 id/name 含 image、nano-banana、banana、imagen 的靠前）。客户端发送不再按 `imageCapable` / `hasKey` 预检拦截：可在目录中手选任意模型并点击生成（包括「非生图」、capability 缺失、`hasKey=false`），真实 `POST /generations` 由服务端和上游返回结果或错误；发送按钮仍只在空提示或未选目标时禁用，其余生成校验照旧。服务端未改，仍只接受 `api` 为 `google-generative-ai` 的 provider（自定义 `baseURL` 可用），其它协议的真实请求返回 `400 unsupported_provider`，缺凭据返回 `missing_credential`；因此「放开」只表示允许尝试，不保证其它标注模型能出图。（工作树后续改动，尚未发布，不包含在 npm 0.3.1 中。）
- **图片数量/大小**：客户端不设人为张数或字节上限（见 `docs/PLAN-0.3.0.md` §2/§3.2）；只保留服务端 `POST /generations` 的 **64MB 请求体硬上限**（协议边界，超出返回 `413 body_too_large`）。base64 会让图片膨胀约 4/3，请据此估算批量大小。
- **结果图复用**：每张生成结果下都有「用作输入」按钮，点击后加入下一轮输入（同一结果图重复点击只加入一次）；发送时客户端经 `GET /result-image` 读回字节并内联发送。
- **错误显示**：界面按错误码显示本地化文案（中/英），服务端 `error` 文本仅作为悬停 `title` 的诊断信息。
- **端点与凭据**：插件不另存。宿主从 loader 的 `llm-pi-ai` 条目读 provider 配置（`loader.entries()`，找不到时回退 `loader.store['llm-pi-ai']`），用 `ctx.credentials.resolve(...)` 解析 `apiKeyEnv`，以 `x-goog-api-key` 发给上游；密钥不回传页面、日志脱敏。
- **会话图片（全历史）**：点「会话图片 N」展开候选面板，合并**当前聊天窗口**与**完整会话日志**里的用户图片附件（宿主 `GET /session-images` 读 `session.v4.jsonl.zstd` / `session.jsonl.zstd`，分帧 zstd 解压，取用户消息 image 块的附件引用，按 `attachmentId` 去重；只返回附件引用，不含图片字节）。点击候选图片加入/移出本轮输入；也可添加本地文件（选择器、拖拽、粘贴），只接受 JPEG/PNG/WebP。所选图片与指令作为本轮 user 消息一起发送；不重放历史轮（Gemini 生图模型要求历史里的 `thoughtSignature` 原样保留，记录里不存），消息流保留在记录里用于展示。
- **悬停大图与去名称**：已选图片 chip 与「会话图片」候选都不再显示图片文件名——有预览只显示缩略图，没有预览时用通用文字「图片」/「Image」。鼠标悬停（或键盘聚焦）候选缩略图时，在面板上方弹出大图预览（最大 240px 高、`object-fit: contain`，移开/失焦消失）。
- **界面（仿原生）**：侧栏按 DSH 原生设计 token（`--dsw-alias-*` / `--dsw-specific-*`）重做，自动适配浅色/深色主题与原生字号、圆角、间距、焦点样式。
- **输出**：生成图片沿用原来的 `land` 路径落盘（`gen-<时间戳>-<序号>.<ext>`，不覆盖，只写工作目录）并在小会话里显示；记录只存文件名引用。
- **记录**：`$DSH_HOME/plugin-data/dsh-gemini-image/generations/<sha256(sessionId)>.json`，原子写，每会话最多 50 条，指令/文本截断到 4000 字符。
- **取消**：生成中发送按钮变为「取消」；点击调用 `DELETE /generations/{id}?sessionId=…`，宿主中止上游请求并落一条 `cancelled` 记录（已输入内容与已选图片保留）。
- **刷新后自动重开**：生图 tab 处于激活状态时刷新页面，插件会自动重新选中该 tab；上次已关闭则不打开，点输入区 dock 的 **生图** pill 即可。
- **路由**（前缀 `/plugins/dsh-gemini-image`，逐请求经鉴权、同源围栏与 JSON 要求）：生图相关：`POST /generations`、`GET /generations?sessionId=…`、`GET /generations/{id}?sessionId=…`、`DELETE /generations/{id}?sessionId=…`（对进行中的生成执行中止，否则删除记录）、`GET /session-images?sessionId=…`（只返回日志中的用户图片附件引用）、`GET/HEAD /result-image?sessionId=…&file=…`（仅限记录引用、位于会话工作目录内、扩展名与 MIME 一致的文件）、`GET /generate-config`；设置页规则配置沿用 `GET/POST /providers`。
- **安全边界**：宿主凭据不落盘——插件不存密钥，宿主从 `llm-pi-ai` 配置读 `apiKeyEnv` 后经 `ctx.credentials.resolve(...)` 在内存解析，只以 `x-goog-api-key` 发给上游，不回传页面、日志脱敏。所有路由以宿主 WebRoute 的 `auth: 'required'` 注册，未认证请求由宿主路由层在进入 handler 前拒绝；插件随后校验同源围栏（`Sec-Fetch-Site` 仅 `same-origin`/`none`；`Origin` 必须等于 `Host`），非 GET/HEAD 要求 `content-type: application/json`（415）。请求体上限：`providers` 1MB、`generations` 64MB（超出 `413 body_too_large`）；上游超时 180 秒、响应上限 96MB、拒绝跟随重定向（`redirect_blocked`）。生成记录只存文件名引用与截断文本（4000 字符），不存图片字节或凭据；`result-image` 以 realpath 校验文件位于会话工作目录内且扩展名与 MIME 一致；`session-images` 只返回附件引用。

## 配置

打开 设置 → **图片直显**（英文界面 Inline Images），区块 id 为 `gemini-image`，仅 Web 平台。

- **概览格**：生效规则数、自定义规则数、仍启用的内置规则、已删除的内置规则。
- **规则列表**：自定义在前、内置在后；行的位置就是匹配优先级；已删除的内置规则单独分组，可恢复。
- **编辑卡**：`id`、`when.host`、`when.hostSuffix`、`when.path`（`/pattern/flags` 字面量或裸正则源码）、`protocol`（`gemini` | `openai` | `anthropic` | `custom`）。选 `custom` 还需至少一条 `images[]`，含 `dataPath`（必填）、`mimePath`（可选）、`encoding`（`base64` | `dataUrl`，可选）。
- **试算区**：粘贴一个 URL，本地按与宿主相同的规则语义（`host` / `hostSuffix` / `path` / `protocol`）算出会命中哪条规则，并逐条给出 ✓/✗ 原因。试算不模拟宿主的本机代理前缀剥离，也不模拟 fetch 层的其它判断。
- **保存栏**：未保存改动计数、放弃、保存。写入前会校验：`id` 必填且不重复；`host` / `hostSuffix` / `path` 至少一项；`path` 必须能编译；`custom` 规则必须有 `dataPath`。

内置规则（按匹配顺序）：

| id | 匹配 | 协议 |
| --- | --- | --- |
| `gemini` | host `generativelanguage.googleapis.com`，path `/(?:stream)?generateContent$/i` | `gemini` |
| `vertex` | host 后缀 `-aiplatform.googleapis.com`，同一 path | `gemini` |
| `openai-chat` | path `/chat/completions$/i` | `openai` |
| `anthropic` | path `/v1/messages$/i` | `anthropic` |

内置 `path` 均带 `/i` 标志，匹配大小写不敏感。

自定义规则排在内置之前；命中第一条即生效，每个请求只用一条规则。

规则经 profile 的 configEditor（cordis 配置层）持久化，不写进插件目录。保存后设置页会提示需要重启插件。

## 已知限制

- **必须重启**：安装、更新、改规则都要重启 DSH（宿主侧是静态装载）。
- **合成帧只对 Gemini**：合成的 `finishReason` 只加给 Gemini 协议的流。
- **实际生效的协议**：真正会在对话流里返回图片的是 Gemini 与 Vertex AI。`openai` 与 `anthropic` 两条提取路径面向响应里确实带图片字段的兼容网关。这两条内置规则只有 `path`、没有 `host`，所以官方 OpenAI / Anthropic 端点上的同路径请求同样会命中——只是这些响应里没有可提取的图片，因此不会落盘。
- **图片类型**：只写 JPEG、PNG、WebP，其它 MIME 一律跳过。
- **存档位置**：会话工作区目录（DSH 为该会话显示的那个文件夹），不是插件自有的目录。模型声明的文件名只有在严格像图片名时才采用，否则插件生成 `gemini-<时间戳>-<序号>.<ext>`。已有文件绝不覆盖：只依次尝试两个候选名，两个都被占用就跳过这张图。
- **拿不到会话工作区**：不写文件。插件刻意拒绝退回到进程 cwd，避免污染。
- **不重复引用**：只比对已落盘的文件名，且只回看模型正文末尾 8192 字符；那里已经写出该文件名时，不再追加引用。
- **纯路径内置规则**：`openai-chat` 与 `anthropic` 会匹配任何主机上的该路径（包括上一条提到的官方端点）。若觉得太宽，可在设置里删除该内置规则，再加一条带 host 的自定义规则。
- **生图小会话跨轮无状态**：每次发送只带本轮图片与指令；更早的轮次留作展示，不重放（Gemini 生图模型要求历史里的 `thoughtSignature` 原样保留，记录不存）。
- **会话图片全历史依赖会话日志**：读 `session.v4.jsonl.zstd` / `session.jsonl.zstd`（分帧 zstd）；日志缺失、格式不同或解压失败时，候选面板只包含当前聊天窗口里能拿到的图片。
- **预览降级**：缺少 `uiConversation.imageUrl` 或图片预览加载失败时，候选与已选 chip 用通用文字「图片」/「Image」占位（仍可勾选/移除），不显示文件名。
- **没有输出模态筛选**：模型目录不标注哪些模型能真正出图；下拉的「可生图 / 可生图（缺凭据）/ 非生图」只是 provider 级提示，不是模型真实能力证明。客户端不按这些标注拦截，可尝试目录内任意模型（工作树后续改动，尚未发布）；服务端仍只接受 `google-generative-ai` 协议，其它协议 provider 的真实请求返回 `400 unsupported_provider`，缺凭据返回 `missing_credential`。放开的是客户端尝试，非 Gemini 协议仍不支持，也不代表其它标注模型一定能出图。
- **本地扩展：`gemini-desktop` 动态中继分支**：`buildGenerateConfig` 与 `runGeneration` 额外兼容通过 `ctx.llm.registerAdapter` 注册的 `gemini-desktop`（无需 `apiKeyEnv`），经 `ctx.llm.stream()` 转发提示词与参考图（`{ type: 'image', mimeType, data }`），并如实保存返回的文本记录（`images: []`），不再报 `400 unknown_provider`。
- **记录保留**：每会话最多 50 条（超出丢最旧），指令/文本截断到 4000 字符；删除记录不会删掉工作区里的图片。
- **记录写入为单进程**：同一会话的生成在进程内串行；两个进程同时写会以后写者为准。
- **诊断**：设 `DSH_GEMINI_IMAGE_DEBUG=1`（或在 `index.js` 同级放一个 `.debug` 文件）后日志写入 `~/.dsh/logs/dsh-gemini-image.log`；2 MB 轮转且只保留上一份 `.1`（轮转失败静默跳过），URL 里的 `key` / `token` / `api_key` 参数会脱敏。

## 文档

- [docs/RELEASE-0.3.1.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/RELEASE-0.3.1.md) — 0.3.1 发布说明：DSH 0.3.0 版本线适配、兼容性变化、修复、安全边界、验证与限制（中文）。
- [docs/HANDOVER.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/HANDOVER.md) — 交接文档：架构、配置、路由与安全、开发调试、发布流程与排查（中文）。
- [docs/UPGRADE-0.3.0.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/UPGRADE-0.3.0.md) — DSH 0.3.0-rc.4 适配审计与迁移清单（中文；适配前只读审计）。
- [docs/RELEASE-CHECKLIST.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/RELEASE-CHECKLIST.md) — 0.3.1 发布前核对清单与待办（中文）。
- [docs/RELEASE-0.3.0.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/RELEASE-0.3.0.md) — 0.3.0 历史发布说明：右侧栏生图小会话、修复项、兼容范围与安全边界（中文）。
- [docs/PLAN-0.3.0.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/PLAN-0.3.0.md) — v0.3.0 计划与实现记录（中文）。
- [docs/UI-SPEC-v0.3.1.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/UI-SPEC-v0.3.1.md) — 侧栏界面规格与原生对齐差异表（规格修订号 v0.3.1，已在 0.3.0 实现；中文）。
- [docs/FIX-0.2.2-ref-undefined.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/FIX-0.2.2-ref-undefined.md) — 0.2.2 设置卡「新建规则」变空白的修复说明（中文）。
- [docs/LICENSE-DECISION.md](https://github.com/baijinjinjin/dsh-gemini-image/blob/main/docs/LICENSE-DECISION.md) — 为什么选 MIT（中文）。

`docs/` 不在 npm tarball 里（在 `files` 白名单之外）；以上链接指向 GitHub 仓库，也可在仓库中阅读。

## 许可证

MIT。见 [LICENSE](LICENSE) 与 [NOTICE](NOTICE)。
