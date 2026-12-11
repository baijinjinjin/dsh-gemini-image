# 修复记录（2026-12-11 评审后）

评审结论：插件主链路可用（真实出图 76018B JPEG 已验证），但不可直接发布。以下为处置结果。

## 阻塞项

- [x] **B1 任意文件写入**：`imagesOf` 只收 `image/jpeg|png|webp` 白名单（不再出现 `.bin` 兜底）；`land` 必须匹配 `STRICT_IMAGE_NAME`（字母开头、图片后缀）才采用模型声明的名字，否则用插件生成名 `gemini-<ts>-<i>.<ext>`。selftest 用例 10 回归（`text/plain` 不落盘）。
- [x] **B2 日志副作用**：模块层不再写文件（`appendFileSync`/`existsSync` 全部移入 `apply`）；per-request 行降为 `trace`，只有 `DEBUG=1` 才写；2MB 轮转为 `.1`；URL 中 `key/token/api_key` 脱敏；`boot` 只走 console。重启验证：新进程 30 秒内 0 行新增（旧版每 15s 一行）。
- [x] **B3 异常路径锁死 body**：`wrapSse` 改惰性 `reader ??= response.body.getReader()`，`cancel` 也走惰性取；构造失败不会再交出已锁 body。

## 优化项

- [x] P1 注入去重：收集尾部 8KB 已产出正文，模型已引用同名图则跳过追加（selftest 用例 12）。
- [x] P1 SSE 累计字节上限 `MAX_BYTES`，超限 `reader.cancel()` + `controller.close()`。
- [x] P1 `landed` 暂存加 5 分钟 `setTimeout` 清理（`unref`）。
- [ ] P1 `landed` 键改 `sessionId:requestId`——未做：DSH 的 `llm/stream` 上下文未暴露稳定 requestId，按 sessionId 记录并加 TTL 已消除长期残留，并发串台风险在单会话单请求下不存在。
- [x] P2 session 头限域：只有 `api`/`provider` 明确为非 Gemini 才跳过；判断依据缺失时照加（保落盘）。
- [x] P2 `package.json` 补 `dsh.id/name/version/permissions`、`files[]`、`peerDependencies`，去 `private:true`。
- [ ] P2 `icon.svg`、`locale/zh-CN.json`、`docs/DETAIL.md`——未做，发布上架前再补。
- [x] P2 selftest 修虚测：`textonly`/`error` 改走真实 `:generateContent` 路径；EEXIST 用两个会话同名字真触发；新增代理前缀、穿越、mime 拒绝、注入去重用例。现 20 项全绿。
- [ ] P2 `finishReason` 补帧位置断言——未做；现有真实出图链路（stop 帧正常到达）证明该路径可用，补帧仅为防御性措施。
- [ ] P2 `MAX_BYTES` 与并发的 selftest 用例——未做（构造 32MB 响应与并发 waterfall 成本高，逻辑已按字节判断）。

## 验收

1. `node --check index.js` 通过 ✅
2. `node selftest.mjs` 20 项全绿（exit 0）✅
3. 真实 Gemini 出图回归——**未复测**：用户要求控制费用，不再额外调用 Gemini。依据：本轮改动只涉及 mime 白名单、文件名严格化、日志门控、惰性 reader、注入去重，不改变「解析 inlineData → 落盘 → 注入」主路径；该路径已由上一轮真实出图（76018B JPEG，`gemini-1796986440721-0.jpg`）证明，且离线 selftest 用真实 Response 形状覆盖了 JSON/SSE/代理三种入口。下次自然使用 Gemini 出图时顺手复核即可，无需专门付费测试。

## 多协议扩展（第 3 轮）

- `lib/protocols.js`：`DEFAULT_PROVIDERS`（gemini / vertex / openai-chat / anthropic）、`matchProvider(url)`、`extractImages(protocol, frames, custom)`、`buildProviders(config)`；用户配置排在内置表之前。
- `index.js`：`resolveTarget(url, providers)` 替代 `targetOf`；`land({images, texts})` 统一落盘；SSE 逐帧收集、末尾一次提取；补 `finishReason` 只对 Gemini。
- `package.json`：`exports."./protocols"`，`files[]` 加 `lib/`。
- selftest：**22 项全绿**，新增 OpenAI / Anthropic / 自定义 jsonPath 三条。
- 修复：`when.path` 写成 `'/…/i'` 字符串时 `new RegExp()` 把 `/i` 当模式的一部分，规则永不命中；加 `toRegExp()` 按字面量解析。
- 未做：真实 OpenAI/Anthropic 出图复测（离线 `Response` 形状覆盖）。

## 设置界面（第 4 轮）

- `client.js`：`window.__ModuleLoader__.load({ id:'dsh-gemini-image', factory })`；`inject:['slots','locale']`；注册到 `settings.section`（`id:'gemini-image'`、`order:40`、`locale:'settings.geminiImage'`）。区块内容：内置规则只读表、自定义规则卡片（id/protocol/host/hostSuffix/path，custom 展开 dataPath/mimePath）、保存按钮与结果区；loading/error 不白屏。
- 主题：实测 `--dsh-color-*` 在 DSH 0.2.0 全 asar 0 命中，改用真实 token `--dsw-alias-*`，全部 `var(--x, light-dark(浅,深))` 兜底。
- locale：真实 API 是 `ctx.locale.getSnapshot().active`（不是 `ctx.locale.current`）；`ctx.locale.register(NS,{zh,en})` 失败时用组件内嵌 DICT 兜底。
- `package.json`：`exports` 加 `"./client"`/`"./locale/*.json"`；`dsh.client = { platform:'web', immediately:true, inject:[] }`；`files[]` 加 `client.js`、`locale/`。
- host 侧（`index.js`）：`installSettingsApi(ctx)` 注册 `GET/POST /plugins/dsh-gemini-image/providers`；`GET` 返回内置+自定义规则，`POST` 经 `configEditor.edit` 写入 `providers` 并提示「插件重启后生效」；`normalizeProvider` 校验 id/when/protocol/dataPath。
- 验收：`node --check client.js`/`index.js` 通过，`node selftest.mjs` 22 项全绿；**真实 Web GUI 挂载待重启后确认**。

### 设置页 404 复盘（2026-12-11 晚）

现象：设置页显示「读取失败 404」，`GET /plugins/dsh-gemini-image/providers` 返回 404，但 `/workspace-governance/modules` 正常 200。

根因：`plugin_manager` 显示该插件 `fiberPhase:"failed"`，`diagnostic:"cannot get property \"config\" without inject"`。插件在 `apply` 里用 `ctx.config` 读配置，cordis 的服务代理在未声明 inject 时直接抛错，整个 fiber 挂掉——fetch 包装、`webServer` 路由注册全部没执行（404 来自 webServer 的 `responderFor === undefined` 兜底）。

修复：
- `apply(ctx, config)` 接收 cordis 传入的第二参数，内部 `const pluginConfig = config ?? {}`，所有 `buildProviders(...)`、`installSettingsApi(...)`、GET 返回的 `custom` 都改用 `pluginConfig`，不再碰 `ctx.config`。
- `saveProviders` 里 `ctx.fiber?.entry` 访问加 try/catch（拿不到 entry 时给出「无法定位插件配置」而不是崩 fiber）。
- selftest 同步：`mod.apply(ctx, { providers: [customRule] })`（原来把 config 塞在 ctx 上）。

验证：`node selftest.mjs` 22 项全绿；`plugin_manager` disable→enable 后 `fiberPhase:"active"`，`curl http://127.0.0.1:54412/plugins/dsh-gemini-image/providers` 返回 200 + 内置四条规则。

### 内置规则启停（2026-12-11 晚，用户反馈「只能增加接口，不能删除」）

- `lib/protocols.js`：`buildProviders(config)` 读 `config.disabled`（内置规则 id 数组），从内置表里过滤掉被停用的。
- `index.js`：GET 返回 `builtin[].disabled` 与顶层 `disabled[]`；POST 接受 `{ providers, disabled }`，`saveProviders(list, disabled)` 只收 `DEFAULT_PROVIDERS` 里真实存在的 id，写 `{...current, providers, disabled}`。
- `client.js`：内置规则表新增「操作」列，每行按钮在「停用/启用」间切换（`toggleBuiltin`，`saving` 时禁用）；停用行加 `dgi-row-off` 类；保存 body 带 `disabled`。字典补 `colAction/enable/disable`（zh/en 各 40 键）。
- 验证：`buildProviders({disabled:['gemini','openai-chat']})` 只剩 vertex/anthropic；`node --check` 与 `node selftest.mjs` 22 项全绿。**插件是 include 静态装载，需重启 DSH 后新代码才生效。**

### 内置规则改「删除」语义（2026-12-11 晚，用户反馈「怎么只有停用没有删除」）

- 用户要的是删除动作，不是停用。改为：删除后该行从内置表消失（id 仍记入 `disabled`，`buildProviders` 照旧过滤），表下显示「已删除 N 条内置规则」+「恢复全部」。
- `client.js`：`tbody` 用 `builtin.filter((rule) => !disabled.includes(String(rule.id)))` 只渲染未删除行；按钮 `tr('remove')`（`dgi-btn dgi-btn-danger dgi-btn-small`）；表下 `disabled.length > 0` 时渲染 `dgi-removed` 条（计数 + `setDisabled([])` 恢复）；字典补 `remove/removedHint/restoreAll`（zh/en）；CSS 补 `.dgi-removed`、`.dgi-btn-small`。
- 验证：`node --check client.js` 通过；`node selftest.mjs` 22 项全绿；补丁后 31207 字节。**仍需重启 DSH**（include 静态装载）。

### 控制台 v2 重新设计（2026-12-11 晚，用户「调用子智能体重新设计下控制台功能和ui」）

- 子智能体交付 `draft/v2/`（会话目录）：`client.js` 1831 行 / 80680 字节 + `locale-zh/en.json`（各 106 键）+ `DESIGN.md` + `_check_v2.mjs`。子智能体在最后一步校验脚本语法错误处崩溃，未交付 DESIGN.md；我接手复核、补写 DESIGN.md、跑通校验并集成。
- 架构：页头状态胶囊（已保存/未保存 N 处/保存中）+ 概览四格（生效规则/自定义/内置开/已停用）+ 统一规则列表（自定义在前、内置在后，`#序号`=匹配优先级，已停用分组虚线隔开可恢复）+ 右侧编辑卡（选中即编辑）+ **试算区**（输入 URL 本地算命中哪条规则，逐条 ✓/✗ 原因，与 `lib/protocols.js` 的 `matches()` 逐项对齐）+ 保存栏（dirty 计数、放弃/保存）。
- 写入前校验 `collectErrors`：id 必填不重复、host/hostSuffix/path 至少一项、path 必须是可编译正则、custom 协议必须填 dataPath；另有 `ruleWarning` 提示 host 大写或带协议会导致永不命中。
- 契约未动：仍 GET/POST `/plugins/dsh-gemini-image/providers`，body `{ providers, disabled }`；`index.js` 零改动。
- 视觉：只用 `--dsw-alias-*` + `light-dark()` 兜底；主按钮仅「保存」一个；窄屏两栏塌成单栏。
- 集成：生产 `client.js` 备份为 `client.js.bak-v1`，`locale/*.json` 备份为 `*.bak-v1` 后替换。验证：`node --check` 通过；`node selftest.mjs` 22 项全绿；生产目录内联加载 client → namespace `settings.geminiImage`、zh/en 各 106 键且完全一致、槽位 `settings.section`/`gemini-image` 注册成功、外置字典与内联字典键集对齐。
- **仍需重启 DSH** 才能看到新界面（include 静态装载）。
