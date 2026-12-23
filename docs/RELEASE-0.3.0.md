# dsh-gemini-image 0.3.0 发布说明

> **历史发布说明（0.3.0，2026-12-17）**：本文的兼容范围（DSH `>=0.2.2-0 <0.3.0-0`）与 `connection.requestRejection` 鉴权方式只适用于 0.3.0。0.3.1 已适配并声明支持 DSH `^0.3.0-0`（整个 0.3.0 版本线），鉴权改由宿主 WebRoute `auth: 'required'` 完成；当前版本见 [RELEASE-0.3.1.md](RELEASE-0.3.1.md)。

- 发布日期：2026-12-17
- 上一版本：0.2.2
- 包名：`dsh-gemini-image`（DSH 插件 id `dsh-gemini-image`，设置页区块 id `gemini-image`，界面名「图片直显」/ Inline Images）

0.3.0 的主要变化是新增右侧栏「生图」小会话（一个自包含的生图聊天面板，复用 DSH 的模型目录与宿主凭据），并按 DSH 原生设计系统重做了侧栏界面。原有的聊天图片直显、规则配置与图片落盘行为保持不变。

## 兼容范围

| 项 | 要求 |
| --- | --- |
| DSH | `>=0.2.2-0 <0.3.0-0`（`engines.dsh` 与 `peerDependencies` 中的 `@deepseek-ai/dsh` 一致） |
| Node.js | `^22.19.0 || >=24.0.0` |
| 平台 | Web（设置卡与右侧栏 tab 只在 Web 端注册） |

- 0.3.0 将 DSH 下限统一为 `>=0.2.2-0`（0.2.2 中 `engines.dsh` 还带有重复的 `>=0.2.0-rc.1` 范围）；更早的 DSH 0.2.x 请继续使用 0.2.2。
- 原有规则配置、内置规则、图片落盘/内联渲染路径保持兼容，无需迁移。
- `sidebarRight` / `sidebarRightTabs` 服务不存在时，生图 pill 与 tab 静默跳过，图片直显与设置卡照常工作。

## 新增功能

### 1. 右侧栏「生图」小会话

- 输入区 dock 的「生图」pill（英文界面为 **Image**）打开右侧栏标签页（tab 类型 `dsh-gemini-image`）。标签页是一个独立的小会话，**不会往主对话写入任何内容**。
- 多轮消息流：每轮提交提示词 + 本轮选中的图片；生成的图片直接显示在记录卡里，记录随会话保留。
- 结果图：每张图下方有「用作输入」按钮，点击后加入下一轮输入（按文件去重）；生成中发送按钮变为「取消」，宿主中止上游请求并落一条 `cancelled` 记录，已输入内容与已选图片保留；删除记录不删除工作区里的图片。
- 结果落盘：沿用原有 `land` 路径，文件名 `gen-<时间戳>-<序号>.<ext>`，不覆盖已有文件，只写入会话工作目录。
- 刷新页面后：如果刷新前生图 tab 处于激活状态，侧栏就绪后会自动重新选中（约 9 秒内重试）；上次已关闭则不自动打开，点 dock 的 **生图** pill 即可。
- 记录文件：`$DSH_HOME/plugin-data/dsh-gemini-image/generations/<sha256(sessionId)>.json`，原子写，每会话最多 50 条，提示词/文本截断到 4000 字符。

### 2. 模型选择复用 DSH 模型目录

- 模型列表来自当前会话的 DSH 模型目录（`modelDirectories.directoryFor(sessionId)`），包括提供方、模型名与模型声明的推理等级；不另建模型配置，也不改会话的当前模型。
- 选择状态独立保存在浏览器 `localStorage`，刷新后恢复上次的 provider / model / effort。
- 宿主 `GET /generate-config` 按 provider 返回 `imageCapable`（`api === 'google-generative-ai'` 且声明了 `apiKeyEnv`）与 `hasKey`（宿主凭据可解析），同时返回 `id` / `displayName` / 模型 id 列表；**不返回端点与密钥**。
- 下拉据此标注「可生图 / 可生图（缺凭据）/ 非生图」，默认优先选择可生图且已有凭据的模型（id/name 含 `image`、`nano-banana`、`banana`、`imagen` 的靠前）。
- 手动选择非生图模型时发送前在本地提示；宿主仍只允许 `api` 为 `google-generative-ai` 的 provider（支持自定义 `baseURL`），否则返回 `400 unsupported_provider`。

### 3. 会话图片全历史

- 「会话图片 N」按钮展开候选面板：合并「当前聊天窗口内的图片」与「完整会话日志里的用户图片附件」，按 `attachmentId` 去重。
- 历史来自宿主 `GET /session-images?sessionId=…`：读取该会话的日志文件（`session.v4.jsonl.zstd` / `session.jsonl.zstd`，按帧解压），收集 `user/message` 中 image 块携带的附件引用并去重，**只返回附件引用，不返回图片字节**；日志不存在或无法读取时返回空列表。
- 点击候选图片可加入/移出本轮输入；也支持添加本地文件（文件选择器、拖拽、粘贴，JPEG/PNG/WebP）。客户端不设图片张数或字节上限，只保留服务端 `POST /generations` 的 **64MB 请求体硬上限**（协议边界，超出返回 `413 body_too_large`）；base64 会让图片膨胀约 4/3。

### 4. 悬停大图

- 在会话图片候选面板中，鼠标悬停（或键盘聚焦）某张缩略图时，在面板上方弹出该图片的大图预览：最大 240px 高、`object-fit: contain`，移开或失焦即消失；不挤占候选列表的布局。
- 预览通过 DSH 的 `uiConversation.imageUrl` 获取；拿不到预览时该图片仍可勾选。

### 5. 去名称

- 已选图片 chip 与「会话图片」候选缩略图**不再显示图片文件名**。
- 有缩略图时只显示缩略图；没有预览时用通用文字「图片」/「Image」占位（`sideImage`）。移除按钮仍带「移除」提示。

### 6. UI 仿原生

- 右侧栏改用 DSH 的设计 token（`--dsw-alias-*` 与 `--dsw-specific-*`：`bg-base`、`input-major`、`selector`、`specific-bubble` 等），浅色/深色主题自动适配；移除了不存在的 token 与硬编码浅色 fallback。
- 排版与原生对齐：正文 14/24；用户气泡圆角 20px；结果图 20px 圆角 + 0.5px 细边；输入卡 28px 圆角、无边框、elevation-soft 阴影；工具行控件 28px；24×24 方形缩略图（8px 圆角）、meta 12/24 与提示 12/18；空态 56px 方块 + 40px ✦；键盘 `focus-visible` 样式与 `prefers-reduced-motion` 降级。
- 业务行为不变：发送/取消、模型与强度下拉、结果复用、删除、会话图片面板、选择状态等保持原逻辑。规格与差异表见 [UI-SPEC-v0.3.1.md](UI-SPEC-v0.3.1.md)。

## 修复项

### 0.3.0 开发/评审期间修复

- **F1**：修复在真实 DSH 0.2.2-rc.5 上读不到 `llm-pi-ai` provider 配置的问题——改为遍历 `loader.entries()` 查找 `llm-pi-ai` 条目，`loader.store['llm-pi-ai']` 仅作旧版/测试回退；`/generate-config` 能返回真实 provider 清单。
- **F2**：修复刷新后无法恢复上次选择——恢复时比较 `item.model.id`，并兼容 `current.model` 为字符串或对象两种形状。
- **F3**：新增生成取消——生成中按钮变为「取消」，调用 `DELETE /generations/{id}` 中止上游并落一条 `cancelled` 记录；保留已输入指令与已选图片。
- **F4**：修复附件读取失败显示「未知错误」——改为提示「附件读取失败，请重新添加图片」。
- **O1**：刷新后自动重开生图 tab（仅在刷新前处于激活状态时；约 9 秒内重试）。若 DSH 刷新后已销毁该 tab，仍需手动点 pill。
- **R1**：移除客户端 6 张 / 12MB 的人为限制与相关提示，只保留服务端 64MB 请求体硬上限。
- **R2**：修复默认模型选择——按 `imageCapable` / `hasKey` 标注并自动选中生图模型；手选非生图模型后不再被自动覆盖，但发送前提示。
- **R3**：修复切换会话时的串扰——在途生成的结果、错误与取消状态绑定发起时的会话，不写入新会话。
- **R4**：修复错误提示直接显示服务端原文——服务端错误码映射为本地化文案（中/英），`error` 文本仅作悬停 `title` 的诊断信息。
- **R5**：结果图支持「用作输入」（经 `/result-image` 读回字节、校验 MIME 并内联；按文件去重）。

### 界面与兼容

- 修复侧栏 WIP 中的主题问题：不存在的 `--dsw-alias-bg-l1/l2/l3` token、错误的品牌蓝与灰色 fallback、深色主题下不协调的固定颜色。
- 修复与原生不一致的 13px 字号、14/14/4/14 气泡圆角、12px 结果图圆角、缺失的键盘焦点样式、窄栏溢出等问题（逐项对应 [UI-SPEC-v0.3.1.md](UI-SPEC-v0.3.1.md) §5）。
- `engines.dsh` 与 `peerDependencies` 的 DSH 范围统一为 `>=0.2.2-0 <0.3.0-0`。

## 安全边界

- **宿主凭据不落盘**：插件不存储、不复制任何模型凭据。宿主从 `llm-pi-ai` 的 provider 配置中读取 `apiKeyEnv`，经 `ctx.credentials.resolve(...)` 在内存中解析；密钥只以 `x-goog-api-key` 发给上游，不回传页面，日志中的 `key` / `token` / `api_key` 参数脱敏。`/generate-config` 只给出 `hasKey` 布尔值，不返回密钥或端点。
- **路由鉴权**：所有插件路由（前缀 `/plugins/dsh-gemini-image`）逐请求执行：① `connection.requestRejection`（鉴权服务缺失时 `503 auth_unavailable`，fail-closed；拒绝时返回其状态码，默认 403）→ ② 插件自己的同源围栏（`Sec-Fetch-Site` 只允许 `same-origin` / `none`；`Origin` 必须与 `Host` 一致）→ ③ 非 GET/HEAD 请求必须为 `content-type: application/json`（415）。
- **路由清单**：`GET/POST /providers`（设置页规则配置，请求体上限 1MB）、`GET /generate-config`、`GET/POST /generations`（请求体上限 64MB，POST 生成）、`GET/DELETE /generations/{id}`、`GET /session-images`（仅返回附件引用）、`GET/HEAD /result-image`（仅服务记录引用、位于会话工作目录内、扩展名与 MIME 一致的文件，64MB 上限）。
- **上游约束**：只允许 `google-generative-ai` provider（自定义 `baseURL` 可用）；请求不跟随重定向（`redirect: 'manual'`，3xx 记 `redirect_blocked` / 502）；超时 180 秒；上游响应上限 96MB。生成失败会落一条 `status: 'error'` 的记录（含错误码）。
- **本地数据**：生成记录只存文件名引用与截断后的指令/文本，不存图片字节与凭据；`session-images` 只读该会话日志中的附件引用，不返回会话正文；生成图片只写会话工作目录（拿不到工作目录时不写，不退回进程 cwd）；删除记录不删图片。

## 安装与升级

```bash
# 从 npm 安装/升级
dsh plugin --profile web add dsh-gemini-image

# 从 npm pack 产出的本地 tarball 安装
dsh plugin --profile web add ./dsh-gemini-image-0.3.0.tgz
```

`--profile` 换成实际运行的 profile。**安装或更新后必须重启 DSH**（宿主侧在启动时静态装载）；随后刷新浏览器页面以加载新版客户端界面。`docs/` 不在 npm tarball 内（`files` 白名单之外），请在仓库中阅读。

## 验证

- `node --check index.js client.js lib/generate.js lib/records.js selftest.mjs`：通过。
- `node selftest.mjs`：**93 项 PASS**（2026-12-17 对当前工作树运行）。
- 自测覆盖：请求白名单与图片提取、记录持久化/上限/非法 id、Web API 鉴权/同源/body 上限/未知 provider、删除与取消、`result-image` 路径穿越拒绝、拒绝重定向、`DICT` 与 locale 中英 165 键一致、客户端能力标注/默认模型/会话绑定/错误码映射/结果复用等。
- 真实 Gemini 出图链路在计划阶段 spike 中验证（见 [PLAN-0.3.0.md](PLAN-0.3.0.md) §9.5）；发布前检查（打包、tag、npm 同步）由发布流程单独执行。

## 已知限制

- **跨轮无状态**：每次发送只带本轮图片与指令；更早的轮次留作展示，不重放（Gemini 生图模型要求历史里的 `thoughtSignature` 原样保留，记录中不存）。
- **生图能力按 provider 判断**：DSH 模型目录没有输出模态字段；`imageCapable` 为 provider 级标注，非 `google-generative-ai` 的 provider 发送时返回 `400 unsupported_provider`。
- **会话日志格式**：会话图片全历史依赖 `session.v4.jsonl.zstd` / `session.jsonl.zstd`；日志缺失、格式不同或解压失败时，候选面板只显示当前聊天窗口内能拿到的图片。
- **预览降级**：没有 `uiConversation.imageUrl` 或图片预览加载失败时，候选与已选 chip 用通用「图片」/「Image」占位，仍可勾选/移除。
- **记录保留**：每会话最多 50 条（超出丢最旧），指令/文本截断到 4000 字符；删除记录不删工作区图片；记录写入为单进程（同一会话进程内串行，多进程后写者为准）。
- **上限**：请求体 64MB（超出 `413 body_too_large`）、上游响应 96MB、超时 180 秒、上游重定向被拒绝；生成图片不自动清理。

## 文档

- [PLAN-0.3.0.md](PLAN-0.3.0.md) — v0.3.0 计划、实现记录与修复记录（中文）
- [UI-SPEC-v0.3.1.md](UI-SPEC-v0.3.1.md) — 侧栏 UI 规格（对齐 DSH 原生设计，中文）
- [FIX-0.2.2-ref-undefined.md](FIX-0.2.2-ref-undefined.md) — 0.2.2 设置卡「新建规则」变空白的修复说明（中文）
- [LICENSE-DECISION.md](LICENSE-DECISION.md) — 为什么选 MIT（中文）
