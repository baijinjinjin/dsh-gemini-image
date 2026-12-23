# dsh-gemini-image 适配审计：DSH 0.3.0-rc.4

> **事后状态（2026-12-21 发布准备；2026-12-22 更新）**：本文是适配前的只读审计，保留为迁移依据；第 4 节迁移清单已在 0.3.1 工作树落地。**2026-12-22 最终兼容声明进一步放宽为 `^0.3.0-0`（整个 0.3.0 版本线）**；本文中以 `0.3.0-rc.4` 为下界的 `^0.3.0-rc.4` 建议是当时已安装宿主的审计结论，保留为历史依据。实现、验证摘要与已知限制见 [RELEASE-0.3.1.md](RELEASE-0.3.1.md)，交接与发布门禁见 [HANDOVER.md](HANDOVER.md) 与 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md)。第 5.2 节 V-R1–V-R8 的正式桌面项仍未签收；离线 `selftest.mjs` 与隔离宿主验证不等价于正式桌面签收。

- 任务：`t1`（researcher），2026-12-21。
- 性质：只读审计。未启动/重启宿主、未打开真实 UI、未运行 selftest、未修改插件生产代码、`package.json`、profile 或宿主安装目录；唯一写入是本文件。
- 路径常量（下文用这些前缀，均为本机安装/仓库的实际路径）：
  - `PLUGIN` = `C:\Users\Administrator\.dsh\plugins\dsh-gemini-image`
  - `DSH_PKG` = `D:\DSH\DSHharness\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh`
  - `PKGS` = `D:\DSH\DSHharness\resources\app.asar\dsh\node_modules\@deepseek-ai`
  - `GUIDES` = `DSH_PKG\docs\upgrade-guide`

## 0. 结论摘要

**不是“只改版本号”的升级。** 本机 `@deepseek-ai/dsh` 精确版本是 `0.3.0-rc.4`（`DSH_PKG\package.json:4`）。插件 `dsh-gemini-image@0.3.0` 的使用面中，有 **2 个 P0 会在 0.3.0-rc.4 上必然失效**，外加 **兼容声明被宿主拒绝**：

| 级别 | 编号 | 结论 | 影响 |
|---|---|---|---|
| P0 | M-1 | `engines.dsh: ">=0.2.2-0 <0.3.0-0"` 不包含 `0.3.0-rc.4`；`engines.dsh` 单独决定兼容性 | 宿主以 `incompatible-version` 拒绝启用插件（`dsh-version.md` 规则） |
| P0 | H-5 | `index.js:995` 调用 `connection.requestRejection(...)`，但该方法在 0.3.0-rc.4 已不存在；`authRejection` 退化为恒返回 503 `auth_unavailable` | 插件全部 HTTP API（providers、generate-config、generations、result-image）不可用，设置页与图片功能失效 |
| P0 | C-2 | `client.js:29-34` 用 `Symbol.for('react.element')` 手工构造元素；目标 Web/Desktop shell 已是 React 19.3.1，React 19 对 legacy element symbol 直接抛 error #525 | 即使插件能加载，全部插件 UI（设置页、composer 按钮、右侧栏）渲染崩溃 |
| P2 | C-10 | `uiConversation.sessions` 在目标里是 TypeScript `private` 字段（运行时仍存在） | 当前可用但耦合私有实现；建议迁移到公开的 `sessions` 服务 |

其余 Host 事件（`llm-pi-ai/request-headers`、`llm/stream`）、config 保存、credentials、loader、会话日志 v4 读取、客户端 slots/sidebarRight/locale/modelDirectories/共享样式等，逐项核对后**保持兼容**，详见第 2 节。

**官方版本声明建议（当时以 0.3.0-rc.4 为下界；最终 0.3.1 放宽为 `^0.3.0-0`，详见文首事后状态）**：`engines.dsh` 与 `peerDependencies.@deepseek-ai/dsh` 改为 `"^0.3.0-rc.4"`（详见第 3 节）。

---

## 1. 宿主版本、规则与官方指南处置

### 1.1 版本与文档事实

| 项 | 值 | 证据 |
|---|---|---|
| 运行中安装的 `@deepseek-ai/dsh` | `0.3.0-rc.4` | `DSH_PKG\package.json:4` |
| 目标宿主 Node 要求 | `^24.22.3 \|\| >=26.13.1`（本表内竖线按字面） | `DSH_PKG\package.json:194-196` |
| 上次明确验证的版本 | `0.2.2-rc.5` | 任务上下文提供；本次未重新验证旧宿主 |
| 插件版本 | `dsh-gemini-image@0.3.0` | `PLUGIN\package.json:3` |
| 官方升级指南索引 | `GUIDES\README.md`（408 行） | 安装包内存在 |
| 官方升级指南目录总数 | 安装包共 283 篇指南；本次适用链路 8 个版本目录、97 篇 | 见 1.3 |
| `v0.3.0-rc.3` / `v0.3.0-rc.4` 指南目录 | **不存在**；最新版本目录是 `v0.3.0-rc.2` | 已枚举 `GUIDES` 目录 |

**指南文件缺失声明**：0.3.0-rc.4 安装包没有 `v0.3.0-rc.3`/`v0.3.0-rc.4` 的升级指南目录，索引也没有 rc.3/rc.4 的小节。按 `upgrading.md`，本次审计对“指南未覆盖的 0.3.0-rc.4 表面”直接以**目标安装源码**为证据逐项核对（见第 2 节），没有用其他版本的说明来猜测。

### 1.2 遵循的 dsh-doc 规则

规则文件位于 `PKGS\dsh-agent-preset\skills\dsh-doc\references\`（`upgrading.md`、`dsh-version.md`、`locate-docs.md`）。

`upgrading.md` 要点（本次执行口径）：

- 目标版本 = 运行中的安装版本；起始版本 = 上次验证的**精确**版本（manifest 里的 range 只用于找候选，不能当起始版本）。
- `upgrade-guide/v<T>/` 表示**从发布版 vT 升级到其下一个版本**，`vT` 是左侧版本，不是目标版本。
- released 起始 `vA` 到 released 目标 `vB`：阅读 `vA` 起、到 `vB` 之前（不含）的目录。
- 目标是预发布/构建版本 `vB`：`vB` 目录下记录的是 vB **之后**才破坏兼容的变更，可能目标已包含；起始是构建版 `vA` 时，vA 下的指南也可能已包含在目标中。两种情况都必须以目标代码核对。
- 只阅读会改变受影响 surface 的 `guide.zh.md` / `guide.md`；报告必须列出读过与跳过的项及理由。指南或文档目录不存在时明确说明，不得凭记忆回答。

因此：起点 `0.2.2-rc.5`，目标预发布 `0.3.0-rc.4` → 遍历 `v0.2.2-rc.5`、`v0.2.3-alpha.1`、`v0.2.3-alpha.2`、`v0.2.3-alpha.3`、`v0.2.3-alpha.4`、`v0.3.0-alpha.1`、`v0.3.0-rc.1`、`v0.3.0-rc.2`，并逐项对照 0.3.0-rc.4 源码。

`dsh-version.md` 要点：

- `engines.dsh` 使用 SemVer 范围；**以运行版本为下界时，必须原样带上预发布后缀**。例如运行版本是 `0.2.2-alpha.2` 时，`^0.2.2` 不含预发布、会拒绝该版本，`^0.2.2-alpha.2` 可以接受它，也接受 `0.2.2-rc.1`、`0.2.2`、`0.2.9`，但不接受 `0.3.0`。
- `engines.dsh` 存在时**只听它**，宿主忽略 `peerDependencies` 里的 `@deepseek-ai/dsh*` 范围；没有 `engines.dsh` 时才检查 `peerDependencies` 中每个 `@deepseek-ai/dsh` / `@deepseek-ai/dsh-*` 的 range。
- `engines.dsh` 为空、无效或 `workspace:*` → 拒绝所有版本；非字符串或格式错误 → 拒绝；完全未声明 → 任意版本都加载。
- 拒绝码是 `incompatible-version`，携带 `runtimeVersion` 与 `requirements`。
- 官方原文要求修正版本范围，而不是给正在编写的插件申请 version exemption。**exact-version exemption 只绕过版本闸门，不能修复 H-5（HTTP API 恒 503）或 C-2（React 19 崩溃），本任务也不得以它替代适配。**

### 1.3 官方指南逐项处置

> 下表“已读”的指南均读了 `guide.zh.md`（`GUIDES\<版本目录>\<item>\guide.zh.md`），并给出与插件的结论；“跳过”均列出全部条目与理由，理由是插件不使用对应 surface（不注册该工具/不写该 prompt/不实现该 UI/不调用对应包）。

#### `v0.2.2-rc.5`（14 篇）

- 已读 1 篇：`pi-image-resize-defaults` — pi-ai 图片输入在请求前按阈值调整尺寸，不改变插件使用的 `x-goog-api-key`/SSE 响应；与本插件无接口冲突。
- 跳过 13 篇：`archive-worktrees-without-sandbox-policy`、`compaction-summary-preview`、`cua-activity-helper`、`cua-held-inputs`、`cua-system-input`、`independent-action-cards`、`list-agents-capacity`、`office-single-skill`、`personalized-recommendations-bundle-retired`、`ptc-default-scoped-repl`、`sdk-prompt-time-zone`、`session-query-inspect-session-removed`、`system-prompt-integrations`。理由：分别属于 worktree/sandbox、压缩摘要 UI、CUA、工具动作卡片、list_agents 工具、Office skill、推荐 bundle、PTC REPL、SDK prompt、session_query 工具、系统提示集成；插件只注册 route + 设置/会话 slot + 包装 fetch/事件，不实现或调用其中任何一项。

#### `v0.2.3-alpha.1`（1 篇）

- 已读：`node-24-22-3` — DSH 要求 Node 24.22.3+ 或 26.13.1+（`^24.22.3 \|\| >=26.13.1`），桌面版打包 Node 24.22.3。插件只要求 `^22.19.0 \|\| >=24.0.0`（`PLUGIN\package.json:48`），与当前宿主 Node 兼容；不改。

#### `v0.2.3-alpha.2`（30 篇）

- 已读 13 篇：
  - `general-settings-group-slots` — 内置行迁到 group slot；插件只注册自己的 `settings.section`，不受影响。
  - `hoc-slot-children-outlet` — renderer 给 hoc 子节点包 `[data-slot-children]` 的 `display:contents` 容器；只有依赖 DOM 选择器/遍历的插件受影响，本插件不依赖。
  - `list-item-roots` — 列表项加 `[data-slot-item]` 包装，slot 注册 API 不变；本插件只用 list 型 slot 的正常渲染。
  - `slot-class-name-props` — 移除 `contextMenu.button` / `conversation.hero.brand.mark` 的 `className`；本插件未使用这两个 slot。
  - `theme-standard-prop` — 所有 slot 组件都会收到必需的标准 `useTheme` 等 props；插件使用 renderer 注入的 props，不手工构造，类型/运行均无需改。
  - `responsive-standard-props` — slot 组件新增 `useMediaQuery`/`useMobile` 等标准 props；插件不手工构造 props，不受影响。
  - `factory-content-roots` — 自定义 factory 的 DOM 根节点变化；插件不使用 factory。
  - `conversation-focus-kinds` — focus 取值变化；插件不读写 focus。
  - `session-panel-indicators` — 会话面板指示器样式；插件不使用该 slot。
  - `bundle-row-package-selection` — bundle 行选择其 package；只影响 profile 复制/选择逻辑，本插件 bundle 包与行都是自身，保持现状。
  - `react-19-client-runtime` — **命中**：Web/Desktop shell 使用 React 19.3；React 18 的元素对象不能渲染到 React 19；移除 `defaultProps`/`propTypes`（函数组件）、string ref、旧 context、`ReactDOM.render`、`findDOMNode` 等；ref 是普通 prop；manifest 引用 react/react-dom 时用 `^19.3.1`、`@types/react` `~19.3`，并保持 external。插件不打包 React，但 `client.js` 用 legacy symbol 手工造元素 → C-2。
  - `client-packages-dynamic-plugins` — `ui-slots`/`ui-primitives`/`ui-dockkit` 改为立即装载的 dynamic 包，推荐使用 `<包>/client` 说明符；Node 侧包根是空 Host 入口；自定义 cordis.yml 要把这些行放在 ui-renderer 之前。插件不 import 这些包，也不自定义 cordis.yml → 无动作；其 manifest 的 `platform: web`、`immediately: true` 仍受支持（见 M-3）。
  - `sqlite-event-rows` — SQLite 会话存储改为每事件一行、schema v3、移除 `frameEvents`；只影响替换默认 provider 的 profile；默认仍是 JSONL。插件只读磁盘上的 JSONL 文件（v4），不受影响。
- 跳过 17 篇：`apply-patch-default-on`、`cordis-inspect-providers-host-runner`、`cua-macos-show`、`cua-windows-partial-observations`、`desktop-channel-convergence`、`forge-local-changes-head`、`forge-review-lists-host-scope`、`forge-viewer-list-rows`、`headless-session-preset`、`invalid-tool-arguments-code`、`office-tools-renamed-document`、`sdk-cordis-inspect`、`time-context-reminder`、`tool-registry-roots`、`voice-input-cloud-default`、`windows-cua-identities`、`workspace-changes-timeout`。理由：属于 PTC/apply_patch、Cordis inspect、CUA、Forge、headless/preset、工具错误码、Office、时间上下文、工具注册、语音输入、工作区超时；插件不注册工具、不提供 preset/factory、不调用这些包或 slot。

#### `v0.2.3-alpha.3`（24 篇）

- 已读 9 篇：
  - `cordis-emit-error-isolation` — `ctx.emit` 的监听器同步错误汇总为 `AggregateError`，异步拒绝只记录 listener logger；只影响调用 `ctx.emit` 并捕获错误的插件。本插件只注册 `ctx.on`，不调用 `ctx.emit` → 不受影响。
  - `cordis-listener-removal-snapshot` — 派发中被移除的监听器本轮跳过，waterfall 继续 next；插件注册的是常驻监听器、不在派发中删自己 → 不受影响。
  - `models-remote` — 模型目录/默认模型改走 `remote.models.catalog()` 等；插件不调用 `remote.session.modelCatalog()` → 不受影响。
  - `pi-ai-model-catalog` — pi-ai 1.8 移除若干模型（如 `gemini-3.1-flash-lite-image` 等）并支持 `modelOverrides`；插件不硬编码 pi-ai 模型 ID，模型列表来自 `modelDirectories` → 不因本指南改动；但升级后可选模型集合可能变化（产品行为，不是接口破坏）。
  - `pi-ai-request-defaults` — pi-ai 1.3→1.8 的默认请求参数变化；插件只包 fetch 与 header 事件，不直接调用 pi-ai API → 无动作。
  - `session-construction-data` — `Session.create/fromRestore/Store.create/prepare(id)/fork` 等构造 API 移除，只影响直接嵌入 Session 层的代码；插件只用 `sessions.get/list` 与磁盘日志 → 不受影响。
  - `session-data-package` — 新增 `@deepseek-ai/dsh-session-data` 与 `dsh-session-data-persisted`；持久化会话数据位置不变；插件不直接 import → 不受影响。
  - `session-empty-seed` — 空会话 seed 变化；插件不创建会话 → 不受影响。
  - `session-store-package` — `ctx.sessions` 迁到 `@deepseek-ai/dsh-session-store`，类型在 `dsh-session`；自定义 cordis 行需改 import；持久化数据不变。插件不 import 这些包，只用 `ctx.inject(['sessions'])` → 当前兼容，但 `sessions` 的 `get/list` 形状需按目标核对（H-1 已核对通过）。
- 跳过 15 篇：`chat-node-presentation-hook`、`cua-application-authorization`、`cua-macos-other-spaces`、`cua-macos-window-obscured`、`cua-system-input-default`、`desktop-files-remote`、`desktop-three-channels`、`directory-picker-composition`、`environment-protocol-1`、`liveshare-plugin-offer-waits-for-bundles`、`macos-cua-foreground-input`、`message-feedback-live-sessions`、`ptc-state-loss`、`session-panel-indicator-removed`、`tool-call-parent`。理由：属于聊天节点呈现 hook、CUA、桌面文件/通道、目录选择器、环境协议、LiveShare、消息反馈、PTC、会话面板指示器、工具调用父级；插件不实现/不注册这些 surface。

#### `v0.2.3-alpha.4`（22 篇）

- 已读 4 篇：
  - `pi-ai-1-9-model-catalog` — pi-ai 1.9 目录移除 22 个 ID、增加 55 个；插件不硬编码模型 ID → 不受影响；模型可用性由目录决定。
  - `session-data-service-binding` — `ArraySessionData` 构造/绑定变化，影响自定义 sessionData provider 与测试；插件不实现 provider → 不受影响。
  - `session-state-map` — 移除 `evaluateState`、投影写入 state map；插件不读投影状态 → 不受影响。
  - `working-directory-context-plugin` — 工作目录不再由 `dsh-working-directory` 写 prompt 或校验请求，改由 `dsh-working-directory-context` 提供；只影响不用 `dsh-base`/`dsh-sdk-minimal` 的自定义 profile。插件本身不受影响，但依赖会话 header 的 `cwd` 定位日志 → H-1/H-10 已按目标 `SessionHeader.cwd` 核对。
- 跳过 18 篇：`agent-creation-registry`、`app-cast-frame-rate`、`cua-macos-window-watches`、`cua-windows-user-active`、`declarative-agent-config`、`deepseek-chat-import-bundle-retired`、`exec-host-rename`、`exec-host-ssh-bootstrap-settings`、`exec-host-ssh-node-runtime`、`forge-tool-missing-failure`、`forge-viewer-list-queries`、`projection-cache-cached-snapshot-options`、`ptc-bootstrap-protocol`、`session-panel-activities-api`、`session-projection-publication`、`session-projection-stopped-units`、`subagent-continuable-provider`、`unrecorded-session-preset`。理由：属于 agent 注册表、Cast 帧率、CUA、声明式 agent 配置、Chat 导入 bundle、exec host/SSH、Forge、投影缓存、PTC bootstrap、会话面板活动/投影、子代理 provider、未记录会话 preset；插件不实现/不调用。

#### `v0.3.0-alpha.1`（1 篇）

- 跳过：`client-ui-rewind-removed` — 移除 UI rewind；插件不使用 rewind → 无关。

#### `v0.3.0-rc.1`（1 篇）

- 跳过：`cua-bundle-retired` — 移除 CUA bundle；插件不使用 CUA → 无关。

#### `v0.3.0-rc.2`（4 篇）

- 已读 1 篇：`chat-tools` — chat preset 仅保留 Web 工具并省略 cwd 提示；插件不提供工具/preset → 不受影响。
- 跳过 3 篇：`computer-use-skill`、`cua-default-enabled`、`cua-native-cleanup` — 均为 CUA/computer-use 相关；插件不使用 → 无关。

#### 范围外但直接命中的历史指南（例外记录）

- `v0.2.2-rc.2\connection-page-peer\guide.zh.md`：按版本规则它早于起始版本 `0.2.2-rc.5`，本应跳过；但审计目标源码时发现插件仍在调用已被移除的 `connection.requestRejection`，因此按“验证目标源码”的目标读了本指南作为旁证。它与 `PKGS\dsh-client-connection\src\rpc-host.ts`、`rpc.ts` 及 `PKGS\dsh-host-webserver\src\index.ts` 相互印证，构成 H-5 的依据。该指南说明：默认 Token 认证移到 `dsh-host-authentication-token`；`Connection` 移除了 `BrowserAuth`、`authorizeIndex`、`authenticatedUrl`、`requestRejection`、`ConnectionRequestRejection`、`peer(id)`、`createPeer.socketOwned`、`ConnectionAdmission`、`admitConnection`；`WebServer.register` 新增 `auth: 'anonymous' | 'required' | 'deny'`（或同步选择器），默认 `required`；匿名 handler/resource/fallback/upgrade 必须显式声明；认证决策用 `connection.admit()`，无人决定时 required 返回 503。

---

## 2. 受影响 surface 逐项表

### 2.1 清单与版本声明

| 编号 | 位置 | 当前用法 | 0.3.0-rc.4 结论与依据 | 所需动作 |
|---|---|---|---|---|
| M-1 | `PLUGIN\package.json:47-50` | `engines.dsh: ">=0.2.2-0 <0.3.0-0"` | **不兼容**：目标 `0.3.0-rc.4` 不满足该 range；`engines.dsh` 存在时是唯一判据（`dsh-version.md`；`DSH_PKG\package.json:4`） | 改为 `"^0.3.0-rc.4"`（见第 3 节） |
| M-2 | `PLUGIN\package.json:51-53` | `peerDependencies.@deepseek-ai/dsh: ">=0.2.2-0 <0.3.0-0"` | 有 `engines.dsh` 时宿主忽略它，但声明已过期；若将来移除 `engines.dsh`，它会变成拒绝条件（`dsh-version.md`） | 同步改为 `"^0.3.0-rc.4"`，保持一致 |
| M-3 | `PLUGIN\package.json:54-67`；`PLUGIN\cordis.patch.yml:1-3` | `dsh.client {platform:"web", immediately:true, inject:[]}`；bundle patch `insert id/name dsh-gemini-image` | **保持兼容**：目标 `DshClientManifest {platform, immediately?}` 仍校验并生成 boot row（`PKGS\dsh-package-manifest\src\types.ts:87-93`；`PKGS\dsh-client-modules\src\client\manifest.ts:244-256`）；bundle patch 行按 `bundle-row-package-selection` 仍可用 | 不改；保留 `platform: "web"`、`immediately: true`、`inject: []` |
| M-4 | `PLUGIN\package.json:16-25,48` | exports 暴露 `.`、protocols/generate/records/client/cordis.patch.yml/locale/package.json；`engines.node: "^22.19.0 \|\| >=24.0.0"` | 包入口结构未被 0.3.0 升级指南改变；目标宿主 Node `^24.22.3 \|\| >=26.13.1`（`DSH_PKG\package.json:194-196`），与插件 Node 范围有交集（宿主桌面版 Node 24.22.3，`node-24-22-3` 指南） | 无需改；如需与宿主严格对齐，可另行评估 `engines.node`，但非本次兼容闸门 |
| M-5 | `PLUGIN\package.json:3` | 插件版本 `0.3.0` | 无官方硬性要求改包版本 | 由发布流程决定是否 bump，不属于适配阻塞 |

### 2.2 Host（`index.js` 与配置/会话接口）

| 编号 | 位置 | 当前用法 | 0.3.0-rc.4 结论与依据 | 所需动作 |
|---|---|---|---|---|
| H-1 | `index.js:259-261,271-292,180-198` | `ctx.inject(['sessions'])` 取 `scope.sessions`；`workingDirectory` 依次尝试 `list()`/`get()`/`byId`，`cwdOf` 读 `record.header?.cwd ?? record.cwd ?? record.workingDirectory` | **保持兼容**：目标 `SessionStore.get(id)` / `list()` 仍返回带 `header` 的 Session（`PKGS\dsh-session-store\src\index.ts:785-790`；`PKGS\dsh-session\src\session.ts:31-47`）；`SessionHeader.cwd` 为可选字符串（`PKGS\dsh-session\src\types.ts:92,97-112`）。`get(id).header.cwd` 路径命中 | 不改；selftest 增加 `sessions.get` 返回 `{header:{cwd}}` 的用例 |
| H-2 | `index.js:322-347` | 注册 `ctx.on('llm-pi-ai/request-headers', onRequestHeaders, {global:true})`；对 Gemini 请求 `headers.set(SESSION_HEADER, sessionId)`，必须 `return next()` | **保持兼容**：目标事件仍在，签名 `'llm-pi-ai/request-headers'(request: PiAiRequestHeaderContext, headers: Headers, next: () => Headers): Headers`（`PKGS\dsh-llm-pi-ai\src\index.ts:140,300`）；`PiAiRequestHeaderContext` 字段仍是 `provider`/`model`/`baseURL`/`sessionId`/`purpose`（`types.ts:6-10`）；adapter 冻结请求并入参后调用（`adapter.ts:268-294`）。插件只读这些字段并加自定义 header，合法 | 不改；保留 `{global:true}` 与 `return next()`；不要假设监听器可跳过 next（会按失败处理） |
| H-3 | `index.js:598-635` | 注册 `ctx.on('llm/stream', onLlmStream, {global:true, prepend:true})`；在 next() 异步迭代结束后追加 `block-start`、`text-delta`、`block-end` | **保持兼容**：目标事件签名未变 `'llm/stream'(this, options: GenerateOptions, next: () => AsyncIterable<StreamChunk>)`（`PKGS\dsh-llm\src\index.ts:78,1175`）；`StreamChunk` 仍含这三个 block 事件（`PKGS\dsh-llm\src\types.ts:497-501`） | 不改；保留 test 11/12 的注入与去重断言 |
| H-4 | `index.js:639-704` | 包装 `globalThis.fetch` 识别 Gemini 上游 URL；SSE 走 `wrapSse`（注入合成 STOP/落盘），JSON 走 `rewriteJson`；`ctx.effect(() => dispose)` 恢复原 fetch（仅当仍是 patched） | **保持兼容**：`ctx.effect` 仍在 Cordis 生命周期内（`PKGS\cordis\src\fiber.ts:443-446`）；未发现 0.3.0 指南改动全局 fetch/Response 约定；插件用 `Symbol.for('dsh-gemini-image.patch')` 标记自身 patched，避免重复包装 | 不改；selftest 的卸载/重复 apply 用例继续保留 |
| H-5 | `index.js:930-944,792-801,983-1002`（另 `index.js:13-16` 注释） | `ctx.inject(['webServer'])` 注册 prefix route `/plugins/dsh-gemini-image`；handler 先调用 `authRejection(req)`，其内部取 `ctx.get('connection')` 并调用 `connection.requestRejection({headers: req.headers ?? {}})`；不是函数时返回 503 `auth_unavailable` | **破坏（P0）**：目标 `Connection` 服务已无 `requestRejection`（`PKGS\dsh-client-connection\src\rpc-host.ts:58-136` 仅 `admit`/`createPeer`/`authentication`；`rpc.ts:121-123` 为 `admit` 的 admission 类型；指南 `v0.2.2-rc.2/connection-page-peer`）；因此 `authRejection` 对所有请求恒返回 503。同时 `WebRoute` 默认 `auth: 'required'`（`PKGS\dsh-host-webserver\src\index.ts:117-125`），宿主在进入 handler 前已做认证：`authorize` → `bail('webserver/authorize')` → handler(req,res,peer)（`:520,635-643,784-791`） | **删除 `authRejection` 及其调用**（`:794-797,983-1002`）；在 `server.register` 的 route 对象显式加 `auth: 'required'`（保留现有 `kind/path/handler`）。handler 可接受第三参 `peer`（可忽略）。保留 `fenceRejection`（H-6）。同步清理顶部注释与 selftest mock |
| H-6 | `index.js:1010-1030,798-801` | `fenceRejection` 检查 `Sec-Fetch-Site` 只允许 `same-origin`/`none`，并比较 `Origin` 的 host 与 `Host`；不通过返回 403 | **保持兼容**：这是插件自身 CSRF 防护，不依赖被移除的 `Connection` API；指南未改 WebServer 的请求头准入语义 | 不改；保留现有 403 用例；确保它在新的 `auth: 'required'` route 中仍先于业务执行 |
| H-7 | `index.js:761-784,706-713` | 保存 providers：`entry = ctx.fiber?.entry`；`editor = ctx.get('configEditor')`；`await editor.edit(entry, current => ({...current, providers: next, disabled: disabledIds}))`；`ctx.effect` 注册/释放 | **源码核对兼容**：目标 `ConfigEditor` 类位于 `PKGS\dsh-config-editor\src\index.ts:54`，`entries()` `:67-68`（只收集 `entry.parent.tree.ctx.fiber.entry?.id === 'include'` 的条目）、`edit(entry, change, requireActive)` `:136-140`、`replaceConfig` `:215`；目标 `dsh-settings` 采用同样模式：`static inject = ['configEditor','profileContext']`，`entries().find(row => row.options.id === ns)` 后 `edit(entry, (raw, inherited) => ...)`（`PKGS\dsh-settings\src\index.ts:224,385-393`）；`ctx.fiber.entry` 在目标插件中仍可用（`PKGS\dsh-plugin-manager\src\index.ts:382` 读 `ctx.fiber.entry?.id`） | 源码层面不改；**必须用真实宿主/设置页验证一次保存**（`entries()` 的 include 过滤与热重载行为是残余项 V-R2） |
| H-8 | `index.js:1165-1189` | `ctx.get('loader')` 后 `loader.entries()` 查找 `options.id === 'llm-pi-ai'` 或 name 含 `llm-pi-ai`，读取 `options.config.providers`；旧 `loader.store` 结构作兼容回退 | **保持兼容**：目标 `ConfigEditor` 自己也用 `loader.entries()`（`PKGS\dsh-config-editor\src\index.ts:67-68`）；Cordis loader 仍是 `loader.entries()` 来源；`loader.store` 回退不影响新结构 | 不改；selftest 的 loader.entries 用例保留 |
| H-9 | `index.js:1192-1206` | `ctx.get('credentials')` + `await credentials.resolve(ref)`；解析 `{value}` 或字符串 | **保持兼容**：目标 `Credentials` 服务 `super(ctx,'credentials')`、`resolve(ref): Promise<ResolvedCredential \| undefined>`（`PKGS\dsh-credentials\src\index.ts:207,218`），调用方取 `(await credentials.resolve(ref))?.value`（`:170`） | 不改；补 `credentials.resolve` 的 selftest fake（见第 4 节） |
| H-10 | `index.js:1040-1113,954-975` | 会话根目录 `$DSH_HOME/sessions` 或 `~/.dsh/sessions`；按 `sessions/<workspace>/<sessionId>/<filename>` 扫描 `session.v4.jsonl.zstd`、`session.jsonl.zstd`；解 framed zstd，逐行 JSON，过滤 `event.type === 'user/message'`，从 `event.data.content` 取 `type === 'image'` 的 `block.attachment.attachmentId` | **保持兼容**：目标当前格式 `SESSION_FORMAT_VERSION = 4`（`PKGS\dsh-session\src\types.ts:92`）；日志路径 `sessionDir = join(projectDir(root,cwd), encodeSegment(id))`、`generationLogPath`/`logPath` 使用 `SESSION_FORMAT_VERSION`，文件名为 `session.v4.jsonl.zstd`（`PKGS\dsh-session-persistence-jsonl\src\format.ts:270-308`）；v4 当前事件编码保留 `user/message` 的 `data` 为 Message（`PKGS\dsh-session\src\surface.ts:120-133`；`types.ts:310`）；图片 block 为 `{type:'image', attachment: ImageAttachmentRef}`（`PKGS\dsh-llm\src\types.ts:86-89`，`request-images.ts:27-29` 使用 `attachment.attachmentId`）；`v3-to-v4` 保留图片引用（`PKGS\dsh-session-format-v3-to-v4\src\content.ts:24-33,55-70`） | 不改；以真实 v4 会话日志做一次历史图片读取验证（残余项 V-R6） |
| H-11 | `index.js:1294,1437,1479` | 生成时 `deps.original(target, {method:'POST', redirect:'manual', ... 'x-goog-api-key'})`；限制读取上游响应；`result-image` 路由返回图片字节 | **保持兼容**：标准 `fetch`/Node `http` 语义未在 0.3.0 指南中改动；插件不依赖被移除的 Host API | 不改；真实生图链路作为残余项 V-R5 |
| H-12 | `index.js:792-928,948-956` | 路由：`providers`、`generate-config`、`generations`、`session-images`、`generations/:id/result-image`；`MAX_BODY` providers 1MB/generations 64MB、结果图 64MB、上游 96MB、超时 180s；`activeGenerations` Map | **保持兼容**：`WebRoute` 仍接受 prefix handler 与 Node `IncomingMessage`/`ServerResponse`；`HttpServer` 在 authorize 后调用 handler（`PKGS\dsh-host-webserver\src\index.ts:635-643`） | 不改；注意 handler 第三参可选，不影响既有签名 |

### 2.3 Client（`client.js` 与页面装载）

| 编号 | 位置 | 当前用法 | 0.3.0-rc.4 结论与依据 | 所需动作 |
|---|---|---|---|---|
| C-1 | `client.js:21` | `window.__ModuleLoader__.load({ id: 'dsh-gemini-image', factory(require) { ... } })` | **保持兼容**：目标模块清单 `DshClientModuleManifest {id, chunk?, deps?, factory, meta?, provides?}`（`PKGS\dsh-package-manifest\src\client-module.ts:49-70`）；`ClientBundleRegistration = DshClientModuleManifest`（`PKGS\dsh-client-modules\src\client\manifest.ts:428`）；loader 在模块表中解析 require，缺失时抛 `client-modules: require("...") missed the module table`（`system.ts:510-514`） | 不改注册形状与 id；确保 `require('react')` 走模块表而不是自带副本 |
| C-2 | `client.js:29-34,52-57` | 自定义 `h`：`REACT_ELEMENT = Symbol.for('react.element')`，返回 `{$$typeof: REACT_ELEMENT, type, key, ref, props, _owner:null}`；并对所有 `type` 合并 `type.defaultProps` | **破坏（P0）**：目标 Web/Desktop 使用 React 19.3.1（`react-19-client-runtime`；`PKGS\dsh-client-ui-react\package.json:39-44` devDeps `react ^19.3.1`/`react-dom ^19.3.1`）；`PKGS\dsh-client-ui-react\lib\client.react.js` 导出 version 19.3.1，`lib\react-dom-client.js` 的 production bundle 为 `REACT_LEGACY_ELEMENT_TYPE` 定义并抛出 error #525：`throwOnInvalidObjectTypeImpl` / `throw Error(formatProdErrorMessage(525))`。React 19 不识别 `Symbol.for('react.element')` | **改用真实 React 19 运行时创建元素**：让 `h` 委托 `reactRuntime.createElement(...)`（或删除自定义 h，全部组件改 JSX/createElement）；**删除 `Symbol.for('react.element')` 与 `defaultProps` 合并**；`ref` 作为普通 prop 传给 createElement。`client.js` 只有 `:29` 出现 `react.element`、`:52-53` 出现 defaultProps；扫描未发现 `X.defaultProps =` 赋值 |
| C-3 | `client.js:65-93` | `require('react')` 取 `useState/useEffect/useCallback/useRef`，失败时有本地 no-op fallback | **保持兼容**：目标 `dsh-client-ui-react/lib/client.js` 向模块表提供 `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@tanstack/react-virtual`；hooks API 未变 | 保留 `require('react')`；`h` 必须使用同一个 `reactRuntime`（不要两个 React 副本或重新引入 legacy 元素）；确保 fallback 不会掩盖运行时缺失 |
| C-4 | `client.js:3603-3641`（apply/slots.inject） | `ctx.slots.inject('settings.section', ...)`、`ctx.slots.register(...)`；`inject: ['slots','locale']`；`ctx.effect` 注册释放 | **保持兼容**：`SlotRegistry` 提供 `inject(key, callback)`（`PKGS\dsh-client-ui-renderer\src\client\registry.ts:228`）与 `register(options, component)`（`PKGS\dsh-client-ui-slots\src\client\index.ts:1059,1268`）；`locale?: keyof LocaleNamespaceMap` 选项仍在（`index.ts:155`）；目标包仍用同一模式（如 `PKGS\dsh-client-remote-connection\src\client\index.ts:153`） | 不改注册机制；仅检查类型导出（插件为 JS，无类型构建） |
| C-5 | `client.js:3629-3638` | 注册 `settings.section`：`{name:'settings.section', id:'gemini-image', order:40, label:()=>translate(readLocaleTag(ctx.locale),'sectionTitle'), locale:NS}`，组件 `Section` | **保持兼容**：目标 slot 声明为 `'settings.section': { kind:'list'; scope:'root'; owner: SettingsSectionOwnerProps }`（`PKGS\dsh-client-ui-settings\src\client\contract\slots.ts:80`）；注册项支持 `id`（过滤键）、`order`、`label`（locale 切换时重读 thunk）；owner 只多 `close`（`:172-175`） | 不改；`label` 保持 thunk；不要依赖列表项 DOM 结构（`list-item-roots` 指南） |
| C-6 | `client.js:3562-3567` | 注册 `conversation.composer.dock`：`{name:'conversation.composer.dock', id: TAB_KIND+'-pill', order:99}`，组件 `SideDockPill` | **保持兼容**：目标 slot 为 `kind:'list', scope:'session'`（`PKGS\dsh-client-ui-conversation\src\client\contract\slots.ts:319,687`）；标准 props 中会提供 `useChat`（见 C-8）；注册项使用 `id/order`，与现有用法一致 | 不改；保留 `order: 99` 与 `id` 唯一性 |
| C-7 | `client.js:2620-2699,3468-3599` | `sidebar.right.pane.tab` 用 `key: TAB_KIND` 注册 `ImageSideTab`；`sidebarRightTabs.register({id:TAB_KIND, kind:TAB_KIND, priority:'extension', title:()=>...})`；`sidebarRight.openTab(TAB_KIND)`；`TAB_KIND = 'dsh-gemini-image'`；`useChat`/`hostCtx`/`locale` 通过 props 传入 | **保持兼容**：目标 `'sidebar.right.pane.tab'` 为 keyed/session slot（`PKGS\dsh-client-ui-sidebar-right\src\client\contract\slots.ts:59-64,73-78`）；`SidebarRightTabDefinition` 支持 `id`、`kind`、`priority?: 'extension' \| 'builtin' \| 'fallback'`、`title(address)`（`tab-registry.ts:94-139`），`register` 返回 disposer（`:253`）；`openTab(kind, options)` 是同步 `void`（`contract\slots.ts:179`、`service.ts:424`、`index.ts:231`）；`SidebarRight.tsx:211,225` 按 `definition.kind === tab.kind` 找定义、用 `definition.id` 作为 keyed seat key，插件 `id === kind === key` 自洽 | 不改；注意 `title` 和 `openTab` 返回类型不要依赖 Promise；`sidebarRightTabs`/`sidebarRight` 服务名均已由目标 `reflect.provide` 提供（`index.ts:185-186`） |
| C-8 | `client.js:2671` | `const chat = props.useChat((snapshot) => snapshot)` | **保持兼容**：`SessionStandardProps` 由 `dsh-client-ui-chat` 声明合并加入 `useChat: UseChat`（`PKGS\dsh-client-ui-chat\src\client\contract\slots.ts:411-415`）；`conversation.composer.dock` 与 `sidebar.right.pane.tab` 都是 session scope（C-6/C-7） | 不改；用真实 UI 验证 `useChat` snapshot 结构（残余项 V-R3） |
| C-9 | `client.js:2702-2727,2397-2443` | `ctx.get('modelDirectories').directoryFor(sessionId).store.getSnapshot()/subscribe()`；读 `snapshot.groups[].id/name/models[].id/name` 与 `snapshot.current.model`；`flattenModelGroups`/`pickDefaultModelKey` 已做对象/字符串兼容 | **保持兼容**：目标 `modelDirectories` 服务提供 `directoryFor(sessionId)`（`PKGS\dsh-client-ui-model-selection\src\client\service.ts:26,67`）；`ModelDirectory.store` 为 `SnapshotStore`，有 `getSnapshot`/`subscribe`（`directory.ts:21-38,50-54`）；`ModelDirectoryState` 含 `current`、`groups`、`pending`、`error` 等，provider group 形状 `{id,name,models}`（`PKGS\dsh-api-settings-controller\src\types.ts:56-70`） | 不改；保持对 `current.model` 的字符串/对象兼容；真实模型目录数据作为残余项 V-R3 |
| C-10 | `client.js:2492-2504,2911-2941` | `ctx.get('uiConversation').sessions.binding(sessionId).session.readAttachment(attachment)`；`attach = ctx.get('uiConversation')`；预览 `attach.imageUrl(sessionId, raw)`；读取 `res.ok && res.value.data` | **运行时兼容、契约上私有**：`UiConversation.imageUrl` 是公开方法（`PKGS\dsh-client-ui-conversation\src\client\conversation\assembly.ts:419-421`）；`sessions` 在 `assembly.ts:329` 是 TypeScript `private readonly sessions: ISessions`，JS 运行时属性仍在；公开服务 `sessions` 的 `binding` 返回 `SessionBinding {session}`（`PKGS\dsh-api-session-controller\src\client\contract\sessions.ts:189`、`service.ts:106-109,574`），`SessionFace.readAttachment` 返回 `{ok:true, value:{attachment, data:Uint8Array}}`（`contract\session.ts:109-111`、`sessions\session.ts:353-361`），与插件解包一致 | **P2 建议**：把 `ctx.get('uiConversation').sessions` 换为公开的 `ctx.get('sessions')`（或保留并在发布说明记录私有依赖）；不是 0.3.0 阻塞项，因为目标运行时该属性存在。真实附件预览/历史图作为残余项 V-R6 |
| C-11 | `client.js:985-1026,3615-3619` | `ctx.locale.register(NS, {zh,en})`；`readLocaleTag` 先用 `ctx.locale.getSnapshot().active`，再 `locale.current`，回退 `zh`；`subscribeLocale` 先看 `snapshot.subscribe`（可缺省），否则 `locale.subscribe(fn)` | **保持兼容**：目标 `LocaleSnapshot {active,locales,revision}`（`PKGS\dsh-client-locale\src\client\index.ts:75-82`）没有 `subscribe`，但 `LocaleRuntime.subscribe(fn)` 存在（`:239`），`getSnapshot()` `:228`、`register(ns, localeOrDicts, dict?)` `:403-404`。插件的回退恰好命中 `locale.subscribe` | 不改；selftest 已有 locale 静态契约检查；真实切换语言作为残余项 V-R7 |
| C-12 | `client.js:239,950-979,3609,3612-3619` | 共享样式：`SHARED_SHEET_ID='dgi-gemini-image-styles'`，引用计数 refs，`document.createElement('style')` 设 `data-plugin="dsh-gemini-image"` 与 `textContent=CSS_TEXT`；`useSharedSheet` 用 `useEffect(() => acquireSharedSheet(), [])` 返回 release；localStorage 键 `TAB_OPEN_KEY`/`SIDE_STORAGE_KEY` 读写 | **保持兼容**：0.3.0 指南未改 `<style data-plugin>` / document 注入或 localStorage；`client.js` 全文没有 `dangerouslySetInnerHTML`/`innerHTML`，样式只通过 DOM `createElement('style')` 注入；React 19 对 `useEffect` 返回清理函数的语义未变（C-2 修复后即可） | 不改；保持 refs 幂等释放与 localStorage try/catch；真实刷新恢复作为残余项 V-R7 |
| C-13 | `client.js` 全文（扫描） | 其他 React 18 时代 API：`forwardRef`、`propTypes`、`createContext`、`findDOMNode`、`ReactDOM.render`、`defaultProps` 赋值、`dangerouslySetInnerHTML`、`innerHTML` | **全部未使用**：只有 `client.js:29` 的 legacy symbol 与 `:52-53` 的 h defaultProps 合并命中（C-2 已覆盖）；`useRef` 等 hooks 用法符合 React 19 | 修复 C-2 后无需其他 React 19 迁移 |

### 2.4 lib 与测试

| 编号 | 位置 | 当前用法 | 0.3.0-rc.4 结论与依据 | 所需动作 |
|---|---|---|---|---|
| L-1 | `PLUGIN\lib\protocols.js`（207 行） | 纯 Node 模块：`DEFAULT_PROVIDERS`、`matchProvider`、`extractImages`、`buildProviders`；不 import Host 包 | 无 Host API 依赖；0.3.0 指南无相关变更 | 不改 |
| L-2 | `PLUGIN\lib\generate.js`（202 行） | 纯 Node 模块：`GenerateInputError`、`IMAGE_MIMES`、`buildGenerateRequest`、`collectGenerated` | 同上 | 不改 |
| L-3 | `PLUGIN\lib\records.js`（166 行） | 纯 Node 模块：记录写到 `$DSH_HOME/plugin-data/dsh-gemini-image/generations/<sha256(sessionId)>.json`；50 条上限；原子写 | 0.3.0 指南未改 `$DSH_HOME/plugin-data` 约定；无 Host API | 不改 |
| T-1 | `PLUGIN\selftest.mjs:510,575-583,662,728` | fake ctx 的 `services.connection = { requestRejection: () => undefined }`；并断言旧认证的 403/503 行为 | **测试失真**：目标 `Connection` 无 `requestRejection`；插件删除 `authRejection` 后，旧 mock/断言不再代表生产路径；继续保留会掩盖 H-5 | 更新 fake ctx：`webServer.register` 捕获 route；去掉 `requestRejection` mock；断言 route `auth: 'required'`；把旧认证断言改为“无 connection 服务也能处理同源请求”+ `fenceRejection` 保留断言（见第 4 节） |
| T-2 | `PLUGIN\selftest.mjs`（936 行，`node selftest.mjs`，不联网不碰 DSH） | 已覆盖：1 JSON 落盘、2 SSE、3 不覆盖、4 passthrough、5 纯文本、6 错误、7 EEXIST 去重、8 bili 代理、9 traversal、10 mime、11/12 `llm/stream` 注入与去重、13 卸载恢复、14 重复 apply、15 OpenAI、16 Anthropic、17 custom、18-20 dataUrl、21 request-headers waterfall、22 generate 白名单、23 collectGenerated、24 records、25 Web API（旧认证/413/400/CRUD/result-image/路径穿越/未知 provider）、26 redirect 302→502、27 loader.entries/cancel；另有静态契约 R1-R5、DICT/locale 与错误码映射 | 测试框架是纯 Node、无宿主依赖，可继续在审计/实现会话运行；**未覆盖**：目标 WebRoute auth 注册、真实 configEditor 保存、React 19 元素创建/渲染、engines.dsh 目标版本范围、`sessions.get(header.cwd)` 形状、credentials `{value}` 成功路径、真实 v4 日志、真实宿主/UI | 保留现有用例并新增第 4 节所列断言；测试本身不能替代 V-R2 等真实宿主项 |

---

## 3. `engines.dsh` 与 `peerDependencies` 的官方建议范围

依据 `PKGS\dsh-agent-preset\skills\dsh-doc\references\dsh-version.md`：

- 运行版本为 `0.3.0-rc.4`；以它为下界**原样带预发布后缀**：`^0.3.0-rc.4`（等价于 `>=0.3.0-rc.4 <0.4.0-0`）。
- 该范围接受同属 0.3.0 的后续预发布（如 `0.3.0-rc.5`，若存在）、`0.3.0` 正式版以及 `0.3.x` 正式版；拒绝 `0.2.2-rc.5`、`0.2.2` 与 `0.4.0+`。不要把下界写成 `^0.3.0`：按官方说明，`^0.3.0` 不含预发布、会拒绝 `0.3.0-rc.4` 这类预发布目标（除非显式加入带预发布后缀的比较器）。
- 官方推荐 JSON：

```json
{
  "engines": { "dsh": "^0.3.0-rc.4" },
  "peerDependencies": { "@deepseek-ai/dsh": "^0.3.0-rc.4" }
}
```

- 当 `engines.dsh` 存在时，宿主只以它判定；`peerDependencies` 范围仅为声明一致性，仍建议同步，避免未来移除 `engines.dsh` 时变回旧拒绝条件。
- `engines.dsh: ""`、无效字符串、`workspace:*` 或缺失时的行为不同（分别拒绝所有/拒绝所有/拒绝所有/任意加载），不要用这些方式绕过；`^0.3.0-rc.4` 是明确的官方范围写法。
- **不得以 exact-version exemption 代替适配**：`plugin_manager` 的 version exemption 只是绕过 `incompatible-version` 闸门；它不会让已移除的 `connection.requestRejection` 复活，也不会让 React 19 接受 legacy element。即使申请豁免，H-5 与 C-2 仍会让插件失败，且官方要求修正版本范围而非为正在编写的插件申请豁免。

---

## 4. 给 implementer 的可执行迁移清单

按顺序执行；除下列文件外不要改 profile 或宿主目录：

1. **更新 `PLUGIN\package.json`**
   - `engines.dsh`（`:49`）→ `"^0.3.0-rc.4"`。
   - `peerDependencies.@deepseek-ai/dsh`（`:51-53`）→ `"^0.3.0-rc.4"`。
   - 保持 `dsh.client`（`platform:"web"`、`immediately:true`、`inject:[]`）、exports、bundle patch 与 `cordis.patch.yml` 不变。
   - 检查 JSON 合法（`node -e "JSON.parse(...)"`）。

2. **修复 `PLUGIN\index.js` 的 Web API 认证（H-5）**
   - 删除 `authRejection` 函数（约 `:983-1002`）及 `:794-797` 的调用/分支；清理顶部注释中“通过 connection.requestRejection 校验 cookie/token”的旧说明（`:13-16`）。
   - 在 `ctx.inject(['webServer'], ...)` 内（约 `:930-944`）把 route 显式写成：
     ```js
     server.register({
       kind: 'prefix',
       path: '/plugins/dsh-gemini-image',
       auth: 'required',
       handler,
     })
     ```
     目标 `WebRoute` 默认已是 `required`（`PKGS\dsh-host-webserver\src\index.ts:117-125`），显式写出可防未来默认值变化且便于测试；不要用 `anonymous`（那会让 `/generate-config` 等带凭据/计费能力的接口暴露给未认证请求）。
   - handler 可声明为 `(req, res, _peer)`（第三参是宿主认证后的 peer，当前不用）；不要调用 `connection.admit` 去重复认证。
   - 保留 `fenceRejection`（`index.js:1010-1030`）与 `Content-Type: application/json` 检查、body 上限；它们与宿主准入正交。
   - 全文件搜索 `requestRejection`、`auth_unavailable`，确保生产代码不再触发（`auth_unavailable` 可一并删除或只留在不再调用的分支，建议删干净）。

3. **修复 `PLUGIN\client.js` 的 React 19 元素构造（C-2）**
   - 删除 `client.js:29` 的 `const REACT_ELEMENT = Symbol.for('react.element')`。
   - 删除 `:29-63` 手工返回 `{$$typeof, type, key, ref, props, _owner}` 的 `h` 与 `:52-57` 的 `type.defaultProps` 合并逻辑。
   - 先取得目标运行时：保留 `:65-70` 的 `require('react')`（目标由 `@deepseek-ai/dsh-client-ui-react` 向模块表提供 React 19.3.1）；随后把 `h` 定义为委托（或所有组件改用 `reactRuntime.createElement`）：
     ```js
     const h = (...args) => {
       if (!reactRuntime?.createElement) throw new Error('dsh-gemini-image: React runtime unavailable')
       return reactRuntime.createElement(...args)
     }
     ```
     注意 `h` 在渲染期才调用；若现有代码在 `reactRuntime` 初始化前调用 `h`（仅定义组件，不会执行），需把定义放到 `reactRuntime` 初始化之后或改用函数声明延迟求值。
   - **不要**再把 `key`/`ref` 手动塞进 props；React 19 从 `createElement` 的 config 中处理 `key`，并把 `ref` 当普通 prop 传给函数组件。检查 `client.js` 中没有 `defaultProps` 赋值（当前扫描无）也不需要 `propTypes`。
   - 保留 hooks（`useState/useEffect/useCallback/useRef`）从同一 `reactRuntime` 解构；`useEffect(() => acquireSharedSheet(), [])` 返回清理函数是合法的 React 19 写法。
   - 搜索确认 `client.js` 不再含 `Symbol.for('react.element')`、`defaultProps` 处理；不得新增自带 React 副本或打包 React。

4. **（P2，建议同批完成）解耦私有 `uiConversation.sessions`（C-10）**
   - 在 `readAttachmentBytes`（`client.js:2492-2504`）把 `ctx.get('uiConversation').sessions.binding(sessionId)` 改为 `ctx.get('sessions').binding(sessionId)`（目标公开 `sessions` 服务，`PKGS\dsh-api-session-controller\src\client\service.ts:574`，`SessionBinding.session.readAttachment` 形状已核对）。
   - `ctx.get('uiConversation').imageUrl(sessionId, raw)`（`client.js:2920-2930`）保留，勿改其公开方法用法。
   - 若时间有限，可保留现状并在交付说明记为“依赖 TS private 字段，运行时兼容”；不可把它当作 0.3.0 的阻塞项。

5. **更新 `PLUGIN\selftest.mjs`（并按需补充断言）**
   - `:510` 的 `services.connection={requestRejection:()=>undefined}` 删除；`:575-583`、`:662`、`:728` 等涉及旧 `requestRejection`/403/503 的分支按新语义改写。
   - fake `webServer.register(route)` 记录 `route` 对象，新增断言：`route.kind === 'prefix'`、`route.path === '/plugins/dsh-gemini-image'`、`route.auth === 'required'`，且 `route.handler` 是函数。
   - 新增“没有 `connection` 服务时，同源 POST/GET `/plugins/dsh-gemini-image/providers` 仍进入 handler 并返回 200/预期 JSON”的用例（用 fake `webServer` 直接调用 route.handler）。
   - 保留并增强 `fenceRejection` 断言：跨站 `Sec-Fetch-Site: cross-site`、`Origin` host 与 `Host` 不一致 → 403；同源/无 Sec-Fetch-Site 且 Origin 为空或一致 → 通过。
   - 增加 `engines.dsh`/`peerDependencies` 静态断言：二者均为 `^0.3.0-rc.4`；可加纯字符串断言，避免为测试新增 semver 依赖（宿主会在真实加载时做完整 SemVer 解析）。
   - 增加目标 v4 形状的测试数据：`sessions.get(id)` 返回 `{header:{cwd}}`；`event.type==='user/message'` 且 `event.data.content` 含 `{type:'image', attachment:{attachmentId, mediaType}}` 时，`session-images` 能读出 attachmentId；覆盖 `session.v4.jsonl.zstd` 文件名（现有逻辑已含，补断言防回归）。
   - 增加 credentials 成功路径：fake `credentials.resolve` 返回 `{value:'test-key'}`，验证 `/generate-config` 的 provider/apiKey 状态与 `/generations` 调用；继续覆盖未找到 key 的 400/失败分支。
   - 增加 config save 成功路径：fake `ctx.fiber={entry:{id:'dsh-gemini-image'}}`、fake `configEditor.edit` 捕获 `(entry, change)`，验证 `current` 上写入 `providers`/`disabled`，并验证没有 `entry`/editor 时的错误响应；另验证 `ctx.effect` 的 disposer 被调用会在卸载时停止服务。
   - 保留的 React 19 静态断言：`client.js` 无 `Symbol.for('react.element')`、无 `defaultProps` 合并、无 `ReactDOM.render`/`findDOMNode`/`propTypes`/`forwardRef`/`createContext`；`client.js` 仍包含 `require('react')`，`h` 使用 `createElement`（或组件直接 `createElement`）。
   - 增加 `client.js` 注册静态断言：`settings.section` 参数含 `id:'gemini-image'`、`order:40`、`label` 为函数；`sidebar.right.pane.tab` 的 `key` 与 `sidebarRightTabs.register` 的 `id`/`kind` 均为 `TAB_KIND`；`openTab` 保持接受单个 kind 参数。
   - 保留现有 `llm/stream`、`request-headers`、fetch 包装与 records/generate 测试不变，确保非 React/非认证逻辑无回归。

6. **不要做的事**
   - 不申请/设置 exact-version exemption 作为交付方案；不改宿主 `DSH_PKG`、不改 profile 配置或用 `plugin_manager` 写入 profile 来替代代码修复。
   - 不删除/重写 `lib/protocols.js`、`lib/generate.js`、`lib/records.js` 的已有功能逻辑。
   - 不把 `dsh.client` 改成 `anonymous`/`inject` 之外的未经验证字段；不需要为本次升级改动 `cordis.patch.yml`。
   - 不以“selftest 通过”宣称真实宿主/UI 已验证；V-R* 残余项必须在重启后的桌面宿主上验证并记录。

---

## 5. 验证矩阵

### 5.1 本会话/实现期可执行的离线验证

| 编号 | 命令/操作（在 `PLUGIN` 下） | 预期 | 说明 |
|---|---|---|---|
| V-1 | `node --check index.js`；`node --check client.js`；对 `lib\protocols.js`、`lib\generate.js`、`lib\records.js`、`selftest.mjs` 逐个 `node --check` | 全部退出码 0 | 语法/模块解析冒烟；纯 Node，不依赖宿主 |
| V-2 | `node selftest.mjs` | 退出码 0，所有既有用例与新断言通过；不联网、不碰宿主 | 仅覆盖插件内部逻辑与 fake 宿主；**不等价于**真实宿主验证 |
| V-3 | `node -e "const p=require('./package.json'); if(p.engines.dsh!=='^0.3.0-rc.4'||p.peerDependencies['@deepseek-ai/dsh']!=='^0.3.0-rc.4') process.exit(1); console.log('engines ok')"`（或等价脚本） | 打印 `engines ok`，退出码 0 | 防止漏改任一字段；真实 SemVer 判定由 V-R1 宿主加载复核 |
| V-4 | `git diff --stat` 与 `git status --short`（在 `PLUGIN`） | 只出现预期适配文件（`package.json`、`index.js`、`client.js`、`selftest.mjs` 与必要的文档）；本审计任务仅新增 `docs/UPGRADE-0.3.0.md` | 防止误改 profile/宿主/备份文件 |
| V-5 | 静态检索：`Select-String -Path index.js -Pattern 'requestRejection\|auth_unavailable'`；`Select-String -Path client.js -Pattern "react\.element\|defaultProps"` | 两者均无命中（注释/历史备份不算生产代码） | 对应 H-5/C-2 的硬断言；若保留兼容注释，需保证不在可执行路径 |
| V-6 | 静态检索 route/认证上下文：`Select-String -Path index.js -Pattern "kind: 'prefix'\|auth: 'required'\|server\.register"`；检索 `settings.section`、`sidebar.right.pane.tab`、`conversation.composer.dock`、`sidebarRightTabs`、`openTab` | 命中 `auth: 'required'` 与既有注册代码；`sidebarRightTabs`/`sidebarRight` 服务仍被使用 | 结合 V-2 的 fake 捕获断言 |
| V-7 | 可选：目标源码符号核对脚本（只读 `PKGS`），确认 `llm-pi-ai/request-headers`、`llm/stream`、`WebRoute.auth`、`ConfigEditor.edit`、`SESSION_FORMAT_VERSION=4` 存在 | 与第 2 节证据一致 | 仅作审计回溯，不改宿主 |

### 5.2 需要重启宿主/真实 UI 才能验证的残余项

这些项不能在纯 Node selftest 中证明；交付前必须在运行中的 0.3.0-rc.4 桌面宿主（或等效重启后的真实环境）逐项确认并记录证据：

| 编号 | 操作 | 预期 | 为什么必须真实宿主 |
|---|---|---|---|
| V-R1 | 重启桌面宿主/重新加载插件（必要时通过宿主插件管理刷新），查看插件启用状态与宿主日志 | 插件不再报 `incompatible-version`；`engines.dsh` 被 `0.3.0-rc.4` 接受，插件加载并执行 `apply` | 版本闸门与插件装载由宿主实际解析 SemVer/清单；离线只能检查字符串 |
| V-R2 | 打开真实设置页的设置 section，修改 provider/apiKey 并保存；重启宿主再查看配置 | 页面无 React error #525；保存调用 `configEditor.edit` 成功；配置写入 profile 并在重启后保留；`/providers` 返回 200 而非 503 | 涉及真实 React 19.3.1 渲染、真实 `ConfigEditor.entries()` 的 include 过滤、profile 文件与热重载 |
| V-R3 | 在会话 composer 看到按钮；点击打开右侧栏 tab；查看模型列表；切换会话/刷新 | 按钮作为 `conversation.composer.dock` 列表项正常显示（`order:99`）；`sidebarRightTabs.register` 与 `openTab` 正常打开/切换；`props.useChat` 返回会话快照；`modelDirectories` 目录与 `ModelDirectory.store` 订阅可用 | 需要真实 session/composer/侧栏服务与用户会话；fake ctx 无法覆盖 slot 渲染与标准 props 注入 |
| V-R4 | 用未认证/跨站 HTTP 请求访问 `/plugins/dsh-gemini-image/providers` 等接口；再从插件 UI 正常调用 | 未认证外部请求由宿主 `WebRoute.auth='required'` 拒绝（401/403/503 按宿主认证结果），不会到达业务逻辑；同源已认证 UI 请求 200；跨站请求被 `fenceRejection` 403 | 真实 `WebServer` 的 `authorize`/`webserver/authorize` 与 token 认证只在运行中宿主有效；selftest 只验证 route 注册形状 |
| V-R5 | 在真实会话用配置的 Gemini provider 发起一次生成，分别覆盖 SSE 与 JSON 响应；检查落盘、卡片、markdown 图与结果图路由 | HTTP 响应拦截/注入按预期工作；`wrapSse` 合成 STOP、`rewriteJson` 重写且落盘；`/generations/:id/result-image` 可显示图片；无重复注入 | 需要真实上游、真实 `dsh-llm-pi-ai` 适配器、真实 sessionId 与凭据服务；selftest 的 fetch 是 fake |
| V-R6 | 用真实 v4 会话日志（含 user 图片消息）测试会话历史图片列表；在真实附件上验证右侧栏缩略图和预览；并验证 `sessions` 公开服务替代方案（若实施 P2） | `session-images` 能定位 `session.v4.jsonl.zstd` 并解析 `attachmentId`/`mediaType`；`readAttachment`/`imageUrl` 成功显示；若改用 `ctx.get('sessions')` 行为一致 | 需要本机真实 `$DSH_HOME\sessions` 数据、zstd 日志与真实附件存储；离线 fake 仅验证形状 |
| V-R7 | 切换界面语言（zh/en）；刷新页面/重开桌面；关闭再打开侧栏 tab | 文案随 locale 切换并保持；`localStorage` 的 tab 决策使面板按预期重新打开或保持关闭；共享样式 `<style data-slot...>` 不重复/不残留 | 需要真实浏览器环境与持久化 localStorage；浏览器生命周期无法用 Node 断言 |
| V-R8 | 在打包桌面宿主中读取 `process.versions.node`（或检查启动日志） | 满足宿主 `^24.22.3 \|\| >=26.13.1`；插件在 Node 24.22.3 下正常运行 | 打包版与开发环境 Node 可能不同；`node-24-22-3` 指南指出桌面版内置 Node 24.22.3 |

---

## 6. 未验证项与剩余风险

1. **本报告未做运行时验证**：没有启动/重启桌面宿主，没有打开真实 UI，没有运行 `node selftest.mjs`，也没有访问真实上游 API；所有结论来自本机 0.3.0-rc.4 安装包源码与官方指南文本（及任务提供的旧验证版本 0.2.2-rc.5）。因此 V-R1～V-R8 是交付前必须补的真实环境验证项，不能用 selftest 代替。
2. **指南覆盖缺口**：0.3.0-rc.4 安装包只有到 `v0.3.0-rc.2` 的 upgrade-guide 目录，没有 rc.3/rc.4 指南；按 `upgrading.md` 我们以目标源码逐项核对了插件实际使用的 surface（第 2 节），未依赖其他版本文档推测。对插件未使用的 CUA/Forge/Office/PTC/工具等 surface，仅按指南清单跳过，未读内容，也未验证（不影响本插件）。
3. **`WebRoute.auth` 行为只由源码与指南核对**：`PKGS\dsh-host-webserver\src\index.ts:117-125,520,635-643,784-791` 与 `v0.2.2-rc.2\connection-page-peer` 一致；真实 HTTP 准入（含 token/回环规则）需 V-R4 实测。
4. **`ConfigEditor.entries()` 的 include 过滤是潜在风险**：`PKGS\dsh-config-editor\src\index.ts:67-68` 只接受 `entry.parent.tree.ctx.fiber.entry?.id === 'include'` 的条目。插件当前 `ctx.fiber.entry` 是否总在该集合中，源码模式与目标 `dsh-settings` 一致，但未在真实 profile 上执行保存；需 V-R2 实测。若失败，需按目标 `dsh-settings` 的服务调用方式调整，不可绕过 ConfigEditor 直接写 profile。
5. **`ctx.get('uiConversation').sessions` 是 TypeScript private 字段**：目标运行时存在、当前可用（C-10），但未来版本可能改为 `#private` 或移除；建议按第 4 节 P2 迁移到公开 `ctx.get('sessions')`，至少要在交付说明中记录该私有依赖。
6. **真实 v4 日志/附件布局**：已核对 `sessionDir` 为 `sessions/<项目目录>/<sessionId>/session.v4.jsonl.zstd`（`PKGS\dsh-session-persistence-jsonl\src\format.ts:270-308`），且 user 图片 block 形状与插件解析匹配；实际 `$DSH_HOME` 下是否存在 `_no-cwd` 项目目录、`$DSH_HOME` 与 desktop profile 的会话根目录映射，需 V-R6 用真实日志确认。若读取失败，插件当前对历史图片是降级（不致命）还是报错，需实测观察。
7. **测试失真风险**：现有 `selftest.mjs` 的 `connection.requestRejection` mock 会让旧测试继续“证明”已移除的 API 正常；实现时必须先更新该 mock/断言，否则 V-2 通过不代表 H-5 已修复。
8. **`engines.node` 与宿主 Node 差异**：插件声明 `^22.19.0 || >=24.0.0`，目标宿主声明 `^24.22.3 || >=26.13.1`。当前桌面版 Node 24.22.3 同时满足两者，`node-24-22-3` 指南也未要求插件改 `engines.node`；本报告不把它列为阻塞项，仅记录存在声明差异。
9. **模型能力/枚举变化**：pi-ai 1.8/1.9 的模型目录变化（`pi-ai-model-catalog`、`pi-ai-1-9-model-catalog`）不破坏插件代码，但可用模型/图片能力集合可能变化；真实目录验证见 V-R3/V-R5。

---

## 附：本次审计实际核对的目标源码（供复核）

- `DSH_PKG\package.json:4,194-196`
- `PKGS\dsh-host-webserver\src\index.ts:117-125,520,635-643,784-791`
- `PKGS\dsh-client-connection\src\rpc-host.ts:58-136`；`rpc.ts:121-123`
- `PKGS\dsh-llm-pi-ai\src\index.ts:140,300`；`types.ts:6-10`；`adapter.ts:268-294`
- `PKGS\dsh-llm\src\index.ts:78,1175`；`types.ts:86-89,497-501`；`request-images.ts:27-29`
- `PKGS\dsh-session-store\src\index.ts:785-790`；`PKGS\dsh-session\src\session.ts:31-47`；`types.ts:92,97-112,310`；`surface.ts:120-133`
- `PKGS\dsh-session-persistence-jsonl\src\format.ts:270-308,326`；`PKGS\dsh-session-format-v3-to-v4\src\content.ts:24-33,55-70`
- `PKGS\dsh-config-editor\src\index.ts:54,62,67-68,81,136-140,215`
- `PKGS\dsh-settings\src\index.ts:224,385-393`；`PKGS\dsh-credentials\src\index.ts:170,207,218`；`PKGS\dsh-plugin-manager\src\index.ts:382`
- `PKGS\cordis\src\fiber.ts:214,443-446`；`context.ts:42`；`registry.ts:176,300`
- `PKGS\dsh-client-modules\src\client\manifest.ts:244-256,428,451-468`；`system.ts:510-514`；`PKGS\dsh-package-manifest\src\types.ts:87-93`；`src\client-module.ts:49-70`
- `PKGS\dsh-client-ui-react\package.json:39-44`；`lib\client.js:2`；`lib\client.react.js`（version 19.3.1）；`lib\react-dom-client.js`（legacy element / error #525）
- `PKGS\dsh-client-ui-renderer\src\client\registry.ts:228`；`PKGS\dsh-client-ui-slots\src\client\index.ts:155,1059,1268`
- `PKGS\dsh-client-ui-settings\src\client\contract\slots.ts:80,172-175`
- `PKGS\dsh-client-ui-conversation\src\client\contract\slots.ts:319,687`；`conversation\assembly.ts:311,329,368-397,419-421`
- `PKGS\dsh-client-ui-sidebar-right\src\client\contract\slots.ts:59-64,73-78,179`；`tab-registry.ts:94-139,253`；`service.ts:424`；`index.ts:185-186,231`；`SidebarRight.tsx:211,225`
- `PKGS\dsh-client-ui-chat\src\client\contract\slots.ts:411-415`
- `PKGS\dsh-client-ui-model-selection\src\client\service.ts:26,67`；`directory.ts:21-38,50-54`
- `PKGS\dsh-api-settings-controller\src\types.ts:56-70`
- `PKGS\dsh-api-session-controller\src\client\contract\sessions.ts:189`；`service.ts:106-109,574`；`contract\session.ts:109-111`；`sessions\session.ts:353-361`
- `PKGS\dsh-client-locale\src\client\index.ts:75-82,228,239,403-404,459-460`
- 官方指南：`GUIDES\README.md` 及第 1.3 节列出的 `guide.zh.md`（含范围外旁证 `GUIDES\v0.2.2-rc.2\connection-page-peer\guide.zh.md`）
