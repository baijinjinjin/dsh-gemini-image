# VERIFY-0.2.2 — dsh-gemini-image 真机验证与独立复核

- 验证时间：2026-12-13 22:00–22:35（Asia/Shanghai）
- 验证对象：`C:\Users\Administrator\.dsh\plugins\dsh-gemini-image`（HEAD `92ff765` + t2 未提交改动）
- 运行环境：DSH `0.2.2-rc.5`（Electron 44.7.0 / Node 24.21.0 宿主）、`@earendil-works/pi-ai 1.3.0`、`@deepseek-ai/cordis 4.1.0`、本机 CLI `node v22.23.2`
- 取证方式：本机文件系统 + `app.asar` 归档内源码（只读）+ 插件 HTTP 路由探测 + 两份独立脚本端到端复跑
- 约束遵守：**未修改任何源码**（`index.js` / `client.js` / `lib/protocols.js` / `selftest.mjs` / 中英 README 均未触碰），只新增本文件

**一句话结论**：t1 的 6 条关键接口结论全部可复现成立；t2 的两处代码修复经端到端复跑确认有效（dataUrl 4/4、request-headers 7/7），中英 README 已同步；插件在当前 desktop profile 中**确实已加载且无加载错误**（设置 API 真实返回 200）。遗留问题集中在文档措辞：t2 改写后的英文/中文 README 第 3、6 条仍与 `rewriteJson` 的真实行为不完全一致（实测反例见 §4.4），需要一次追加文档修正。

---

## 1. 验证项 1：重跑 `selftest.mjs`

【验证项】插件自带自测能否在当前代码状态下全部通过、退出码是否为 0。

【命令/证据】

```bash
cd C:/Users/Administrator/.dsh/plugins/dsh-gemini-image
node selftest.mjs
```

- 退出码：`0`
- 统计：`PASS` 22 项，`FAIL` 0 项
- 末行：`全部通过；临时目录 C:\Users\ADMINI~1\AppData\Local\Temp\genimg-ylP10e`
- 覆盖到的行为：JSON/SSE 落盘与字节一致、已有文件不覆盖、非目标端点透传、无图不产生文件、错误响应原样、重复引用不覆盖、代理前缀（`/bili/https://…`）可落盘、`../../evil.jpg` 收敛、`text/plain` 拒收、正文无引用时注入、已引用时不重复注入、OpenAI / Anthropic / 自定义 provider 提取、卸载还原 fetch、重复 `apply` 不套娃。

【结论】通过。22/22 PASS、退出码 0，与 t2 报告一致。注意：该自测的「响应体未被修改」用例只比较 JSON 语义（`body1.candidates[0].content.parts[1].inlineData.data === b64`），**不能**证明响应字节未被重新序列化——这也是 §4.4 那个文档问题未被自测发现的原因。

---

## 2. 验证项 2：运行环境版本

【验证项】`app.asar` 内 `dsh/package.json` 与 `node_modules/@earendil-works/pi-ai/package.json` 的实际版本，以及 README `Requirements` 是否与 `package.json engines` 一致。

【命令/证据】

- `D:\DSH\DSHharness\resources\app.asar` 是文件（209 MB）而非目录，其内路径无法直接用 `ls` 访问；本次用自写的 asar 头解析（`asar` 头：`offset(4)=pickle 头长度`、`offset(12)=JSON 长度`、`offset(16)` 起为 JSON 清单、数据区 `8 + headerPickle` 起）读取归档内文件。
- `dsh/package.json`：`"version": "0.2.2-rc.5"`；依赖中 `@deepseek-ai/cordis: 4.1.0`、`@deepseek-ai/dsh: 0.2.2-rc.5`、`@deepseek-ai/dsh-client-ui-cordis: 0.2.2-rc.5` 等均为 `0.2.2-rc.5`。
- `dsh/node_modules/@earendil-works/pi-ai/package.json`：`"name": "@earendil-works/pi-ai"`、`"version": "1.3.0"`。
- 本机 CLI：`node --version` → `v22.23.2`。
- 插件 `package.json:43-49`：`engines.node = "^22.19.0 || >=24.0.0"`、`engines.dsh = ">=0.2.0-rc.1 <0.3.0-0 || >=0.2.2-0 <0.3.0-0"`，与 `README.md:27` / `README.zh.md:27` 的要求行逐字一致。

【结论】通过。运行环境确为 DSH `0.2.2-rc.5` + pi-ai `1.3.0` + cordis `4.1.0`；插件声明的 Node/DSH 版本区间覆盖当前环境。

---

## 3. 验证项 3：插件是否被当前 profile 加载、有无加载错误

【验证项】当前 desktop profile 是否启用本插件；进程内是否真的加载成功（不只是配置文件写着）；有无加载错误。

【命令/证据】

**(a) 静态配置——已启用**

- `C:\Users\Administrator\.dsh\profiles\desktop\package.json`
  - `dependencies` 含 `"dsh-gemini-image": "link:C:/Users/Administrator/.dsh/plugins/dsh-gemini-image"`
  - `dsh.profile.bundles` 列表包含 `"dsh-gemini-image"`
  - 文件时间 12-13 19:10
- `C:\Users\Administrator\.dsh\profiles\desktop\node_modules\dsh-gemini-image` 是指向插件目录的 symlink（链路可解析）。
- `C:\Users\Administrator\.dsh\profiles\desktop\.dsh-market\state.json`（12-13 19:10）：`{"disabled":[],…}`，插件不在禁用列表。
- `plugin-operations\operations.jsonl` 时间线：12-11 13:15 disable → 13:16 enable → 14:04 disable → 14:06 enable（均 `restart-required`/`unmanaged-plugin`）；**12-13 09:19:33Z/09:19:39Z（本地 17:19）有一次 `reason:"bundle"`、`enabled:false`、`application:"applied"` 的禁用**；之后无 enable 操作记录，但 19:10 profile 的 `package.json` 与 `state.json` 已恢复为含插件 / 未禁用。时间线不完整（见风险 R6），以运行期证据为准。

**(b) 运行期——进程内确实已加载（关键证据）**

桌面端 Web GUI `http://127.0.0.1:59580` 正在监听（`netstat` 可见 PID 16764 LISTENING）。探测插件通过 `ctx.inject(['webServer'])` 注册的设置 API（`index.js:816-834`，prefix `/plugins/dsh-gemini-image`）：

| 请求 | HTTP 状态 | 说明 |
| --- | --- | --- |
| `GET /plugins/dsh-gemini-image/providers` | **200** | 插件设置 API 真实响应 |
| `GET /plugins/__no_such_plugin__/x` | 404 | 对照：未加载的插件前缀返回 404 |
| `GET /api/health` | 401 | 网关鉴权存在，但不影响上面的 404/200 区分 |

`GET /plugins/dsh-gemini-image/providers` 响应体（截断）：

```json
{"ok":true,"builtin":[
  {"id":"gemini","when":{"host":["generativelanguage.googleapis.com"],"path":"/(?:stream)?generateContent$/i"},"protocol":"gemini","disabled":false},
  {"id":"vertex","when":{"hostSuffix":["-aiplatform.googleapis.com"],"path":"/(?:stream)?generateContent$/i"},"protocol":"gemini","disabled":false},
  {"id":"openai-chat","when":{"path":"/chat/completions$/i"},"protocol":"openai","disabled":false},
  {"id":"anthropic","when":{"path":"/v1/messages$/i"},"protocol":"anthropic","disabled":false}],
 "custom":[],"disabled":[]}
```

这份响应同时证明三件事：① 插件模块 `apply()` 完整执行到末尾（`installSettingsApi` 是 `apply` 最后一步，`index.js:684-690`）；② 注册的默认规则与 `lib/protocols.js:11-32` 完全一致；③ webServer 依赖注入成功（`ctx.inject(['webServer'])` 生效）。

**(c) 日志——无加载错误痕迹**

- 插件文件日志 `C:\Users\Administrator\.dsh\logs\dsh-gemini-image.log`（101 KB，最后写入 **12-11 20:25**）里有 0.2.0 时代真实命中记录：`2026-12-11T12:25:45.279Z host #1 generativelanguage.googleapis.com`、`12:25:45.305Z gemini-host https://generativelanguage.googleapis.com/v1beta/models/gemini-nano-banana-3:generateContent`，说明插件曾在真实进程内成功包装 fetch 并命中 Gemini。
- 该文件 12-13 无新行是**预期**的：`index.js:88-92` 的启动留痕走 `console.log`（DSH 自行收集），只有 URL 命中/落盘才 `trace()` 写文件；本轮会话没有向 Gemini 发过请求，因此不产生新记录。不能用「日志无 12-13 记录」推断插件未加载。
- 桌面端 `AppData\Roaming\@deepseek-ai\dsh-desktop\logs` 只有 11-19 / 11-28 / 12-09 的 `crash-*.log`（均为旧崩溃），12-13 无崩溃日志；`crash-2026-12-09…` 与插件无关（React 错误 #62）。

【结论】通过。插件在当前 desktop profile 中处于启用状态，且**运行期确实已加载**（设置 API 200 + 规则表准确），未发现加载错误。取证边界：插件启动日志只进 console，不落文件；本轮未发真实 Gemini 请求，故「线上请求 → 插件命中 → 落盘」这条链路只有 12-11 的历史日志与离线端到端脚本佐证（见风险 R4）。

---

## 4. 验证项 4：t2 每条改动复核（是否与代码行为一致 / 中英是否同步 / 有无新矛盾）

复核基线：`git status` 显示 t2 改动为 `M README.md`、`M README.zh.md`、`M index.js`、`M lib/protocols.js`（未 commit）。逐条核对如下。

### 4.1 代码修复 1：`lib/protocols.js` 的 `dataUrl` 大小写

【改动】`normalizeData` 由 `encoding === 'dataurl'` 改为 `String(encoding).toLowerCase() === 'dataurl'`。

【复核方式】不读 t2 的临时脚本，另写独立脚本 `C:\Users\Administrator\AppData\Local\Temp\t3-dataurl-verify.mjs`：用真实 `index.js` 加载 4 条 custom provider 规则（`encoding` 分别为 `dataUrl` / `dataurl` / `DATAURL` / `base64`），mock fetch 返回 `data:image/png;base64,…` 形式的值，观察是否落盘。

【结果】退出码 0，4/4 PASS：

```
PASS  encoding=dataUrl  新增=gemini-…-0.png
PASS  encoding=dataurl  新增=gemini-…-0.png
PASS  encoding=DATAURL  新增=gemini-…-0.png
PASS  encoding=base64   新增=gemini-…-0.png
```

【结论】修复有效且大小写不敏感；`base64` 语义未回归。设置页写入的是驼峰 `dataUrl`（`index.js:726` 的 `rule.encoding === 'base64' || rule.encoding === 'dataUrl'`），因此该修复恢复了「设置页选定 dataUrl 后能真正提取 data URL」的路径。

### 4.2 代码修复 2：`index.js` 的 `onRequestHeaders`

【改动】删除对不存在的 `request.providerConfig.api` / `request.api` 的读取，改用 `request.baseURL` 主机正则 + `provider === 'geminiapi'` 兜底。

【独立取证】`dsh-llm-pi-ai/src/types.ts:6-10`（asar 内）确认 `PiAiRequestHeaderContext` 只有 `provider` / `model` / `sessionId` / `purpose` + `baseURL`，**没有** `api` / `providerConfig`；`adapter.ts:252-268` 构造该对象并在 `prepare()` 之后用 `attributionHeaders()` 覆盖；`src/index.ts:108-114` 声明 `llm-pi-ai/request-headers` 为 waterfall，`:242` 用 `ctx.waterfall` 派发。至此「原来恒为空」的前提成立。

【复核方式】独立脚本 `C:\Users\Administrator\AppData\Local\Temp\t3-headers-verify.mjs`：捕获插件真实注册的 `llm-pi-ai/request-headers` 监听器（数量 1），按真实签名 `(request, headers, next)` 逐用例调用。

【结果】退出码 0，7/7 PASS：

| 用例 | 注入会话头 | 期望 |
| --- | --- | --- |
| profile 真实 google provider（`baseURL=https://generativelanguage.googleapis.com/v1beta`） | 是 | 是 |
| `geminiapi` + Gemini baseURL | 是 | 是 |
| Vertex（`us-central1-aiplatform.googleapis.com`） | 是 | 是 |
| DeepSeek 端点（`api.deepseek.com`） | 否 | 否 |
| 无 baseURL、provider=openai | 否 | 否 |
| provider 与 baseURL 都为空（兜底） | 是 | 是 |
| Gemini 但无 `sessionId` | 否 | 否 |

【结论】修复正确，且解决了 t1 指出的真实风险：本机 profile 的 Gemini provider 名是 `google`（`profiles/desktop/cordis.patch.yml:937-938`，`baseURL: https://generativelanguage.googleapis.com/v1beta`），不是 `geminiapi`，旧代码在该 profile 下会漏加会话头、导致图片无法落到会话工作区；新代码按 baseURL 命中。

### 4.3 README 中英同步

【复核方式】逐段比对 `README.md` 与 `README.zh.md`（各 86 行，`git diff` 各 23 行变动，含开头新增语言互链各 1 行）。

【结果】8 处内容改动**逐条对应、语义一致**：

| 主题 | EN | ZH |
| --- | --- | --- |
| SSE/JSON 转发与重新序列化 | L17 | L17 |
| 去重只比已落盘文件名 + 正文末 8192 字符 | L19 / L73 | L19 / L73 |
| 一次性 JSON 补 STOP 的条件 | L20 | L20 |
| 64 MB 边界（JSON 已读入 / SSE 停止读转发） | L23 | L23 |
| 试算不模拟代理前缀剥离 | L49 | L49 |
| 实际协议覆盖 + 官方端点同路径也命中 | L69 / L74 | L69 / L74 |
| 冲突只试两个候选名 | L71 | L71 |
| 日志 2 MB 轮转只留 `.1`、失败静默 | L75 | L75 |

另：内置规则表（EN L53-56 / ZH L53-56）的 host/hostSuffix/path 与运行期 API 返回一致（唯一差异是表格省略了 path 的 `/i` 标志，见风险 R8）。

【结论】中英同步通过，没有单向改动。

### 4.4 新矛盾：第 3、6 条对「重新序列化」的描述与实现不符（实测）

【验证项】`rewriteJson`（`index.js:535-569`）的真实重建条件，与 README 第 3 条「a JSON body is read in full, and the response is re-serialized only if a `finishReason` had to be added」/ 第 6 条「any other shape is passed through unchanged」是否一致。

【命令/证据】独立脚本 `C:\Users\Administrator\AppData\Local\Temp\t3-reserialize-check.mjs`：原始响应体带可识别空白（`"key" :`），经插件 `fetch` 包装后读回文本，比较是否与原始字节相同。

| 用例 | 原始响应 | 重新序列化 | 是否补 STOP |
| --- | --- | --- | --- |
| A 带 `finishReason:"STOP"` + 图片 + 文本 | 257 字节 | **是**（222 字节，空白消失） | 否 |
| B 无 `finishReason` + 图片 | 213 字节 | 是 | 是 |
| C 只有文本、无 `finishReason` | 77 字节 | 是 | 是 |
| D 无 `candidates`（`promptFeedback`） | 51 字节 | 否（原样） | 否 |
| E 只有 `finishReason`、无图无文本 | 67 字节 | 否（原样） | 否 |

代码依据（`index.js:535-569`）：早退条件只有三种——响应体为空/超 64 MB、`JSON.parse` 失败、**`collected.images.length === 0 && collected.texts.length === 0`**；否则一律 `return new Response(JSON.stringify(payload), …)`。而 `lib/protocols.js:117-132` 的 `geminiOf` 会把 `parts[].text` 收进 `texts`，因此**任何带文本或带图的 JSON 响应都会重建**，只有「既无图又无文本」才原样返回——用例 A 正是反例：无需补 `finishReason`，仍被重新序列化。

【结论】**不一致**。这与 t2 自己的目标（修掉说明与行为不一致）相悖，属于 t2 改写时留下的新矛盾；功能无影响（重建后的 JSON 语义等价，`selftest` 的语义断言仍通过），但文档字面仍不准确。建议后续把第 3 条改为「JSON 响应在提取到图片或文本时会按解析结果重新序列化；只有既无图片也无文本的响应才原样返回」，第 6 条同步限定。第 6 条另一处「any other shape is passed through unchanged」在「多帧数组、最后一帧不带 `candidates[0]`、但前面的帧带图」时同样不成立（该形状会重建但不补 STOP）。

---

## 5. 验证项 5：从 `app.asar` 重新取证 t1 的接口结论（6 条，独立于 t1/t2 的结论）

> 说明：`app.asar` 是归档文件，`D:\…\app.asar\dsh\package.json` 这种路径在磁盘上不存在（已实测 `No such file or directory`）。以下均通过自写的 asar 头解析读取归档内文件，行号为归档内文件行号。

### 5.1 cordis：`ctx.on(name, listener, { global, prepend })` 合法

- `dsh/node_modules/@deepseek-ai/cordis/lib/index.js:951-959`：`on(name, listener, options)`，`if (typeof options !== "object") options = { prepend: options }`（boolean 是 `prepend` 简写），随后 `register(label, name, listener, options)`。
- 同文件 `:919-929`：`register` 用 `const method = options.prepend ? "unshift" : "push"`，并把 `{ ctx, callback, ...options }` 整体入册——**`global` 选项被原样保存**。
- 同文件 `:832-834`：`_resolve` 派发时按 `(hook.global || !filter || filter.call(thisArg, hook.ctx))` 过滤，`global: true` 的监听器不受上下文过滤影响。
- 同文件 `:905-930`：`waterfall(...args)` 取 `_resolve("waterfall", args)`，`args.pop()` 为最内层 `next`，逐个回调 `[...args, next]`。

【结论】与 t1 一致：插件 `index.js:343` 的 `ctx.on('llm-pi-ai/request-headers', …, { global: true })` 与 `:683` 的 `ctx.effect(...)` 均合法。

### 5.2 `llm/stream` 是 waterfall，`StreamChunk` 为 7 元联合

- `dsh/node_modules/@deepseek-ai/dsh-llm/src/index.ts:76`：`'llm/stream'(this: LlmRuntime, options: GenerateOptions, next: () => AsyncIterable<StreamChunk>): AsyncIterable<StreamChunk>`，`:74` 标注 `@mode waterfall`；`:1193-1195` 经 `this.ctx.waterfall('llm/stream', …)` 派发。
- `dsh-llm/src/types.ts:496-508`：`StreamChunk` = `block-start` / `text-delta` / `reasoning-delta` / `tool-call-delta` / `block-end` / `usage` / `finish` 共 7 支。

【结论】与 t1 一致：插件在 `llm/stream` 上 push `block-start` + `text-delta` + `block-end` 的合成块，类型在允许集合内。

### 5.3 pi-ai：流无 `finishReason` 会抛错（合成 STOP 的必要性）

- `dsh/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js:32`：`stopReason: "pending"` 初始值；`:162-165` 收到 `candidate.finishReason` 才映射为 `stopReason`；`:209-210` `if (output.stopReason === "pending") throw new Error("Google stream ended without a finish reason")`。

【结论】与 t1 一致。插件在 SSE 分支（`index.js:492-500`）与 JSON 分支（`:550-558`）补 `finishReason: "STOP"` 是必需项，不是可选优化。

### 5.4 `@google/genai` 走裸 `fetch`、单参调用 → 插件必须从 `Request` 读头

- `dsh/node_modules/@google/genai/dist/index.mjs:10871-10882`：`const DEFAULT_FETCHER = (input, init) => init == null ? fetch(input) : fetch(input, init)`。
- 同文件 `:10889`：`this.fetcher = options.fetcher || DEFAULT_FETCHER`；`:10900` 附近：`const res = await this.fetcher(req)`——**单参**传入 `Request`。
- `pi-ai/dist/api/google-generative-ai.js:280-284`：`new GoogleGenAI({ apiKey, httpOptions })`，**不传** `fetcher`。

【结论】与 t1 一致：插件包装 `globalThis.fetch` 能截获该调用；由于实际调用形态是 `fetch(Request)`（无 init），插件必须从 `Request` 对象取 URL 与头——`sessionIdOf(init, input)`（`index.js:296-304`）正是 `init?.headers ?? input.headers` 的兼容写法，URL 解析则在 `patchedFetch`/`resolveTarget` 里对 `input` 取 url（`index.js:619-673`）。

### 5.5 `PiAiRequestHeaderContext` 字段集（t2 改动 2 的依据）

- `dsh/node_modules/@deepseek-ai/dsh-llm-pi-ai/src/types.ts:6-10`：`interface PiAiRequestHeaderContext extends Readonly<Pick<GenerateOptions<string>, 'provider' | 'model' | 'sessionId' | 'purpose'>> { readonly baseURL: string }`。
- `dsh-llm-pi-ai/src/adapter.ts:252-268`：`Object.freeze({ provider, model, baseURL, …sessionId, …purpose })`，随后 `prepare(request, initial)`，再 `attributionHeaders()` 覆盖。
- `dsh-llm-pi-ai/src/index.ts:108-114` 声明 waterfall `(request, headers, next) => Headers`；`:242` `prepareHeaders: (request, headers) => ctx.waterfall('llm-pi-ai/request-headers', request, headers, () => headers)`。

【结论】与 t1/t2 一致：旧代码读 `request.providerConfig.api` 恒为空；t2 的 `baseURL` 判定是可用依据；插件 `onRequestHeaders(request, headers, next)` 的签名与 waterfall 期望一致，且 `return next()`（不带参数）正确。

### 5.6 `BlockAssembler` 不设终态校验：finish 之后仍可追加新块

- `dsh/node_modules/@deepseek-ai/dsh-llm/src/assembler.ts`（`push` 方法区段，约 `:55-100`）：`finish` 分支只记录 `_finish` / `_replayState` 后 `return`；`block-start` 对未占用 index 新建 partial；`text-delta` / `block-end` 仅对**已 block-end 的同一 index** 忽略（`if (partial.block) return`）。没有「finish 之后拒绝一切」的守卫。

【结论】与 t1 一致：插件在 `finish` 之后用新 index（`maxIndex + 1`）追加文本块可行，但属于「依赖装配器宽容度」——一旦上游加终态校验，插件会静默失效。这应作为已知风险保留。

---

## 6. 遗留风险

| # | 严重度 | 风险 | 依据 | 建议 |
| --- | --- | --- | --- | --- |
| R1 | 中 | README（中英）第 3、6 条仍与 `rewriteJson` 行为不符：任何带图或带文本的 JSON 都会被重新序列化，不只是「补 `finishReason` 时」 | §4.4 实测 A/B/C/D/E；`index.js:535-569`、`lib/protocols.js:117-132` | 追加一次文档修正（t2 目标未完全达成） |
| R2 | 低 | `lib/protocols.js` 新注释引用「设置页存的是驼峰 dataUrl（index.js:722）」，实际字面量在 `index.js:726`（偏差 4 行） | `index.js:720-730` | 修正注释行号 |
| R3 | 低 | `selftest.mjs` 未覆盖 `dataUrl` / `DATAURL` 分支与 `request-headers` 注入路径，t2 的定点验证只在临时脚本里，**无回归保护** | `selftest.mjs` 全文；§4.1/§4.2 均为临时脚本 | 把两段临时脚本收敛成 selftest 用例（需改源码，留给实现任务） |
| R4 | 低 | 本轮未发真实 Gemini 请求：在线链路（宿主 → pi-ai → genai → 被包装的 fetch → 真实响应 → 落盘 → 会话内联渲染）未端到端跑通；只有 12-11 的历史命中日志 + 离线脚本 | §3(c)；`index.js:88-92`（启动只进 console） | 用配置了 Gemini provider 的真实会话发一次出图请求，检查 `~/.dsh/logs/dsh-gemini-image.log` 与工作区落盘 |
| R5 | 低 | 插件加载证据依赖 HTTP 路由探测；DSH 重启或再次禁用/启用后需重验（`plugin-operations` 里 12-13 17:19 有一次 `bundle` disable） | §3(a)(b)；`operations.jsonl:677,684` | 每次升级/重启后重跑 §3(b) 探测 |
| R6 | 低 | 12-13 17:19 disable 之后无对应 enable 操作记录，profile 文件 19:10 才恢复；时间线无法从审计日志完整解释 | §3(a) | 由 DSH 侧确认 enable 写审计的时机（非本插件问题） |
| R7 | 低 | README 第 23 行「proxy prefix is unwrapped before matching」与第 49 行「试算不模拟宿主前缀剥离」并列易误读；代码里前缀剥离在 host 侧 `resolveTarget`，试算只做纯 URL 匹配 | `index.js:619-673`；`client.js:689-756`（无 proxy 剥离） | 在第 49 行补一句「试算只验证规则本身，不模拟 `/bili/` 前缀」已基本覆盖，可再明确 |
| R8 | 低 | 内置规则表省略 path 的 `/i` 标志（实际值 `/(?:stream)?generateContent$/i`），用户照抄成自定义规则会变成大小写敏感 | 运行期 API 响应 vs `README.md:53-56` / `README.zh.md:53-56` | 表格补 `/i` 或注明默认忽略大小写 |

---

## 7. 证据附录（命令清单）

| 用途 | 命令 / 位置 |
| --- | --- |
| 自测重跑 | `node selftest.mjs`（插件目录，exit 0，22 PASS / 0 FAIL） |
| dataUrl 端到端复核 | `node C:\Users\Administrator\AppData\Local\Temp\t3-dataurl-verify.mjs`（exit 0，4/4 PASS） |
| request-headers 复核 | `node C:\Users\Administrator\AppData\Local\Temp\t3-headers-verify.mjs`（exit 0，7/7 PASS） |
| 重新序列化复核 | `node C:\Users\Administrator\AppData\Local\Temp\t3-reserialize-check.mjs`（A/B/C 重建、D/E 原样） |
| asar 归档读取 | 自写头解析脚本 `C:\Users\Administrator\AppData\Local\Temp\asar-read.mjs`（`ls` / `cat` 两个子命令，只读） |
| 插件加载探测 | `curl http://127.0.0.1:59580/plugins/dsh-gemini-image/providers` → 200；对照 `…/plugins/__no_such_plugin__/x` → 404 |
| 版本取证 | asar 内 `dsh/package.json`、`dsh/node_modules/@earendil-works/pi-ai/package.json`；本机 `node --version` |

上述临时脚本全部位于系统 Temp，未写入插件仓库；仓库内只新增本文件 `docs/VERIFY-0.2.2.md`。

---

## 8. 结论汇总

| 验证项 | 结果 | 关键证据 |
| --- | --- | --- |
| 1. `selftest.mjs` 重跑 | 通过 | exit 0，22 PASS / 0 FAIL |
| 2. 运行环境版本 | 通过 | DSH 0.2.2-rc.5、pi-ai 1.3.0、cordis 4.1.0、node v22.23.2；engines 与 README 一致 |
| 3. profile 加载 / 加载错误 | 通过（有取证边界） | 静态配置启用 + 设置 API 200 + 规则表准确；无 12-13 加载错误日志；未发真实请求（R4） |
| 4. t2 改动逐条复核 | 代码修复通过；文档 1 处不一致 | dataUrl 4/4、request-headers 7/7 独立通过；月度 README 中英同步；§4.4 第 3/6 条仍不准确（R1） |
| 5. t1 接口结论重新取证（≥3 条） | 通过（做了 6 条） | cordis on/register/waterfall、llm/stream + StreamChunk、pi-ai pending 抛错、genai DEFAULT_FETCHER、PiAiRequestHeaderContext、BlockAssembler |
| 产出 `docs/VERIFY-0.2.2.md` | 完成 | 本文件 |

**总体判定**：代码侧可以接受（两处修复均真实生效，插件在 0.2.2-rc.5 真机上已加载）；文档侧还有 1 处中等问题（R1）与若干低风险细节（R2/R8），建议另开一次「文档精确化」修正，必要时把 §4.1/§4.2 的验证脚本并入 `selftest.mjs`（R3）。
