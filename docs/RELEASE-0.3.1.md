# dsh-gemini-image 0.3.1 发布说明

> **历史记录范围**：本文记录已发布的 0.3.1（`d2e9747` / tag `v0.3.1` / npm `0.3.1`，发布提交不包含后续工作树改动）。2026-12-27 起工作树新增的未发布行为（模型标注仅提示、客户端不再按 `imageCapable` / `hasKey` 拦截发送、已保存选择优先恢复等）见 [HANDOVER.md](HANDOVER.md)；本文的已发布哈希、commit、tag 与限制描述保持 0.3.1 历史事实。

> **发布状态（2026-12-24 更新）**：**已发布**（2026-12-24 01:47:28 +0800，npm `latest = 0.3.1`；GitHub `main` 发布提交 `d2e9747`、tag `v0.3.1` 指向该提交，[GitHub Release v0.3.1](https://github.com/baijinjinjin/dsh-gemini-image/releases/tag/v0.3.1) 已创建；发布后文档状态回填为后续独立提交）。2026-12-24 最终验收通过并已签收，随后完成发布。本版本是 **DSH 0.3.0 版本线兼容性发布**：兼容范围已于 2026-12-22 放宽为 `^0.3.0-0`（覆盖整个 0.3.0 版本线），规则保存 400 已修复并回归；已完成 DSH 0.3.0-rc.4 隔离实测、干净 tarball 安装验证、DSH 0.3.0-alpha.1 加载/API 冒烟，以及正式桌面（重启后 pid 2728）真实已登录 UI 侧栏生图端到端验收。判定、限定与证据见 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md)；已发布产物与哈希见 §6。

- 版本：0.3.1（`package.json` 的 `version` 与 `dsh.version` 已同步）
- 日期：2026-12-21（初版）；2026-12-22 更新；2026-12-24 最终验收通过并签收；**2026-12-24 01:47:28 +0800（北京时间）实际发布**
- 上一版本：0.3.0（2026-12-17）
- 包名 / 插件 id：`dsh-gemini-image`；界面名「图片直显」/ Inline Images
- 定位：让 0.3.0 已有功能在 DSH 0.3.0 版本线（`^0.3.0-0`）上继续工作；**不新增功能、协议或模型能力**

## 1. 兼容范围（重要）

| 项 | 0.3.0 | 0.3.1 |
| --- | --- | --- |
| `engines.dsh` / `peerDependencies["@deepseek-ai/dsh"]` | `>=0.2.2-0 <0.3.0-0` | **`^0.3.0-0`**（2026-12-22 由 `^0.3.0-rc.4` 放宽） |
| 宿主 WebRoute 鉴权 | 插件自行调用已移除的 `connection.requestRejection` | 宿主路由层 `auth: 'required'` |
| 客户端元素 | 手写 `Symbol.for('react.element')` 形状 | 宿主 React 19 的 `createElement` |
| 会话附件读取（生图） | 私有 `uiConversation.sessions` | 公开 `sessions.binding()` |
| 插件 Node 声明 | `^22.19.0 \|\| >=24.0.0` | 不变 |

- 本版本**只支持 Web 端**（设置页区块与右侧栏「生图」标签只在 Web 注册）和 DSH `^0.3.0-0`（整个 0.3.0 版本线：`0.3.0-alpha.1`、`0.3.0-rc.1`–`-rc.4`、`0.3.0` 与 `0.3.x` 正式版；拒绝 0.2.x 与 0.4.x）。
- 范围语义：`^0.3.0-0` 等价 `>=0.3.0-0 <0.4.0-0`；覆盖已发布的 0.3.0 预发布 alpha.1、rc.1–rc.4，但后续补丁预发布（如 `0.3.1-alpha.1`）不在范围内。隔离宿主实测覆盖 DSH **0.3.0-alpha.1**（加载、API mount、客户端资源加载、providers/generate-config 200 与未鉴权 401）和 **0.3.0-rc.4**（本轮适配、V-R4/V-R5/V-R7 与干净 tarball 验证）；rc.1–rc.3 未各自独立起宿主，仅做包/源码核对。
- Node 要求由 DSH 宿主决定（如 0.3.0-rc.4 要求 `^24.22.3 || >=26.13.1`）；插件清单的 `engines.node` 仍为 `^22.19.0 || >=24.0.0`。离线自测在 Node v22.23.2、npm 10.9.8 上执行。
- 仍在使用 DSH 0.2.x 的用户请留在 `dsh-gemini-image@0.3.0`；0.3.0 **不能**在 DSH 0.3.0 版本线上加载（宿主兼容检查会拒绝）。

## 2. 变更

| 类别 | 变更 |
| --- | --- |
| 兼容声明 | `package.json` 版本升至 `0.3.1`，`dsh.version` 同步；`engines.dsh` 与 `peerDependencies` 的 `@deepseek-ai/dsh` 统一为 `^0.3.0-0`（2026-12-22 从 `^0.3.0-rc.4` 放宽）；`NOTICE` 同步为 peer `^0.3.0-0`。 |
| 规则保存修复 | `index.js` 的 `normalizeProvider` 不再写入值为 `undefined` 的可选键（空 `when` 数组也不写入），避免 ConfigEditor 将配置序列化进 YAML 再深比较时因丢键误报 `overridden` 400；设置页自定义规则保存/刷新/删除恢复通过。`selftest.mjs` 新增 2 条 H-7 回归断言，总数 116 项。 |
| 路由鉴权 | `index.js` 注册 WebRoute 时传 `auth: 'required'`，删除插件内 `authRejection` 与旧 `connection.requestRejection` 调用（以及旧的 503 `auth_unavailable` 分支）。未认证请求由宿主路由层在 handler 之前拒绝；插件保留同源围栏（`Sec-Fetch-Site` / `Origin` 与 `Host`）、Content-Type 与路由参数校验。 |
| React 19 客户端 | `client.js` 的 `h` 委托给 `require('react').createElement`，不再伪造 legacy React element；`ref`、`defaultProps`、`children` 的处理交回 React。React runtime 不可用时明确抛 `dsh-gemini-image: React runtime unavailable`。宿主 React hooks 仍从同一运行时取得。 |
| 会话附件（生图输入） | 从 `ctx.get('uiConversation').sessions` 改为公开的 `ctx.get('sessions').binding(sessionId)`；缺少 `sessions` / `binding` / `session` / `readAttachment`，或附件接口 `res.ok === false` 时明确报错。 |
| 保持不变的接口面 | 客户端模块 id `dsh-gemini-image`、inject `[slots, locale]`；设置页 `settings.section`；`sidebarRightTabs`、`sidebar.right.pane.tab`、composer dock；`useChat`、`modelDirectories`、`locale`、共享样式；宿主侧 `sessions` 注入取工作目录；模型目录、凭据复用、规则匹配与结果落盘逻辑均未改。 |
| 测试 | `selftest.mjs` 从 93 项扩至 **116 项**：3 项绑定旧 `connection.requestRejection` 的鉴权断言按宿主路由鉴权模型等价改写，新增/改写共 24 项；2026-12-22 修复规则保存时再新增 2 条 H-7 回归断言，并把版本范围断言同步为 `^0.3.0-0`。新增负向断言覆盖 React runtime 缺 `createElement`、缺 `sessions`/`binding`、附件接口 `res.ok=false`、配置无 `undefined` 键与空 `when` 数组。 |
| 文档 | 新增本发布说明；新增 `docs/UPGRADE-0.3.0.md`（只读适配审计，文首补事后状态）；重写 `docs/RELEASE-CHECKLIST.md` 为 0.3.1 发布门禁；`docs/HANDOVER.md` 同步版本、日志路径、验收状态与文档索引；`docs/RELEASE-0.3.0.md` 标注历史状态并修正插件 id；双语 README 的安装命令、要求与文档索引同步。 |

## 3. 安全边界

- 所有 `/plugins/dsh-gemini-image/*` 请求先由宿主 WebRoute 的 `auth: 'required'` 做登录态鉴权，再由插件做同源围栏校验。
- 不新增网络入口、不改变上游目标、不引入运行时依赖，也不在包内携带密钥。写文件仍用独占创建（`wx`，冲突换名）；路径穿越、非白名单 MIME、超大响应与上游重定向继续按 0.3.0 的边界拒绝。
- 请求体上限 64MB、上游响应上限 96MB、上游 fetch 超时 180 秒；被动直显的 SSE 提取分支在 64MB 处截断，JSON 分支超过 64MB 不解析/不改写，原样透传。
- 日志中的 `key`/`token`/`api_key` 查询参数继续脱敏；日志开关与 2MB 轮转不变。**发布 token 不写入仓库、文档或聊天记录**。

## 4. 验证（2026-12-21 离线；2026-12-22 增补；2026-12-24 最终验收）

| 检查 | 结果 |
| --- | --- |
| `node --check index.js`、`client.js`、`selftest.mjs`、`lib/generate.js`、`lib/protocols.js`、`lib/records.js` | 全部通过，exit 0 |
| `node selftest.mjs` | **116 PASS / 0 FAIL**，exit 0（见上节测试变更） |
| `npm pack --dry-run --json` | 13 个文件，白名单与 0.3.0 一致：`LICENSE`、`NOTICE`、`README.md`、`README.zh.md`、`client.js`、`cordis.patch.yml`、`index.js`、`lib/generate.js`、`lib/protocols.js`、`lib/records.js`、`locale/en.json`、`locale/zh.json`、`package.json`；`docs/` 与 `selftest.mjs` 不在包内 |
| `git diff --check` | exit 0 |
| 隔离 DSH 0.3.0-rc.4 实测（历史隔离证据，非正式签收） | `.dsh-t7`：V-R4（设置页规则 CRUD、中英文）、V-R5（右侧栏打开/切换/刷新）、V-R7（附件读取与生图输入、失败降级、全历史/无日志降级）通过；全新 `clean2` home：tarball 安装、启动、API/UI 规则保存、刷新与重启持久化通过（2026-12-22；见清单 §3.4） |
| 版本范围冒烟（隔离 DSH 0.3.0-alpha.1） | 全新临时 home 安装新 tarball 后宿主加载工作树插件、API mount、客户端资源加载；`providers`/`generate-config` 带 cookie 200、未鉴权 401、无会话 `generations` 400（预期）；见清单 §3.4.5 |
| 真实桌面宿主端到端（正式 desktop，重启后 pid 2728） | **2026-12-24 最终验收通过并签收**（V-R1–V-R8，判定与限定见 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md) §3）。正式 desktop 于 2026-12-23 23:54:37 +0800 重启：pid 2728，监听 62375/8326，旧 49797 已关闭；`plugin_manager` 显示 `active`，入口 symlink 指向工作树，版本 0.3.1 兼容 `^0.3.0-0`。已登录正式 UI 真实侧栏生图成功：模型下拉显示 `google · Nano Banana 2 Lite · 可生图`，提示词「生成一张纯白背景的极简扁平插画：画面正中央只有一个蓝色圆形，边缘清晰，不要文字，不要其它物体。」；正式记录 `gen-my0dgrcd-bd213c`（status `ok`、provider `google`、model `gemini-3.1-flash-lite-image`、durationMs 5591、image `gen-1798044832677-0.jpg`、JPEG 240290 B、sha256 `271be9cf…`），`~/.dsh/plugin-data` 下新增对应记录文件 `fe19f285….json`；点击「用作输入」出现输入 chip 的移除按钮。离线证据：11 条检查全部 exit 0，`selftest` 116 PASS / 0 FAIL，`npm pack` 13 个文件 83987 B。证据目录 `.tmp/final-acceptance-20261224`（未跟踪，勿入库） |

2026-12-24 最终验收通过并已签收（V-R1–V-R8），正式桌面端不再是发布阻塞项；以下限定如实保留：

- **V-R3（通过，有限定）**：实现审计 + 离线断言；正式已登录会话的跨源请求未单独重放，同源真实写请求成功——不得表述为正式跨源 403 实测。
- **V-R6 模型范围**：正式实测模型为 **Nano Banana 2 Lite**（`google/gemini-3.1-flash-lite-image`，见上表）；**Nano Banana 2**（`google/gemini-3.1-flash-image`）为此前隔离实测：`gen-mxzuxwlf-360c77`，189964 B，1408x768，结果复用/悬停预览通过。
- **V-R8（通过）与 `[DONE]` 边界**：此前隔离普通聊天真实 `inlineData` 落盘显示；本轮受控 mock 上游缺 `finishReason` 时插件只追加 1 个合成 `STOP`，对照已有 `STOP` 不重复；真实 pi-ai@1.9.0 / @google/genai@3.6.1 适配器受控：有 `STOP` 正常 `done`（rawStopReason `STOP`），完全无 `STOP` 报 `Google stream ended without a finish reason`；真实 Gemini 流尾帧为原生 JSON 带 `finishReason`、无 OpenAI 式 `[DONE]`。已知非阻塞兼容边界：若上游发 `[DONE]`，该 SDK 报 `Unexpected token 'D'` 且不消费后续帧；非本轮真实 Gemini 路径，未改源码。
- **V-R4 / V-R5 / V-R7**：正式 V-R4 设置页复用同一工作树隔离全量 CRUD 证据；V-R5 为正式侧栏 UIA 渲染；V-R7 历史面板正式显示会话图片 2，隔离全量证据保留。
- 开发/自测环境为 Node v22.23.2、npm 10.9.8、Windows。旧隔离证据保留在 `.tmp/team-gemini21`。

## 5. 安装与升级

要求：DSH `^0.3.0-0`（整个 0.3.0 版本线，含 alpha.1、rc.1–rc.4 与 0.3.x 正式版；Node 要求由 DSH 自身声明，如 0.3.0-rc.4 要求 `^24.22.3 || >=26.13.1`）；插件清单 Node `^22.19.0 || >=24.0.0`。Web 端。

```bash
# 从 npm（0.3.1 已发布）
dsh plugin --profile web add dsh-gemini-image@0.3.1

# 从 GitHub 仓库
dsh plugin --profile web add github:baijinjinjin/dsh-gemini-image

# 从 npm pack 产出的本地 tarball
dsh plugin --profile web add ./dsh-gemini-image-0.3.1.tgz
```

- `--profile` 换成你实际运行的 profile（示例用 `web`）；安装/更新后**必须重启 DSH**，因为宿主半边在启动时静态装载。
- 从 0.3.0 升级：先将 DSH 升到 0.3.0 版本线中的任一受支持版本，再用原安装来源就地重装 0.3.1（npm / GitHub / 本地 tarball / `link:`），然后重启。配置与已保存的生图记录格式未变，无需迁移。
- 回退：0.3.1 不能降级运行在 DSH 0.2.x 上；回退到 0.3.0 需同时回到 DSH `>=0.2.2-0 <0.3.0-0` 的宿主。`docs/` 不在 npm tarball 中，文档从仓库阅读。

## 6. 发布产物、已知限制与后续事项

- **发布已完成（已无发布阻塞项）**：2026-12-24 最终验收通过并签收（V-R1–V-R8，限定见 §4）后，已完成 commit / tag `v0.3.1` / push / npm publish 及发布后核对（npm `latest`、tarball 哈希与包清单；记录见 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md) §4–§5）。插件市场条目由 cron 刷新，属非阻塞后续（见本节末尾）。
- **已发布与可追溯产物（2026-12-24）**：
  - **npm**：`dsh-gemini-image@0.3.1` 已发布，北京时间 **2026-12-24 01:47:28 +0800**（registry `time["0.3.1"] = "2026-12-23T17:47:28.008Z"`），`dist-tags.latest = 0.3.1`（最终状态）；发布账号 `baijinjinjin`（`npm whoami`，不记录任何凭据）。
  - **tarball**：<https://registry.npmjs.org/dsh-gemini-image/-/dsh-gemini-image-0.3.1.tgz>，下载 **83987 B**，**13 个文件**，unpackedSize **297654**；shasum `97fe9d12985487430141bfcd86be50a821f9c41e`；integrity `sha512-E5gt2PismySXriTfAtAvXw4H7YMFrpFWY5bNULaoHP8n/2OoXQaAHLx4KTfJrjhwIv8mMW+sPELxQfm2VHTewQ==`。
  - **包清单核对**：`engines.dsh` 与 peer `@deepseek-ai/dsh` 为 `^0.3.0-0`；`engines.node` 为 `^22.19.0 || >=24.0.0`；无 `dependencies` / `scripts` 字段。
  - **Git**：发布提交 `d2e97477cb0c30fd810673f33fed8900f7f6930f`（短 `d2e9747`，`main` 发布时 HEAD，已 push `origin main`；提交时间 2026-12-24T01:36:26+08:00，subject `release: v0.3.1 for DSH 0.3.0 line`）；注释 tag `v0.3.1` 已创建并推送、指向该提交（不回写、不改指向）。[GitHub Release v0.3.1](https://github.com/baijinjinjin/dsh-gemini-image/releases/tag/v0.3.1) 已创建，非草稿、非预发布。
  - **发布后文档状态**：本说明与交接、清单文档的状态回填是**发布后的独立文档提交**（后续提交），不包含在发布提交 `d2e9747` 内，也不改变 `v0.3.1` tag 的指向。
  - **提交卫生（仍适用）**：禁止 `git add -A`；`.tmp/` 未跟踪、未忽略，约 793 MB 且含敏感文件，后续提交只显式暂存目标文档。
- **0.2.x 不兼容**：0.3.1 只接受 DSH `^0.3.0-0`（整个 0.3.0 版本线）；0.2.x 用户留在 0.3.0。
- 以下 0.3.0 限制保持不变（详见 [RELEASE-0.3.0.md](RELEASE-0.3.0.md)）：
  - 跨轮无状态：每次发送只带本轮图片与指令；更早轮次只展示、不重放。
  - 生图能力按 provider 判断（`imageCapable`，provider 级）；非 `google-generative-ai` provider 返回 `400 unsupported_provider`。
  - 会话图片全历史依赖 `session.v4.jsonl.zstd` / `session.jsonl.zstd`；日志缺失、格式不同或解压失败时只显示当前聊天窗口内的图片。
  - 预览无 `uiConversation.imageUrl` 或失败时用「图片」/「Image」占位，仍可勾选/移除。
  - 每会话最多 50 条记录（丢最旧），文本截断 4000 字符；删除记录不删工作区图片。
- 生成图片不自动清理；请求体 64MB、响应 96MB、超时 180 秒、上游重定向拒绝。
- **已知非阻塞兼容边界（V-R8）**：若上游发 OpenAI 式 `[DONE]`，真实 Gemini SDK 适配器报 `Unexpected token 'D'` 且不消费后续帧；真实 Gemini 流尾帧为原生 JSON 带 `finishReason`，不走该路径，未改源码。验收限定（V-R3 未单独重放正式跨源请求、正式已测 Nano Banana 2 Lite / 隔离测 Nano Banana 2 等）见 §4。
- **发布后市场同步（非阻塞）**：npm 已发布，插件市场由 cron（UTC 02:23 / 北京 10:23）按 npm 更新；市场条目的旧文案不会随 cron 自动改写，需要另提 awesome 仓库 PR（不阻塞本次发布）。

## 7. 相关文档

- [HANDOVER.md](HANDOVER.md) — 交接与开发/调试/发布流程
- [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md) — 0.3.1 发布门禁、真实验收矩阵、实际发布记录与发布后指南
- [UPGRADE-0.3.0.md](UPGRADE-0.3.0.md) — DSH 0.3.0-rc.4 适配审计与迁移依据
- [RELEASE-0.3.0.md](RELEASE-0.3.0.md) — 0.3.0 历史发布说明（旧兼容范围与旧鉴权方式仅适用于 0.3.0）
- [UI-SPEC-v0.3.1.md](UI-SPEC-v0.3.1.md) — 侧栏 UI 规格（规格修订号 v0.3.1，非插件版本）
- [../README.zh.md](../README.zh.md) / [../README.md](../README.md) — 用户向说明
