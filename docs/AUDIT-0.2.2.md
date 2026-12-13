# DSH 0.2.2-rc.5 源码接口审计（t1）

> **审计对象**：插件 `dsh-gemini-image` 0.2.0（插件根 `C:\Users\Administrator\.dsh\plugins\dsh-gemini-image`）
> **审计员**：source-auditor（t1，团队 dsh-gemini-image-audit2）
> **性质**：只读取证。**未修改** `index.js` / `client.js` / `lib/protocols.js` 任何一行。真机运行验证属 t3，不在本文范围。
> **委托**：补齐上一支团队未完成的「源码接口审计」，对照 DSH 0.2.2-rc.5 与 `@earendil-works/pi-ai` 1.3.0 源码，逐项核实插件依赖的接口。

---

## 0. 环境事实（已核对）

| 组件 | 版本 | 证据 |
| --- | --- | --- |
| DSH 桌面运行时 | `@deepseek-ai/dsh-desktop-runtime@0.2.2-rc.5` | `dsh/package.json` |
| cordis | `@deepseek-ai/cordis@4.1.0` | `dsh/node_modules/@deepseek-ai/cordis/package.json` |
| dsh-llm | `0.2.2-rc.5` | 同上（各 dsh-* 包 package.json） |
| dsh-session | `0.2.2-rc.5` | 同上 |
| dsh-host-webserver | `0.2.2-rc.5` | 同上 |
| dsh-config-editor | `0.2.2-rc.5` | 同上 |
| dsh-llm-pi-ai | `0.2.2-rc.5` | 同上 |
| pi-ai 适配库 | `@earendil-works/pi-ai@1.3.0` | `dsh/node_modules/@earendil-works/pi-ai/package.json` |
| Gemini SDK | `@google/genai@2.21.0` | `dsh/node_modules/@google/genai/package.json` |
| 插件 | `dsh-gemini-image@0.2.0`，`engines.dsh = ">=0.2.0-rc.1 <0.3.0-0 \|\| >=0.2.2-0 <0.3.0-0"` | 插件 `package.json` |

**路径约定**：下文所有 `dsh/node_modules/...` 均指
`D:\DSH\DSHharness\resources\app.asar\dsh\node_modules\...`；DSH 自有包都在 `@deepseek-ai/` 下，第三方包（`@earendil-works/pi-ai`、`@google/genai`）直接在 `node_modules/` 下。插件文件行号相对插件根。

**读 asar 的唯一有效方法**（`cat`/`grep`/`node` 直接读会被 asar 的虚拟文件系统挡住）：

```bash
export ELECTRON_RUN_AS_NODE=1
EXE="D:/DSH/DSHharness/DeepSeek Harness.exe"
"$EXE" -e "const fs=require('fs');const L=fs.readFileSync('<asar 内绝对路径>','utf8').split(/\r?\n/);console.log(L.slice(1184,1200).map((l,i)=>(i+1185)+' | '+l).join('\n'))"
```

## 0.1 结论速览

| # | 审计项 | 判定 | 一句话结论 |
| --- | --- | --- | --- |
| 1 | `ctx.on` / `ctx.effect` / `ctx.inject`，`prepend`、`global` | ✅ 全部存在且语义正确 | 三个 API 与两个选项都是 4.1.0 的真实能力 |
| 2 | `llm/stream` waterfall、StreamChunk、追加文本块、合成 finishReason | ✅ 可行 | 追加块被下游接受（依赖实现宽容度）；补 finishReason 是**必需**的 |
| 3 | 包装 `globalThis.fetch` 与 `dsh-llm-pi-ai` 取 fetch | ⚠️ 机制成立，1 处头注入失效 | SDK 运行期解析 fetch，不缓存、不遮蔽；但 request-headers 的请求对象没有 `api`/`providerConfig` |
| 4 | 工作区路径解析 | ✅ 与 `session.header.cwd` 一致 | 兜底分支多余但无害 |
| 5 | `configEditor` 与设置卡注册 | ✅ 正确（1 个未声明 option） | 契约吻合；`locale` 字段未被 schema 声明 |
| 6 | pi-ai 1.3.0 是否可能返回图片块 | ❌ 不会 | 响应循环只认 `part.text` / `part.functionCall`，inlineData 被静默丢弃 |
| 7 | 交叉发现的功能缺陷 | ❌ 真实 | `lib/protocols.js:200` `dataUrl` 大小写不一致，`encoding:'dataUrl'` 永不生效 |

---

## 1. cordis 插件 API：`ctx.on` / `ctx.effect` / `ctx.inject`，`prepend`、`global`

### 【结论】

1. 三个 API 在 cordis 4.1.0 中都存在：`ctx.on(name, listener, options)`、`ctx.effect(execute, label?)`、`ctx.inject(deps, callback)`。
2. `prepend` 与 `global` 是**真实选项**，由 cordis 内部的 `internal/listener` 钩子消费：`prepend` 决定监听器插入 `internal/update` 队列的头还是尾，`global` 决定事件解析时是否跨 fiber 过滤。
3. 插件 `index.js:609` 用 `{ global: true, prepend: true }` 注册 `llm/stream` 是合法的；`prepend` 让该监听器排在 waterfall 链**最前面**（即最外层包装整条流），与其实现（包住 `next()` 的整个迭代器）语义一致。`try/catch` 兜底不改变正确性。

### 【证据 文件:行】

- `dsh/node_modules/@deepseek-ai/cordis/lib/index.js:951-958` —— `on(name, listener, options)` 的实现：
  - `:952` `if (typeof options !== "object") options = { prepend: options }`（兼容布尔简写）
  - `:955` `const result = this.bail(this.ctx, "internal/listener", name, listener, options)`
  - `:957-958` 生成 `ctx.on("<name>")` label 并 `this.register(label, name, listener, options)`
- 选项消费点：`cordis/lib/index.js:807-811`
  - `if (name === "internal/update" && !options.global) { const hooks = this.fiber._hooks["internal/update"] ??= new DisposableList(); const method = options.prepend ? "unshift" : "push"; return this.fiber.effect(() => hooks[method](listener), ...) }`
- `global` 的过滤语义：`cordis/lib/index.js:832-834`
  - `(this._hooks[name] || []).filter((hook) => hook.global || !filter || filter.call(thisArg, hook.ctx))`
- `effect`：`cordis/lib/index.js:463-471` —— `effect(execute, label = "anonymous")`，`:465` 有 `INACTIVE_EFFECT` 状态守卫。
- `inject`：`cordis/lib/index.js:1672-1678` —— `inject(inject, callback) { return this.plugin({ inject, apply: callback, name: callback.name }) }`。
- 插件侧调用：
  - `index.js:609` `ctx.on('llm/stream', onLlmStream, { global: true, prepend: true })`（外层 `try/catch`，`index.js:608-612`）
  - `index.js:339` `ctx.on('llm-pi-ai/request-headers', onRequestHeaders, { global: true })`
  - `index.js:255` `ctx.inject(['sessions'], (scope) => { sessions = scope.sessions })`
  - `index.js:816-830` `ctx.inject(['webServer'], (scoped) => { ... scoped.effect(() => server.register(...), '...') })`
  - `index.js:679` `ctx.effect(() => dispose)`（fetch 补丁的清理）

### 【对本插件的影响】

- **无需改动**。两点实现细节值得记住：
  - `ctx.on` 若第三参传布尔会被当成 `prepend`（`cordis/lib/index.js:952`），插件传对象，无歧义。
  - cordis 不对「未声明事件名」抛错，所以 `try/catch` 实际只防旧版本 API 缺失；在 4.1.0 下 `llm-pi-ai/request-headers` 由 dsh-llm-pi-ai 显式声明（见 §3.1），监听器一定能注册成功。
- 注意 `global: true` 的后果：该监听器对所有 fiber 的 `llm/stream` 调用生效（包括子 agent / 标题生成等辅助调用），插件已用 `options.sessionId` 缺失时直接 `return next()`（`index.js:574-575`）做了范围收窄，正确。

---

## 2. `llm/stream` waterfall、StreamChunk 形状、追加文本块、合成 finishReason

### 【结论】

1. **调用时机**：`llm/stream` 是 waterfall，包裹**整条流**而不是单个 chunk。它的 `next` 返回 `AsyncIterable<StreamChunk>`，监听器返回自己的 AsyncIterable 即可包装/替换整条流。插件把 `next()` 的结果包进 `async function*` 完全符合契约。
2. **StreamChunk 形状**：7 元联合（`block-start` / `text-delta` / `reasoning-delta` / `tool-call-delta` / `block-end` / `usage` / `finish`）。插件的 `block-start{index, blockType:'text'}`、`text-delta{index, text}`、`block-end{index, block:{type:'text', text}}` 与 `TextBlock` 定义逐字吻合。
3. **追加文本块可行**：`BlockAssembler` 没有终态状态机（`finish` 只记录，之后仍接受新 index 的块），`agent-loop` 的 `for await` 不因 `finish` 提前 break，累积器对 `finish` 也只记录 → `live.blocks()` 会包含在 `finish` 之后追加的块。**但这是实现宽容度，不是契约**：`StreamChunk` 的注释要求 adapter 在终态 `finish` 之后不再产出。插件当前顺序为「透传 finish → 循环结束后追加块」，能跑通但属于脆弱区。
4. **合成 finishReason 帧是必需的**：pi-ai 的 Google 适配器在流结束时若 `stopReason` 仍是初始值 `"pending"`，会直接抛 `Google stream ended without a finish reason`，整条流变成 error。插件在 HTTP 层补 `finishReason: 'STOP'`（SSE 分支 `index.js:492-500`、JSON 分支 `index.js:550-558`）正是为了喂饱这个校验。

### 【证据 文件:行】

**事件与 waterfall 契约**

- `dsh/node_modules/@deepseek-ai/dsh-llm/src/index.ts:66-76`：Events 声明
  - `:76` `'llm/stream'(this: LlmRuntime, options: GenerateOptions, next: () => AsyncIterable<StreamChunk>): AsyncIterable<StreamChunk>`
  - `:74` `@mode waterfall`
  - `:68-73` 文档：LOOP 构造的请求**深冻结**，监听器只读不可改
- 调用点：`dsh-llm/src/index.ts:1193-1198`
  - `const stream = await this.dispatch.waterfall('llm/stream', options, () => this.adapterStream(options, prepared))`（`:1195-1197` 为参数行）
- 适配器流：`dsh-llm/src/index.ts:1083-1086` —— `private async * adapterStream(...): AsyncGenerator<StreamChunk>`

**StreamChunk 定义**

- `dsh-llm/src/types.ts:496-508`：
  - `block-start{index, blockType}` / `text-delta{index, text}` / `reasoning-delta{index, text}` / `tool-call-delta{index, id, name?, argumentsDelta}` / `block-end{index, block: ContentBlock}` / `usage{usage}` / `finish{reason: FinishReason, replayState?}`
- `:488-495` 终态语义注释（`:494` 原文：`` * `error` or `aborted` finish before exposing it to consumers. ``；`:490-493` 要求 usage 在终态 finish 之前发出、之后不再有任何 chunk）
- `dsh-llm/src/types.ts:69-72` `TextBlock { type: 'text'; text: string }`

**下游消费**

- `dsh-agent-loop/src/agent.ts:496-503`：
  - `const stream = preparedCall?.stream(request) ?? this.loopCtx.llm.stream(request)`
  - `for await (const chunk of stream) { signal.throwIfAborted(); live.push(chunk) }`
  - 迭代器耗尽才结束，**不因 `finish` break**
- `dsh-agent-loop/src/agent.ts:548` `const finish = live.finish`；`:572-579` `content: live.blocks()`
- `dsh-llm/src/assembler.ts:49-96` `BlockAssembler.push`：无终态校验；`:89-93` `case 'finish'` 只记录 `_finish` / `_replayState`；`:62-84` 已关闭块会忽略 straggler，但**新 index 的 `block-start`/`block-end` 仍被接受**
- `dsh-llm/src/assembler.ts:108-121` `assemble()`：已关闭返回 `partial.block`，未关闭按类型从 delta 组装（未知类型抛错）；`:135-150` `assembled()`；`:158-160` `blocks()`
- `dsh-llm/src/assistant-stream.ts:167-176`：`block-start` / `block-end` / `usage` / `finish` 原样 `records.push`，无状态校验
- `dsh-llm/src/assistant-stream.ts:114-124`：`text-delta` 只校验 `index` 为安全非负整数、`text` 为 string

**插件实现**

- `index.js:573-606` `onLlmStream(options, next)`：
  - `:574-575` 无 `sessionId` 直接 `return next()`
  - `:583-589` 透传上游所有 chunk，同时记录 `maxIndex` 与正文尾部 8KB
  - `:596` `take(sessionId).filter(file => !produced.includes(file))`（模型已引用过的不重复追加）
  - `:600-604` `const index = maxIndex + 1`，依次 `yield` `block-start` / `text-delta` / `block-end`
- `index.js:492-500`（SSE 分支，`wrapSse` 的 `pull` 收尾）：整条流没有任何 `finishReason` 时 `trace('inject synthetic STOP frame')`，并 `controller.enqueue('data: {"candidates":[{"content":{"parts":[]},"finishReason":"STOP"}]}\n\n')`（独立帧，因为已转发的帧无法回改）
- `index.js:550-558`（JSON 分支，`rewriteJson`）：最后一帧 `candidate.finishReason === undefined` 时补 `'STOP'`，`trace('inject synthetic finishReason (json)')`

**pi-ai 的结束校验（合成 finishReason 的必要性）**

- `dsh/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js:32` `stopReason: "pending"`（初始值）
- `:162-168` 只有 `candidate?.finishReason` 存在才 `output.rawStopReason` + `mapStopReason`
- `:209-211` `if (output.stopReason === "pending") { throw new Error("Google stream ended without a finish reason") }`
- `:212-217` `aborted`/`error` 抛 `Provider stopped with: ...`
- `:218` `stream.push({ type: 'done', reason: output.stopReason, message: output })`
- `:221-231` `catch` → `output.stopReason = 'error'` + `push({ type: 'error' })`

### 【对本插件的影响】

- 追加引用（§2.3）**当前可用，无需改**。建议在注释里标注「依赖 0.2.2 的实现宽容度」；若未来要抬升稳健性，可改为「在看到 `finish` chunk 时先 `yield` 追加块、再 `yield finish`」，即插在终态之前。此项列为加固项（§7.4），非缺陷。
- 合成 `finishReason` 不是美化，而是**功能必需**：缺少它时 pi-ai 会抛 `Google stream ended without a finish reason`，用户看到的是错误气泡而不是图片。插件注释（`index.js:19-20`、`:491`）写的是「不再误触发重试」——真实链路是「pi-ai 抛错 → 上层 `dsh-llm-retry` 可能重试」，语义成立但措辞可更准确；README 若描述该行为，建议写成「补齐上游缺失的 finishReason 以兼容 pi-ai」。
- SSE 与 JSON 两条分支的补帧形态不同（SSE 追加独立帧、JSON 改写最后一帧），但都满足 pi-ai 的 `candidate.finishReason` 检测条件；两条分支都只在 `provider.protocol === 'gemini'` 时动作，不会污染其它协议。
- 插件在追加块之前做了「模型已自己引用则跳过」的去重（`index.js:596`），与 §6 的结论（pi-ai 不会渲染图片块，只能文本引用）配合，逻辑自洽。

---

## 3. 包装 `globalThis.fetch` 与 `dsh-llm-pi-ai` 取用 fetch

### 【结论】

1. **不冲突**。`@google/genai` 没有在模块初始化时缓存 fetch：它的默认 fetcher 是 `(input, init) => fetch(...)`，**每次调用时**才解析 `globalThis.fetch`；文件内也没有局部 `fetch` 变量遮蔽。因此插件在 `globalThis.fetch` 上的替换对 SDK 请求**必然生效**，不存在「SDK 先取、插件后包」的时序问题。
2. pi-ai 侧不传自定义 fetcher（`createClient` 只给 `apiKey` 与 `httpOptions`），所以一定落到 SDK 默认 fetcher。
3. SDK 以**单参数**调用 fetcher（`this.fetcher(req)`，`init` 为 `undefined`），所以插件必须从 `Request` 对象读头 —— `index.js:296-304` 正是这么做的（`init?.headers ?? (input instanceof Request ? input.headers : undefined)`）。
4. 头注入链成立：Harness 通过 `llm-pi-ai/request-headers` waterfall 把自定义头写进 pi-ai 的 `httpOptions.headers`；pi-ai 自己只覆盖 `User-Agent`；Harness 的 `attributionHeaders` 也只设 `user-agent`，不会覆盖插件的 `x-deepseek-harness-session-id`。
5. **但判定条件有真实失效点**：`PiAiRequestHeaderContext` 没有 `api` 与 `providerConfig` 字段，插件 `index.js:318-336` 的 Gemini 判定退化（详见 §3.1）。

### 【证据 文件:行】

**SDK 侧（无缓存、无遮蔽）**

- `dsh/node_modules/@google/genai/dist/index.mjs:10871-10882`：
  ```js
  const DEFAULT_FETCHER = (input, init) => {
      if (init == null) { return fetch(input); }
      else { return fetch(input, init); }
  };
  ```
- `:10883-10889` `class HTTPClient { ... this.fetcher = options.fetcher || DEFAULT_FETCHER }`
- `:10900` `const res = await this.fetcher(req)` —— **只有一个实参**，`init == null` 分支
- 全文统计（`@google/genai@2.21.0` 的 `dist/index.mjs`）：`fetch(` 出现 3 次；`globalThis.fetch` 0 次；局部 `const/let fetch =` 声明 **0 次** → 无遮蔽、无早期绑定

**pi-ai 侧（不传 fetcher）**

- `pi-ai/dist/api/google-generative-ai.js:270-283` `createClient(model, apiKey, optionsHeaders)`：
  - `:271-279` 只组装 `httpOptions.baseUrl` / `apiVersion` / `headers`（`:276` 含 `"User-Agent": getPiUserAgent()`）
  - `:280-283` `return new GoogleGenAI({ apiKey, httpOptions })` —— 无 `fetcher`
- `:49` `const googleStream = await retryGoogleRequest(() => client.models.generateContentStream(params), options)`

**Harness 侧（不持有 fetch，只做头注入）**

- `dsh/node_modules/@deepseek-ai/dsh-llm-pi-ai/src/index.ts:242`：
  `prepareHeaders: (request, headers) => ctx.waterfall('llm-pi-ai/request-headers', request, headers, () => headers)`
- `dsh-llm-pi-ai/src/adapter.ts:253-268`：
  - `:256-258` `const initial = new Headers()` + 写入 profile 配置头
  - `:259-265` `const request: PiAiRequestHeaderContext = Object.freeze({ provider, model, baseURL, ...sessionId?, ...purpose? })`
  - `:266` `const headers = prepare === undefined ? initial : prepare(request, initial)`
  - `:267` `for (const [name, value] of Object.entries(attributionHeaders())) headers.set(name, value)`
  - `:268` `return Object.fromEntries(headers)`
- `dsh/node_modules/@deepseek-ai/dsh-llm/src/attribution.ts`：`attributionHeaders()` 只返回 `{ 'user-agent': userAgent(identity) }` → 覆盖不到 session 头

**插件侧**

- `index.js:615-669` `patchedFetch(input, init)`：先 `const response = await original.call(this, input, init)`（`:634`），再按 URL 判定是否命中；命中且 `response.ok` 时
  - `:660-662` `content-type` 含 `text/event-stream` → `wrapSse(response, sessionId, provider)`
  - `:663` 否则 `rewriteJson(response, sessionId, provider)`
  - `:665-668` 任何异常 → 原响应直通（`return response`）
- `index.js:671-679`：`dispose` 仅在 `globalThis.fetch === patched` 时恢复；`patched[PATCH_MARK] = { dispose }`；`globalThis.fetch = patched`；`ctx.effect(() => dispose)`
- `index.js:296-304` `sessionIdOf(init, input)`：从 `init.headers` 或 `Request.headers` 读 `x-deepseek-harness-session-id`（常量在 `index.js:42`）

### 【对本插件的影响】

- 包装机制成立，真机上应能看到 `host #N` / `target ...` 的 trace 行（`index.js:624-630`、`:653-655`）。
- 加固点（非缺陷）：`dispose` 的 `=== patched` 守卫在「多个插件依次包装 fetch」时会放弃恢复，导致本插件卸载后仍留有补丁。当前只有这一个插件这么做，风险低；如需彻底，可在 patch 时记录前驱并在 dispose 时做补丁链回退。
- `wrapSse` 依赖 `content-type: text/event-stream`；SDK 的流式接口返回该类型，非流式（JSON）走 `rewriteJson`，两条路径都有覆盖。

### 3.1 已知不一致：`llm-pi-ai/request-headers` 的 request 没有 `api` / `providerConfig`

**结论**

- `PiAiRequestHeaderContext` 的类型是 `Readonly<Pick<GenerateOptions<string>, 'provider' | 'model' | 'sessionId' | 'purpose'>> & { readonly baseURL: string }` —— **没有 `api`，也没有 `providerConfig`**。
- 插件 `index.js:318-336` 读 `request?.providerConfig?.api ?? request?.api ?? ''`，两个字段都不存在 → `api` 恒为 `''`；`isGemini` 退化为「`provider.toLowerCase() === 'geminiapi'`」。
- 后果：若 DSH 路由的 provider 名不是 `geminiapi`（如 `gemini`、`google` 或用户自定义别名），插件**不会**写 `x-deepseek-harness-session-id`；fetch 侧 `sessionIdOf` 拿不到会话 id，图片无法按会话落盘、也无法在流末注入引用，功能退化为「只补 finishReason」。

**证据**

- `dsh-llm-pi-ai/src/types.ts:6-10`：
  ```ts
  export interface PiAiRequestHeaderContext extends Readonly<Pick<GenerateOptions<string>,
    'provider' | 'model' | 'sessionId' | 'purpose'>> {
    readonly baseURL: string
  }
  ```
- `dsh-llm-pi-ai/src/index.ts:114`（事件签名）与 `:242`（调用）；`dsh-llm-pi-ai/src/adapter.ts:259-265`（冻结对象只有五个字段）
- `dsh-llm/src/types.ts:595-599` `sessionId?: Branded<'SessionId'>` —— sessionId 由 loop 打戳，确实会出现在 request 上
- 插件 `index.js:318-336`（判定）、`:296-304`（读头）、`:42`（头名常量）

**对本插件的影响 / 修法（交给 t2）**

- 首选：用 `request.baseURL` 判定（与 fetch 层 `resolveTarget` 的 URL 判定同源），例如 `request.baseURL.includes('generativelanguage.googleapis.com')`。
- 次选：保留 `provider` 名匹配，但在 README/设置页明确「路由名需为 `geminiapi` 才会注入会话头」。
- 不要继续读 `providerConfig`/`api`：这两个字段在本版本不存在，未来也不会由该事件提供。

---

## 4. 工作区路径解析

### 【结论】

1. 与 0.2.2 的实际数据模型一致：会话工作目录存放在 `session.header.cwd`，且 header 在构造时校验为**绝对路径**。
2. `SessionStore`（服务名 `sessions`）提供 `get(id)` 与 `list()`，插件通过 `ctx.inject(['sessions'])` 拿到的就是它。
3. 插件里的 `byId`、`getSnapshot.byId`、`sessions.cwd()`、`record.workingDirectory` 等兜底分支在本版本都不存在，但因为**全部使用可选链**、找不到就返回 `undefined`（不写错目录），因此无害，仅属冗余。

### 【证据 文件:行】

- `dsh/node_modules/@deepseek-ai/dsh-session/src/index.ts:574` `readonly header: SessionHeader`
- `:580-582` `get id(): SessionId { return this.header.id }`
- `:117-122` header 校验：`cwd` 必须是 string 且 `isAbsolute(record.cwd)`，否则抛 `session header cwd must be an absolute path`
- `:1144` `export class SessionStore extends Service`（`super(ctx, 'sessions')`）
- `:1455-1457` `get(id: SessionId): Session | undefined { return this.store.get(id)?.session }`
- `:1463-1465` `list(): Session[] { return [...this.store.values()].map(entry => entry.session) }`
- 插件侧：
  - `index.js:191-195` `cwdOf(record)`：`record.header?.cwd ?? record.cwd ?? record.workingDirectory`
  - `index.js:267-288` `workingDirectory(sessionId)`：依次尝试 `sessions.get` / `sessions.byId` / `list().find` / `list.byId` / `getSnapshot().byId` / `sessions.cwd()`，任一不满足即 `undefined`
  - `index.js:255-260` `ctx.inject(['sessions'], ...)`，失败时注释写明「注入失败就不落盘（只补帧）」

### 【对本插件的影响】

- 正路径稳定，无需为 0.2.2 改动。
- 建议（清理项，不阻塞）：删掉不存在的 `byId`/`getSnapshot`/`cwd()`/`workingDirectory` 分支，减少读者误解；并在 README 说明「若 sessions 服务不可用，图片会落到 DSH 进程工作目录」。
- 若 t2 要动这段代码：只删冗余、不改 `header?.cwd` 这一条主路径。

---

## 5. 配置层：`configEditor` 与设置卡注册

### 5.1 `configEditor.edit` 契约

**结论**：契约吻合。`edit(entry, change)` 的 `change` 必须是 `(current, inherited) => next` 的纯函数；`entry` 是 loader 条目，编辑器用 `entry.options.config` 取当前配置、按 `entry.options.id`（+`name`）定位 YAML 行、最后 `fiber.resolveConfig(next)` 触发重载。插件调用方式正确。

**证据**

- `dsh/node_modules/@deepseek-ai/dsh-config-editor/lib/index.js:69-100`：
  - `:69` `async edit(entry, change)`
  - `:73` `if (!this.entries().includes(entry) || entry.fiber === void 0) throw new Error("Configuration entry is no longer available")`
  - `:77` `const current = structuredClone(entry.options.config ?? {})`
  - `:78` `const inherited = this.inherited(entry, ...)`
  - `:79` `const next = change(current, inherited)`
  - `:81` `if (fiber.state !== 2) throw new Error("Configuration plugin is no longer active")`
  - `:82` `fiber.resolveConfig(next)`
  - `:97` 按 `entry.options.id` 与 `entry.options.name` 定位 YAML 行
- 插件 `index.js:736-758` `saveProviders`：
  - `:739` `entry = ctx.fiber?.entry`（`try/catch`）
  - `:744` `const editor = typeof ctx.get === 'function' ? ctx.get('configEditor') : undefined`
  - `:746` 缺失时抛 `'本 profile 没有 configEditor，配置无法保存'`
  - `:758` `await editor.edit(entry, (current) => ({ ...(current ?? {}), providers: next, disabled: disabledIds }))`

**影响**：无需改。可优化错误文案（`ctx.fiber.entry` 过期时应提示「配置条目已失效，请重开设置页」）。

### 5.2 设置卡（`settings.section` 槽）

**结论**：注册方式正确。

- 必须 `inject: ['slots']`（插件还注入了 `locale`）；
- 必须用 `ctx.slots.inject(key, () => ctx.slots.register(...))` 包裹；
- `register` 的 options **必须含 `name`**（运行期 guard 校验非空字符串）；
- 不应传 `priority`（由 facade 分配）；
- `label` 支持 `string | (() => string)`，用 thunk 可让语言切换即时生效。

插件 `client.js:1799-1827` 每一条都满足；唯一偏差是 `locale: NS` 是**未声明字段**（catalog 只声明 `id`/`order`/`label`），registry 不校验额外字段，所以无副作用，但建议删除。

**证据**

- `dsh/node_modules/@deepseek-ai/dsh-client-ui-settings/src/client/contract/slots.ts:57`：
  `'settings.section': { kind: 'list'; scope: 'root'; owner: SettingsSectionOwnerProps }`
  （`:51-55` 注释：options 带 `id`（section key）、`order`（导航位置）、`label`（注册方本地化文本））
- `dsh/node_modules/@deepseek-ai/dsh-cordis-client-runner/src/client/slot-catalog.ts:3803-3827`：
  - `:3803` `key: 'settings.section'`
  - `:3809-3813` `id`：`requirement: 'required'`、`type: 'string'`
  - `:3815-3819` `order`：`optional`、`type: 'number'`（默认 0）
  - `:3821-3826` `label`：`optional`、`type: 'string | (() => string)'`，doc 明确「thunk 每次 projection 重读，因此本地化文本跟随语言而无需重注册」
- `dsh/node_modules/@deepseek-ai/dsh-cordis-client-runner/src/client/guard.ts:96-116`：
  - `:104-107` 非对象 options → `slots.register(options, component) needs an options object with a \`name\``
  - `:109-112` `const slot = options.name` 必须是非空字符串，否则 `slots.register options need a string \`name\``
  - `:113-116` `registerFactory` 走同名校验
- 插件 `client.js`：
  - `:21-23` `window.__ModuleLoader__.load({ id: 'dsh-gemini-image', factory(require) {...} })`（动态客户端包的正确外壳）
  - `:1799-1800` `return { inject: ['slots', 'locale'], apply(ctx) { ... } }`
  - `:1806-1807` `ctx.effect(() => locale.register(NS, { zh: DICT.zh, en: DICT.en }), 'gemini-image: locale dictionaries')`
  - `:1816-1826` `ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'gemini-image', order: 40, label: () => pickDict(readLocaleTag(locale)).nav, locale: NS }, Section))`

**影响**：卡会出现，`order: 40` 生效，语言切换即时。删除 `locale: NS` 即可（低危，§7.3）。

### 5.3 HTTP 路由（设置页 API）

**结论**：签名一致。`server.register({ kind, path, handler })` 返回 disposer；重复 `(kind, path)` 抛错；用 `scoped.effect` 包裹即可随插件卸载自动移除。插件用法正确。

**证据**

- `dsh/node_modules/@deepseek-ai/dsh-host-webserver/src/index.ts:52-58`：
  ```ts
  export interface WebRoute {
    kind: WebRouteKind
    path: string
    handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>
  }
  ```
- `:445-452`：`register(route: WebRoute | WebResourceRoute): () => void`；`:447-449` 重复时抛 `webserver: duplicate ${route.kind} route "${route.path}"`；`:451` 返回删除函数
- 插件 `index.js:816-830`：`ctx.inject(['webServer'], (scoped) => { const server = scoped?.webServer; if (typeof server.register !== 'function') return; if (typeof scoped.effect !== 'function') return; scoped.effect(() => server.register({ kind: 'prefix', path: '/plugins/dsh-gemini-image', handler: controlPanel }), 'dsh-gemini-image: settings api') })`

**影响**：无需改。

---

## 6. pi-ai 1.3.0 是否可能在响应里返回图片块

### 【结论】

- **不会**。pi-ai 1.3.0 的 Google 适配器在响应侧只识别两类 part：`part.text`（正文 / thinking）与 `part.functionCall`（工具调用）。响应里的 `inlineData` 图片会被**静默忽略**（既不产出内容块，也不报错）。
- 即便插件强行构造 `ImageBlock` 追加，下一轮请求转换会直接抛 `UNSUPPORTED_CONTENT`（chat history 不能表示结构化 assistant 图片输出）。
- 因此插件「在 fetch 层抓 inlineData → 落盘 → 追加 markdown 文本引用」是当前**唯一可行**且正确的路线。

### 【证据 文件:行】

- `dsh/node_modules/@earendil-works/pi-ai/dist/api/google-generative-ai.js:54-161`：
  - `:54` `for await (const chunk of googleStream)`
  - `:59-60` `const candidate = chunk.candidates?.[0]; if (candidate?.content?.parts)`
  - `:62` `if (part.text !== undefined)` → 产出 `text_start` / `text_delta` / `text_end` 或 `thinking_*`
  - `:117-159` `part.functionCall` 分支 → `toolcall_*`
  - 本文件内 `inlineData|mimeType|.image` 关键词命中 **0 处**
- `dsh/node_modules/@deepseek-ai/dsh-llm/src/types.ts:80-84`（`ImageBlock` 注释原文）：
  > The block is deliberately role-neutral; assistant-side rendering is forward compatibility — the current production adapters declare text-only output, so only user messages may carry images.
- `dsh/node_modules/@deepseek-ai/dsh-llm-pi-ai/lib/index.js:174`：
  `case "image": throw new LlmError("pi-ai chat history cannot represent structured assistant image output", "UNSUPPORTED_CONTENT")`
- 插件侧采集逻辑：`lib/protocols.js:188-192` `pushDataUrl(url, images)` 用 `/^data:([^;,]+);base64,(.+)$/is` 拆 `data:` URL；`:199-205` `normalizeData(value, encoding)`
- 插件追加逻辑：`index.js:602-604`

### 【对本插件的影响】

- 方向正确，且必须继续走文本引用（不要尝试改成 image block）。
- 但 `normalizeData` 的 `dataUrl` 分支存在真实缺陷，会让「自定义规则声明 `encoding: dataUrl`」永远拿不到图 —— 见 §7.1。

---

## 7. 真实不一致与修复建议（交给 t2）

> 以下四条按「必须修 / 建议修 / 可选加固」排序。DOC-AUDIT.md（t2 成果）已从文档侧独立发现 §7.1，两边结论一致。

### 7.1 【必须修·真实功能缺陷】`lib/protocols.js:200` 的 `dataUrl` 大小写不一致

- **事实**：配置保存侧用驼峰 `'dataUrl'`，协议侧判断写成全小写 `'dataurl'`，永不命中；随后落入 base64 正则分支，而 data URL 里的 `:` 与 `,` 不满足该正则 → 返回 `undefined` → 图片被丢弃。
- **证据**：
  - 保存/UI 侧：`index.js:722` `encoding: rule.encoding === 'base64' || rule.encoding === 'dataUrl' ? rule.encoding : undefined`；`client.js:97` `const ENCODINGS = ['default', 'base64', 'dataUrl']`；`client.js:591`、`client.js:620`、`client.js:1179`
  - 协议侧：`lib/protocols.js:175` `normalizeData(value, rule.encoding ?? 'base64')`；`:199-205`
    ```js
    function normalizeData(value, encoding) {
      if (encoding === 'dataurl') {                       // ← 全小写，永远不命中 'dataUrl'
        const match = /^data:[^;,]+;base64,(.+)$/is.exec(value)
        return match === null ? undefined : match[1].replace(/\s+/g, '')
      }
      return /^[A-Za-z0-9+/=\s]+$/.test(value) ? value.replace(/\s+/g, '') : undefined
    }
    ```
  - 文档侧交叉确认：`docs/DOC-AUDIT.md:51`、`:76`
- **修法（任一）**：
  1. 最小改动、向后兼容：`if (String(encoding).toLowerCase() === 'dataurl')`；
  2. 统一小写（需同时改 `client.js:97/591/620/1179` 与 `index.js:722`，并为旧配置做大小写不敏感兼容）。
  推荐 ①。

### 7.2 【建议修】§3.1 的请求头判定退化

- 现状：`index.js:318-336` 依赖不存在的 `providerConfig.api` / `api`。
- 修法：优先用 `request.baseURL`（含 `generativelanguage.googleapis.com`）判定；provider 名作为兜底；README 补一句路由名约束。

### 7.3 【建议修·低危】设置卡 `locale` 未声明 option

- `client.js:1823` 传入 `locale: NS`，但 `slot-catalog.ts:3808-3827` 只声明 `id`/`order`/`label`。
- 修法：删除该字段（locale 已通过 `ctx.locale` 与 `label` thunk 生效）。

### 7.4 【可选加固·非缺陷】

1. **finish 后追加块的时序**（§2）：改为在 `finish` chunk 到达时先 `yield` 追加块再 `yield finish`，摆脱对 assembler 宽容度的依赖。
2. **fetch 补丁的链式恢复**（§3）：`dispose` 的 `=== patched` 守卫在多层包装时会放弃恢复，可记录前驱做链式回退。
3. **工作区路径兜底清理**（§4）：删除不存在的 `byId`/`getSnapshot`/`cwd()` 分支，避免误导。

---

## 8. 复现方式

```bash
# 1) 读 asar 内任意源码片段（唯一可靠方法）
export ELECTRON_RUN_AS_NODE=1
EXE="D:/DSH/DSHharness/DeepSeek Harness.exe"
"$EXE" -e "const fs=require('fs');const L=fs.readFileSync('D:/DSH/DSHharness/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-llm/src/index.ts','utf8').split(/\r?\n/);console.log(L.slice(1184,1200).map((l,i)=>(i+1185)+' | '+l).join('\n'))"

# 2) 在 asar 内某文件里找关键词并打印上下文（用 node 内联，不要用 grep）
"$EXE" -e "const fs=require('fs');const L=fs.readFileSync('<asar 文件>','utf8').split(/\r?\n/);L.forEach((l,i)=>{if(/关键词/.test(l))console.log((i+1)+': '+l)})"
```

本次审计的采集脚本（只读，放在会话临时目录，**未写入插件目录**）：
`_audit/collect.js`、`_audit/collect2.js`、`_audit/collect3.js` → 生成 `_audit/evidence.txt`、`evidence2.txt`、`evidence3.txt`。

**注意**：`cat` / `grep` / 普通 `node` 无法穿透 asar（会得到 ENOENT 或空结果）；必须用上面的 `ELECTRON_RUN_AS_NODE=1` 方式。

---

## 9. 审计边界与与 DOC-AUDIT.md 的关系

- 本文只做**源码接口**取证：验证插件依赖的 DSH / pi-ai / genai 接口是否存在、签名与语义是否匹配，并给出每条结论的文件:行证据。**不做**真机运行时验证（t3）。
- `docs/DOC-AUDIT.md`（t2）从**文档声明**出发核对行为；本文从**源码**出发核对接口。两者在 `dataUrl` 缺陷上独立得到同一结论（DOC-AUDIT.md:51/76 与本文 §7.1）。
- 未修改任何插件文件；本文档本身是唯一新增产物。
